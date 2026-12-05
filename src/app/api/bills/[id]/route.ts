import {
  badRequest,
  loadBillResponse,
  notFound,
  reconcilePaidAfterChange,
  serverError,
} from "@/lib/api";
import { getBillStore } from "@/lib/store";
import { verifyHostToken } from "@/lib/host-token";
import { MAX_ITEM_SEN } from "@/lib/parse-sen";
import type { BillItem } from "@/lib/types";

interface PatchBody {
  restaurantName?: unknown;
  duitnowQrDataUrl?: unknown;
  bankName?: unknown;
  bankAccountNo?: unknown;
  serviceChargeBps?: unknown;
  sstBps?: unknown;
  roundingSen?: unknown;
  items?: unknown;
}

interface PatchItemInput {
  id?: unknown;
  name?: unknown;
  qty?: unknown;
  totalPriceSen?: unknown;
  isShared?: unknown;
}

export async function GET(_request: Request, ctx: RouteContext<"/api/bills/[id]">) {
  const { id } = await ctx.params;
  const res = await loadBillResponse(id);
  if (!res) return notFound();
  // Live split rooms: browser/CDN caches must never serve a stale snapshot.
  return Response.json(res, {
    headers: { "Cache-Control": "no-store, no-cache, must-revalidate" },
  });
}

export async function PATCH(request: Request, ctx: RouteContext<"/api/bills/[id]">) {
  const { id } = await ctx.params;
  try {
    if (!verifyHostToken(id, request.headers.get("x-host-token"))) {
      return Response.json({ error: "Hanya Host asal boleh edit resit ni." }, { status: 403 });
    }

    const store = getBillStore();
    const snapshot = await store.getBill(id);
    if (!snapshot) return notFound();

    const body = (await request.json().catch(() => null)) as PatchBody | null;
    if (!body) return badRequest("Body JSON tak sah");

    const str = (v: unknown) => (typeof v === "string" ? v : undefined);
    const asInt = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) ? Math.round(v) : undefined;

    await store.updateBill(id, {
      restaurantName: str(body.restaurantName)?.trim() || snapshot.bill.restaurantName,
      duitnowQrDataUrl: str(body.duitnowQrDataUrl) ?? snapshot.bill.duitnowQrDataUrl,
      bankName: str(body.bankName) ?? snapshot.bill.bankName,
      bankAccountNo: str(body.bankAccountNo) ?? snapshot.bill.bankAccountNo,
      serviceChargeBps: asInt(body.serviceChargeBps) ?? snapshot.bill.serviceChargeBps,
      sstBps: asInt(body.sstBps) ?? snapshot.bill.sstBps,
      roundingSen: Math.min(5, Math.max(-5, asInt(body.roundingSen) ?? (snapshot.bill.roundingSen ?? 0))),
    });

    if (Array.isArray(body.items)) {
      const items: BillItem[] = (body.items as PatchItemInput[]).map((it, i) => {
        const existing =
          typeof it.id === "string" ? snapshot.items.find((x) => x.id === it.id) : undefined;
        const qty = asInt(it.qty) ?? existing?.qty ?? 1;
        const totalPriceSen = asInt(it.totalPriceSen) ?? existing?.totalPriceSen ?? 0;
        if (qty < 1 || totalPriceSen < 0) throw new Error(`Item ${i + 1} tak sah`);
        if (totalPriceSen > MAX_ITEM_SEN) {
          throw new Error("Harga sebaris maksimum RM 9,999.99 — semak kalau tertype no. akaun/telefon.");
        }
        return {
          id: existing?.id ?? "",
          billId: id,
          name: typeof it.name === "string" && it.name.trim() ? it.name.trim() : existing?.name ?? "",
          qty,
          totalPriceSen,
          isShared: it.isShared === true,
          sortOrder: i,
        };
      });
      if (items.length === 0) throw new Error("Resit mesti ada sekurang-kurangnya 1 item");
      await store.updateItems(id, items);
    }

    const { resetPaidParticipantIds, overpaidParticipants } = await reconcilePaidAfterChange(
      store,
      id,
      snapshot,
      (await store.getBill(id)) ?? snapshot,
    );
    const res = await loadBillResponse(id, resetPaidParticipantIds, overpaidParticipants);
    if (!res) return notFound();
    return Response.json(res);
  } catch (e) {
    const msg = e instanceof Error && /tak sah|sekurang|Harga sebaris/.test(e.message) ? e.message : null;
    if (msg) return badRequest(msg);
    return serverError(e);
  }
}
