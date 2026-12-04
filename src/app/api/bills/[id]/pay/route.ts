import { badRequest, loadBillResponse, notFound, serverError } from "@/lib/api";
import { calculateBill } from "@/lib/calc";
import { getBillStore } from "@/lib/store";

export async function POST(request: Request, ctx: RouteContext<"/api/bills/[id]/pay">) {
  const { id } = await ctx.params;
  try {
    const body = (await request.json().catch(() => null)) as { participantId?: unknown } | null;
    const participantId = typeof body?.participantId === "string" ? body.participantId : "";
    if (!participantId) return badRequest("participantId wajib ada");

    const store = getBillStore();
    const snapshot = await store.getBill(id);
    if (!snapshot) return notFound();
    const participant = snapshot.participants.find((p) => p.id === participantId);
    if (!participant) return notFound();

    // Marking paid with nothing claimed makes no sense; un-marking stays free.
    if (!participant.isPaid) {
      const calc = calculateBill(snapshot.bill, snapshot.items, snapshot.participants, snapshot.claims);
      const myTotalSen = calc.participants.find((p) => p.participantId === participantId)?.totalSen ?? 0;
      if (myTotalSen <= 0) {
        return badRequest("Tanda lauk dulu sebelum tanda Dah Bayar");
      }
    }

    const toggled = await store.togglePaid(id, participantId);
    if (!toggled) return notFound();

    const res = await loadBillResponse(id);
    if (!res) return notFound();
    return Response.json(res);
  } catch (e) {
    return serverError(e);
  }
}
