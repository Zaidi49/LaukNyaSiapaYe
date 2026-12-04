import { badRequest, serverError } from "@/lib/api";
import { getBillStore } from "@/lib/store";
import { createHostToken } from "@/lib/host-token";
import { MAX_ITEM_SEN } from "@/lib/parse-sen";

interface ItemInput {
  name?: unknown;
  qty?: unknown;
  totalPriceSen?: unknown;
  isShared?: unknown;
}

interface CreateBillBody {
  restaurantName?: unknown;
  hostName?: unknown;
  duitnowQrDataUrl?: unknown;
  bankName?: unknown;
  bankAccountNo?: unknown;
  serviceChargeBps?: unknown;
  sstBps?: unknown;
  roundingSen?: unknown;
  items?: unknown;
}

export async function POST(request: Request) {
  try {
    const body = (await request.json().catch(() => null)) as CreateBillBody | null;
    if (!body) return badRequest("Body JSON tak sah");

    const restaurantName = typeof body.restaurantName === "string" ? body.restaurantName.trim() : "";
    const hostName = typeof body.hostName === "string" ? body.hostName.trim() : "";
    if (!restaurantName) return badRequest("Nama kedai wajib ada");
    if (!hostName) return badRequest("Nama host wajib ada");

    const rawItems = Array.isArray(body.items) ? (body.items as ItemInput[]) : [];
    if (rawItems.length === 0) return badRequest("Resit mesti ada sekurang-kurangnya 1 item");

    const asInt = (v: unknown) =>
      typeof v === "number" && Number.isFinite(v) ? Math.round(v) : NaN;

    const items = rawItems.map((it, i) => {
      const name = typeof it.name === "string" ? it.name.trim() : "";
      const qty = asInt(it.qty);
      const totalPriceSen = asInt(it.totalPriceSen);
      if (!name || qty < 1 || totalPriceSen < 0) throw new Error(`Item ${i + 1} tak sah`);
      if (totalPriceSen > MAX_ITEM_SEN) {
        throw new Error("Harga sebaris maksimum RM 9,999.99 — semak kalau tertype no. akaun/telefon.");
      }
      return { name, qty, totalPriceSen, isShared: it.isShared === true };
    });

    const bill = await getBillStore().createBill({
      bill: {
        id: "",
        restaurantName,
        hostName,
        duitnowQrDataUrl: typeof body.duitnowQrDataUrl === "string" ? body.duitnowQrDataUrl : "",
        bankName: typeof body.bankName === "string" ? body.bankName.trim() : "",
        bankAccountNo: typeof body.bankAccountNo === "string" ? body.bankAccountNo.trim() : "",
        serviceChargeBps: Math.max(0, asInt(body.serviceChargeBps) || 0),
        sstBps: Math.max(0, asInt(body.sstBps) || 0),
        roundingSen: Math.min(5, Math.max(-5, asInt(body.roundingSen) || 0)),
        createdAt: "",
      },
      items,
      participant: { name: hostName },
    });
    return Response.json({ billId: bill.id, hostToken: createHostToken(bill.id) }, { status: 201 });
  } catch (e) {
    const msg =
      e instanceof Error && (e.message.endsWith("tak sah") || e.message.startsWith("Harga sebaris"))
        ? e.message
        : null;
    if (msg) return badRequest(msg);
    return serverError(e);
  }
}
