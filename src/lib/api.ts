import { calculateBill } from "./calc";
import { getBillStore, type BillStore, type BillSnapshot } from "./store";
import type { BillCalculation } from "./types";

export interface OverpaidAlert {
  participantId: string;
  name: string;
  prevTotalSen: number;
  newTotalSen: number;
  refundSen: number;
}

export interface BillResponse extends BillSnapshot {
  calc: BillCalculation;
  resetPaidParticipantIds?: string[];
  overpaidParticipants?: OverpaidAlert[];
}

export async function loadBillResponse(
  billId: string,
  resetPaidParticipantIds: string[] = [],
  overpaidParticipants: OverpaidAlert[] = [],
): Promise<BillResponse | null> {
  const store = getBillStore();
  const snapshot = await store.getBill(billId);
  if (!snapshot) return null;
  return {
    ...snapshot,
    calc: calculateBill(snapshot.bill, snapshot.items, snapshot.participants, snapshot.claims),
    resetPaidParticipantIds,
    overpaidParticipants,
  };
}

// After a bill edit or claim change, paid participants whose total moved need
// their status fixed: increases reopen the bill, zero clears the paid mark,
// decreases (still > 0) mean the host owes them a refund.
export async function reconcilePaidAfterChange(
  store: BillStore,
  billId: string,
  before: BillSnapshot,
  after: BillSnapshot,
): Promise<{ resetPaidParticipantIds: string[]; overpaidParticipants: OverpaidAlert[] }> {
  const hostName = after.bill.hostName.trim().toLowerCase();
  const beforeCalc = calculateBill(before.bill, before.items, before.participants, before.claims);
  const afterCalc = calculateBill(after.bill, after.items, after.participants, after.claims);

  const resetPaidParticipantIds: string[] = [];
  const overpaidParticipants: OverpaidAlert[] = [];

  for (const p of after.participants) {
    if (!p.isPaid || p.name.trim().toLowerCase() === hostName) continue;
    const beforeTotal =
      beforeCalc.participants.find((x) => x.participantId === p.id)?.totalSen ?? 0;
    const afterTotal =
      afterCalc.participants.find((x) => x.participantId === p.id)?.totalSen ?? 0;

    if (afterTotal === 0) {
      // Never leave someone stuck "Dah Bayar" on RM 0.00 — but the total
      // DROPPED, so no "Jumlah kau naik!" notice for them.
      await store.setPaid(billId, p.id, false);
      if (beforeTotal > 0) {
        overpaidParticipants.push({
          participantId: p.id,
          name: p.name,
          prevTotalSen: beforeTotal,
          newTotalSen: 0,
          refundSen: beforeTotal,
        });
      }
    } else if (afterTotal > beforeTotal) {
      await store.setPaid(billId, p.id, false);
      resetPaidParticipantIds.push(p.id);
    } else if (afterTotal < beforeTotal) {
      overpaidParticipants.push({
        participantId: p.id,
        name: p.name,
        prevTotalSen: beforeTotal,
        newTotalSen: afterTotal,
        refundSen: beforeTotal - afterTotal,
      });
    }
  }

  return { resetPaidParticipantIds, overpaidParticipants };
}

export function badRequest(message: string) {
  return Response.json({ error: message }, { status: 400 });
}

export function notFound() {
  return Response.json({ error: "Bill tak jumpa" }, { status: 404 });
}

export function serverError(e: unknown) {
  console.error(e);
  return Response.json({ error: "Ada masalah server, cuba lagi" }, { status: 500 });
}
