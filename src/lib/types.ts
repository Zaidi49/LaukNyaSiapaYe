// All monetary values are integer sen (RM 1 = 100) — never floating-point ringgit.

export interface Bill {
  id: string;
  restaurantName: string;
  hostName: string;
  duitnowQrDataUrl: string;
  bankName: string;
  bankAccountNo: string;
  serviceChargeBps: number; // 1000 = 10%
  sstBps: number; // 600 = 6%
  roundingSen?: number; // BNM 5-sen cash rounding, -5..+5
  createdAt: string; // ISO
}

export interface BillItem {
  id: string;
  billId: string;
  name: string;
  qty: number;
  totalPriceSen: number;
  isShared: boolean; // Kongsi dish
  sortOrder: number;
}

export interface BillParticipant {
  id: string;
  billId: string;
  name: string;
  isPaid: boolean;
  createdAt: string; // ISO
}

export interface BillClaim {
  id: string;
  billId: string;
  itemId: string;
  participantId: string;
  qtyClaimed: number;
}

export interface ParticipantBreakdown {
  participantId: string;
  name: string;
  isPaid: boolean;
  itemSen: Record<string, number>; // itemId -> sen owed for that item
  subtotalSen: number;
  serviceChargeSen: number;
  sstSen: number;
  roundingSen: number;
  totalSen: number;
}

export interface ItemStatus {
  itemId: string;
  claimedQty: number;
  remainingQty: number;
  unclaimedSen: number; // sen value of unclaimed portion
}

export interface BillCalculation {
  claimedTotalSen: number;
  claimedGrandTotalSen: number; // claimed items + their proportional SC + SST + rounding
  grandTotalSen: number; // items + service charge + SST + rounding
  unclaimedTotalSen: number;
  serviceChargeTotalSen: number;
  sstTotalSen: number;
  roundingSen: number;
  itemsSubtotalSen: number;
  hostOutstandingSen: number; // what unpaid guests still owe the host
  participants: ParticipantBreakdown[];
  items: ItemStatus[];
}
