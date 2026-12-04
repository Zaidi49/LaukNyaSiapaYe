import type {
  Bill,
  BillCalculation,
  BillClaim,
  BillItem,
  BillParticipant,
  ItemStatus,
  ParticipantBreakdown,
} from "./types";

const rmFormatter = new Intl.NumberFormat("en-MY", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatRM(sen: number): string {
  const sign = sen < 0 ? "-" : "";
  const abs = Math.abs(Math.round(sen));
  return `${sign}RM ${rmFormatter.format(abs / 100)}`;
}

// BNM 5-sen cash rounding: nearest multiple of 5, returned as the delta
// (1 -> -1, 2 -> -2, 3 -> +2, 4 -> +1, 0 -> 0).
export function computeBnmRoundingSen(sen: number): number {
  const rem = ((sen % 5) + 5) % 5;
  if (rem === 0) return 0;
  return rem <= 2 ? -rem : 5 - rem;
}

// Split totalSen into n shares; leftover sen go to the first shares so the
// parts always sum back to exactly totalSen.
function splitEvenly(totalSen: number, n: number): number[] {
  const base = Math.floor(totalSen / n);
  const rem = totalSen - base * n;
  return Array.from({ length: n }, (_, i) => base + (i < rem ? 1 : 0));
}

const bpsToSen = (sen: number, bps: number) => Math.round((sen * bps) / 10000);

// Distribute totalSen across weights proportionally using the
// Largest-Remainder (Hamilton) method; zero-weight entries never receive a
// sen, and shares always sum back to exactly totalSen.
// penalizeIndices: indices that already received a +1 from a previous
// distribution (e.g. SC) go behind tied peers here (SST) so the same
// participant doesn't absorb both 1-sen drifts. bonusIndices reports who
// got the +1s this round.
function distributePropSen(
  totalSen: number,
  weights: number[],
  penalizeIndices?: Set<number>,
): { shares: number[]; bonusIndices: Set<number> } {
  const weightSum = weights.reduce((a, b) => a + b, 0);
  if (weightSum <= 0) return { shares: weights.map(() => 0), bonusIndices: new Set() };
  const floors = weights.map((w) => (w > 0 ? Math.floor((w * totalSen) / weightSum) : 0));
  const leftover = totalSen - floors.reduce((a, b) => a + b, 0);
  const bonusIndices = new Set<number>();
  if (leftover <= 0) return { shares: floors, bonusIndices };
  const ranked = weights
    .map((w, i) => ({ i, w, rem: w > 0 ? (w * totalSen) % weightSum : -1 }))
    .filter((x) => x.w > 0)
    .sort(
      (a, b) =>
        b.rem - a.rem ||
        (penalizeIndices?.has(a.i) ? 1 : 0) - (penalizeIndices?.has(b.i) ? 1 : 0) ||
        a.i - b.i,
    );
  for (let k = 0; k < Math.min(leftover, ranked.length); k++) {
    floors[ranked[k].i] += 1;
    bonusIndices.add(ranked[k].i);
  }
  return { shares: floors, bonusIndices };
}

export function calculateBill(
  bill: Bill,
  items: BillItem[],
  participants: BillParticipant[],
  claims: BillClaim[],
): BillCalculation {
  const itemIds = new Set(items.map((i) => i.id));
  const participantIds = new Set(participants.map((p) => p.id));
  const claimsByItem = new Map<string, BillClaim[]>();
  for (const c of claims) {
    if (!itemIds.has(c.itemId) || !participantIds.has(c.participantId)) continue;
    const list = claimsByItem.get(c.itemId) ?? [];
    list.push(c);
    claimsByItem.set(c.itemId, list);
  }

  const sortedItems = [...items].sort((a, b) => a.sortOrder - b.sortOrder);
  const itemAlloc = new Map<string, Map<string, number>>(); // itemId -> participantId -> sen
  const itemStatus: ItemStatus[] = [];
  let itemsSubtotalSen = 0;

  for (const item of sortedItems) {
    itemsSubtotalSen += item.totalPriceSen;
    const claimsForItem = (claimsByItem.get(item.id) ?? []).filter((c) => c.qtyClaimed > 0);
    const alloc = new Map<string, number>();
    let claimedUnits = 0;

    if (claimsForItem.length > 0 && (item.isShared || item.qty === 1)) {
      // Kongsi (or 2+ people wanting the same single item): equal split.
      const claimers = [...new Map(claimsForItem.map((c) => [c.participantId, c])).values()];
      const shares = splitEvenly(item.totalPriceSen, claimers.length);
      claimers.forEach((c, i) => alloc.set(c.participantId, shares[i]));
      claimedUnits = item.qty;
    } else {
      // Personal multi-qty: each claimed unit costs floor(total/qty) sen,
      // with leftover sen attached to the earliest units.
      const unitSen = Math.floor(item.totalPriceSen / item.qty);
      const extraSen = item.totalPriceSen - unitSen * item.qty;
      let unitCursor = 0;
      for (const c of claimsForItem) {
        const take = Math.min(c.qtyClaimed, item.qty - claimedUnits);
        if (take <= 0) continue;
        let sen = 0;
        for (let u = 0; u < take; u++) {
          sen += unitSen + (unitCursor < extraSen ? 1 : 0);
          unitCursor++;
        }
        alloc.set(c.participantId, (alloc.get(c.participantId) ?? 0) + sen);
        claimedUnits += take;
      }
    }

    itemAlloc.set(item.id, alloc);
    const allocatedSen = [...alloc.values()].reduce((a, b) => a + b, 0);
    const claimedQty =
      item.isShared || item.qty === 1
        ? alloc.size > 0
          ? item.qty
          : 0
        : Math.min(claimedUnits, item.qty);
    itemStatus.push({
      itemId: item.id,
      claimedQty,
      remainingQty: Math.max(item.qty - claimedQty, 0),
      unclaimedSen: item.totalPriceSen - allocatedSen,
    });
  }

  const serviceChargeTotalSen = bpsToSen(itemsSubtotalSen, bill.serviceChargeBps);
  const sstTotalSen = bpsToSen(itemsSubtotalSen, bill.sstBps);

  // SC/SST are distributed proportionally over claimed subtotals, with the
  // unclaimed subtotal as a phantom weight so partial claimers pay ONLY their
  // exact proportional share — and when everything is claimed (phantom = 0)
  // participant charges still sum to exactly the bill totals.
  const prelim = participants.map((p) => {
    const perItem: Record<string, number> = {};
    let subtotalSen = 0;
    for (const item of sortedItems) {
      const sen = itemAlloc.get(item.id)?.get(p.id) ?? 0;
      if (sen > 0) {
        perItem[item.id] = sen;
        subtotalSen += sen;
      }
    }
    return { p, perItem, subtotalSen };
  });
  const claimedSubtotalTotal = prelim.reduce((a, b) => a + b.subtotalSen, 0);
  const unclaimedWeight = Math.max(0, itemsSubtotalSen - claimedSubtotalTotal);
  const weights = [...prelim.map((x) => x.subtotalSen), unclaimedWeight];
  const scDist = distributePropSen(serviceChargeTotalSen, weights);
  const sstDist = distributePropSen(sstTotalSen, weights, scDist.bonusIndices);
  const scShares = scDist.shares.slice(0, prelim.length);
  const sstShares = sstDist.shares.slice(0, prelim.length);

  // BNM 5-sen cash rounding: same weights, sign carried separately so
  // negative rounding and zero-weight participants behave cleanly. Clamped
  // so the grand total can never go below zero.
  const roundingSen = Math.max(
    -(itemsSubtotalSen + serviceChargeTotalSen + sstTotalSen),
    bill.roundingSen ?? 0,
  ) || 0; // kills -0 when the clamp floor is -0
  const roundingShares = roundingSen !== 0
    ? distributePropSen(Math.abs(roundingSen), weights)
        .shares.slice(0, prelim.length)
        .map((s) => s * Math.sign(roundingSen) || 0) // `|| 0` kills -0 for empty shares
    : prelim.map(() => 0);

  const participantBreakdowns: ParticipantBreakdown[] = prelim.map((x, i) => {
    const serviceChargeSen = scShares[i];
    const sstSen = sstShares[i];
    const pRoundingSen = roundingShares[i];
    return {
      participantId: x.p.id,
      name: x.p.name,
      isPaid: x.p.isPaid,
      itemSen: x.perItem,
      subtotalSen: x.subtotalSen,
      serviceChargeSen,
      sstSen,
      roundingSen: pRoundingSen,
      totalSen: x.subtotalSen + serviceChargeSen + sstSen + pRoundingSen,
    };
  });

  const claimedTotalSen = participantBreakdowns.reduce((a, b) => a + b.subtotalSen, 0);
  const claimedGrandTotalSen = participantBreakdowns.reduce((a, b) => a + b.totalSen, 0);

  return {
    claimedTotalSen,
    claimedGrandTotalSen,
    grandTotalSen: itemsSubtotalSen + serviceChargeTotalSen + sstTotalSen + roundingSen,
    unclaimedTotalSen: itemStatus.reduce((a, b) => a + b.unclaimedSen, 0),
    serviceChargeTotalSen,
    sstTotalSen,
    roundingSen,
    itemsSubtotalSen,
    participants: participantBreakdowns,
    items: itemStatus,
  };
}
