import {
  badRequest,
  loadBillResponse,
  notFound,
  serverError,
} from "@/lib/api";
import { calculateBill } from "@/lib/calc";
import { getBillStore } from "@/lib/store";
import { verifyHostToken } from "@/lib/host-token";

export async function POST(request: Request, ctx: RouteContext<"/api/bills/[id]/participants">) {
  const { id } = await ctx.params;
  try {
    const body = (await request.json().catch(() => null)) as { name?: unknown } | null;
    const name = typeof body?.name === "string" ? body.name : "";
    if (!name.trim()) return badRequest("Nama wajib ada");

    const store = getBillStore();
    const participant = await store.upsertParticipant(id, name);
    if (!participant) return notFound();

    const res = await loadBillResponse(id);
    if (!res) return notFound();
    return Response.json({ participant, ...res });
  } catch (e) {
    return serverError(e);
  }
}

export async function DELETE(request: Request, ctx: RouteContext<"/api/bills/[id]/participants">) {
  const { id } = await ctx.params;
  try {
    if (!verifyHostToken(id, request.headers.get("x-host-token"))) {
      return Response.json({ error: "Hanya Host asal boleh buang ahli." }, { status: 403 });
    }

    const body = (await request.json().catch(() => null)) as { participantId?: unknown } | null;
    const participantId = typeof body?.participantId === "string" ? body.participantId : "";
    if (!participantId) return badRequest("participantId wajib ada");

    const store = getBillStore();
    const snapshot = await store.getBill(id);
    if (!snapshot) return notFound();
    const participant = snapshot.participants.find((p) => p.id === participantId);
    if (!participant) return notFound();
    if (participant.name.trim().toLowerCase() === snapshot.bill.hostName.trim().toLowerCase()) {
      return badRequest("Tak boleh buang Host");
    }
    const calc = calculateBill(snapshot.bill, snapshot.items, snapshot.participants, snapshot.claims);
    const totalSen = calc.participants.find((p) => p.participantId === participantId)?.totalSen ?? 0;
    if (participant.isPaid || totalSen > 0) {
      return badRequest("Hanya ahli RM 0.00 (belum bayar) boleh dibuang");
    }

    await store.deleteParticipant(id, participantId);
    const res = await loadBillResponse(id);
    if (!res) return notFound();
    return Response.json(res);
  } catch (e) {
    return serverError(e);
  }
}
