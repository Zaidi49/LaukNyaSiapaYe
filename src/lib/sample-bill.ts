import { nanoid } from "nanoid";
import type { Bill, BillClaim, BillItem, BillParticipant } from "./types";

// Clean inline SVG placeholder so the demo needs no binary assets.
export const SAMPLE_DUITNOW_QR_DATA_URL =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200" viewBox="0 0 200 200">` +
      `<rect width="200" height="200" fill="#ffffff"/>` +
      `<g fill="#1a1816">` +
      [20, 60, 140, 60, 20, 140, 60, 140, 160, 60, 160, 140]
        .map((y, r) =>
          [20, 60, 140, 60, 20, 140, 60, 140, 160, 60, 160, 140]
            .filter((_, c) => (r + c) % 3 !== 0)
            .map((x) => `<rect x="${x}" y="${y}" width="8" height="8"/>`)
            .join(""),
        )
        .join("") +
      `</g>` +
      `<rect x="20" y="20" width="40" height="40" fill="none" stroke="#1a1816" stroke-width="8"/>` +
      `<rect x="140" y="20" width="40" height="40" fill="none" stroke="#1a1816" stroke-width="8"/>` +
      `<rect x="20" y="140" width="40" height="40" fill="none" stroke="#1a1816" stroke-width="8"/>` +
      `<rect x="92" y="92" width="16" height="16" fill="#0f766e"/>` +
      `</svg>`,
  );

export interface SampleBillData {
  bill: Bill;
  items: BillItem[];
  participants: BillParticipant[];
  claims: BillClaim[];
}

export function createSampleBill(): SampleBillData {
  const billId = nanoid(10);
  const now = new Date().toISOString();

  const bill: Bill = {
    id: billId,
    restaurantName: "Restoran Pelita Nasi Kandar",
    hostName: "Amin",
    duitnowQrDataUrl: SAMPLE_DUITNOW_QR_DATA_URL,
    bankName: "Maybank",
    bankAccountNo: "1234567890123",
    serviceChargeBps: 1000,
    sstBps: 600,
    roundingSen: 0,
    createdAt: now,
  };

  const mkItem = (
    name: string,
    qty: number,
    totalPriceSen: number,
    isShared: boolean,
    sortOrder: number,
  ): BillItem => ({
    id: nanoid(8),
    billId,
    name,
    qty,
    totalPriceSen,
    isShared,
    sortOrder,
  });

  const items: BillItem[] = [
    mkItem("Nasi Kandar Ayam Goreng", 2, 2400, false, 0), // RM 24.00
    mkItem("Teh Tarik", 3, 900, false, 1), // RM 9.00
    mkItem("Telur Dadar", 1, 450, true, 2), // RM 4.50
    mkItem("Kangkung Belacan", 1, 800, true, 3), // RM 8.00
    mkItem("Roti Canai", 1, 250, false, 4), // RM 2.50
  ];

  const mkParticipant = (name: string, isPaid: boolean): BillParticipant => ({
    id: nanoid(8),
    billId,
    name,
    isPaid,
    createdAt: now,
  });

  // 2 pre-joined roommates with partial claims so judges see live progress
  // and unclaimed items (1x Nasi Kandar, 1x Teh Tarik, 1x Roti Canai) immediately.
  const amin = mkParticipant("Amin", true);
  const hakim = mkParticipant("Hakim", false);
  const participants = [amin, hakim];

  const mkClaim = (item: BillItem, participantId: string, qtyClaimed: number): BillClaim => ({
    id: nanoid(8),
    billId,
    itemId: item.id,
    participantId,
    qtyClaimed,
  });

  const claims: BillClaim[] = [
    mkClaim(items[0], amin.id, 1), // Amin: 1 of 2 nasi kandar
    mkClaim(items[1], amin.id, 1), // Amin: 1 of 3 teh tarik
    mkClaim(items[2], amin.id, 1), // Amin: kongsi telur dadar
    mkClaim(items[2], hakim.id, 1), // Hakim: kongsi telur dadar
    mkClaim(items[3], hakim.id, 1), // Hakim: kongsi kangkung
    mkClaim(items[1], hakim.id, 1), // Hakim: 1 of 3 teh tarik
  ];

  return { bill, items, participants, claims };
}
