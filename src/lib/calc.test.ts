import assert from "node:assert/strict";
import { test } from "node:test";
import { calculateBill, computeBnmRoundingSen, formatRM } from "./calc";
import { createSampleBill } from "./sample-bill";
import { createHostToken, verifyHostToken } from "./host-token";
import { parsePositiveSen, validatePriceInput } from "./parse-sen";
import type { Bill, BillClaim, BillItem, BillParticipant } from "./types";

function makeBill(overrides: Partial<Bill> = {}): Bill {
  return {
    id: "b1",
    restaurantName: "Restoran Pelita Nasi Kandar",
    hostName: "Amin",
    duitnowQrDataUrl: "",
    bankName: "",
    bankAccountNo: "",
    serviceChargeBps: 0,
    sstBps: 0,
    createdAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeItem(overrides: Partial<BillItem> = {}): BillItem {
  return {
    id: "i1",
    billId: "b1",
    name: "Item",
    qty: 1,
    totalPriceSen: 1000,
    isShared: false,
    sortOrder: 0,
    ...overrides,
  };
}

function makeParticipant(overrides: Partial<BillParticipant> = {}): BillParticipant {
  return {
    id: "p1",
    billId: "b1",
    name: "Amin",
    isPaid: false,
    createdAt: "2026-12-02T00:00:00.000Z",
    ...overrides,
  };
}

function makeClaim(overrides: Partial<BillClaim> = {}): BillClaim {
  return { id: "c1", billId: "b1", itemId: "i1", participantId: "p1", qtyClaimed: 1, ...overrides };
}

test("formatRM formats integer sen", () => {
  assert.equal(formatRM(1465), "RM 14.65");
  assert.equal(formatRM(0), "RM 0.00");
  assert.equal(formatRM(5), "RM 0.05");
});

test("formatRM thousand separators", () => {
  assert.equal(formatRM(123456), "RM 1,234.56");
  assert.equal(formatRM(99999999), "RM 999,999.99");
  assert.equal(formatRM(-123456), "-RM 1,234.56");
});

test("single item claim: full amount to one participant", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Roti Canai", totalPriceSen: 250 })];
  const participants = [makeParticipant({ id: "p1", name: "Amin" })];
  const claims = [makeClaim({ participantId: "p1", itemId: "i1", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.participants[0].subtotalSen, 250);
  assert.equal(calc.participants[0].totalSen, 250);
  assert.equal(calc.claimedTotalSen, 250);
  assert.equal(calc.unclaimedTotalSen, 0);
  assert.equal(calc.items[0].claimedQty, 1);
  assert.equal(calc.items[0].remainingQty, 0);
});

test("multi-qty item (3x Teh Tarik): partial and full claims", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Teh Tarik", qty: 3, totalPriceSen: 900 })];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim" }),
  ];

  // Partial: Amin 1 of 3, Hakim 2 of 3 -> fully claimed, 300 sen per unit.
  const partialClaims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 2 }),
  ];
  let calc = calculateBill(bill, items, participants, partialClaims);
  assert.equal(calc.participants[0].subtotalSen, 300);
  assert.equal(calc.participants[1].subtotalSen, 600);
  assert.equal(calc.items[0].claimedQty, 3);
  assert.equal(calc.items[0].remainingQty, 0);
  assert.equal(calc.unclaimedTotalSen, 0);

  // Only Amin claims 2 of 3 -> 1 unit (300 sen) left unclaimed.
  const oneClaim = [makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 2 })];
  calc = calculateBill(bill, items, participants, oneClaim);
  assert.equal(calc.participants[0].subtotalSen, 600);
  assert.equal(calc.items[0].claimedQty, 2);
  assert.equal(calc.items[0].remainingQty, 1);
  assert.equal(calc.unclaimedTotalSen, 300);
});

test("multi-qty odd sen: unit leftovers allocated deterministically", () => {
  // 3x item at total 1000 sen -> floor unit 333, first unit carries the extra 1 sen.
  const bill = makeBill();
  const items = [makeItem({ id: "i1", qty: 3, totalPriceSen: 1000 })];
  const participants = [
    makeParticipant({ id: "p1" }),
    makeParticipant({ id: "p2" }),
    makeParticipant({ id: "p3" }),
  ];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 1 }),
    makeClaim({ id: "c3", itemId: "i1", participantId: "p3", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.deepEqual(
    calc.participants.map((p) => p.subtotalSen).sort(),
    [333, 333, 334],
  );
  assert.equal(calc.claimedTotalSen, 1000);
});

test("3-way kongsi odd-sen split (1000 / 3) sums back to exactly 1000", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Telur Dadar", qty: 1, totalPriceSen: 1000, isShared: true })];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim" }),
    makeParticipant({ id: "p3", name: "Zul" }),
  ];
  const claims = participants.map((p, i) =>
    makeClaim({ id: `c${i}`, itemId: "i1", participantId: p.id, qtyClaimed: 1 }),
  );

  const calc = calculateBill(bill, items, participants, claims);
  assert.deepEqual(
    calc.participants.map((p) => p.subtotalSen).sort(),
    [333, 333, 334],
  );
  const sum = calc.participants.reduce((a, b) => a + b.subtotalSen, 0);
  assert.equal(sum, 1000);
  assert.equal(calc.unclaimedTotalSen, 0);
});

test("qty===1 item auto-kongsi when 2 people claim it", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Roti Canai", qty: 1, totalPriceSen: 250 })];
  const participants = [makeParticipant({ id: "p1" }), makeParticipant({ id: "p2" })];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.deepEqual(calc.participants.map((p) => p.subtotalSen), [125, 125]);
  assert.equal(calc.unclaimedTotalSen, 0);
});

test("proportional 10% service charge + 6% SST per participant", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600 });
  const items = [
    makeItem({ id: "i1", name: "Nasi Kandar Ayam Goreng", qty: 2, totalPriceSen: 2400, sortOrder: 0 }),
    makeItem({ id: "i2", name: "Teh Tarik", qty: 3, totalPriceSen: 900, sortOrder: 1 }),
  ];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim" }),
  ];
  // Amin: both nasi kandar (2400) ; Hakim: all 3 teh tarik (900).
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 2 }),
    makeClaim({ id: "c2", itemId: "i2", participantId: "p2", qtyClaimed: 3 }),
  ];

  const calc = calculateBill(bill, items, participants, claims);
  // Amin: 2400 + 240 SC + 144 SST = 2784
  assert.equal(calc.participants[0].subtotalSen, 2400);
  assert.equal(calc.participants[0].serviceChargeSen, 240);
  assert.equal(calc.participants[0].sstSen, 144);
  assert.equal(calc.participants[0].totalSen, 2784);
  // Hakim: 900 + 90 SC + 54 SST = 1044
  assert.equal(calc.participants[1].subtotalSen, 900);
  assert.equal(calc.participants[1].serviceChargeSen, 90);
  assert.equal(calc.participants[1].sstSen, 54);
  assert.equal(calc.participants[1].totalSen, 1044);
  // Grand total: 3300 + 330 + 198 = 3828
  assert.equal(calc.itemsSubtotalSen, 3300);
  assert.equal(calc.serviceChargeTotalSen, 330);
  assert.equal(calc.sstTotalSen, 198);
  assert.equal(calc.grandTotalSen, 3828);
});

test("unclaimed items and unclaimedTotalSen", () => {
  const bill = makeBill();
  const items = [
    makeItem({ id: "i1", name: "Nasi Kandar", qty: 2, totalPriceSen: 2400, sortOrder: 0 }),
    makeItem({ id: "i2", name: "Kangkung Belacan", totalPriceSen: 800, isShared: true, sortOrder: 1 }),
    makeItem({ id: "i3", name: "Roti Canai", totalPriceSen: 250, sortOrder: 2 }),
  ];
  const participants = [makeParticipant({ id: "p1", name: "Amin" })];
  // Amin: 1 of 2 nasi kandar + the shared kangkung; roti canai untouched.
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i2", participantId: "p1", qtyClaimed: 1 }),
  ];

  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.participants[0].subtotalSen, 1200 + 800);
  // Unclaimed: 1 nasi kandar (1200) + roti canai (250) = 1450
  assert.equal(calc.items[0].unclaimedSen, 1200);
  assert.equal(calc.items[1].unclaimedSen, 0);
  assert.equal(calc.items[2].unclaimedSen, 250);
  assert.equal(calc.items[2].claimedQty, 0);
  assert.equal(calc.items[2].remainingQty, 1);
  assert.equal(calc.unclaimedTotalSen, 1450);
  assert.equal(calc.itemsSubtotalSen, 3450);
  assert.equal(calc.grandTotalSen, 3450);
});

test("ignores claims for unknown items or participants", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", totalPriceSen: 500 })];
  const participants = [makeParticipant({ id: "p1" })];
  const claims = [
    makeClaim({ id: "c1", itemId: "nope", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "ghost", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.claimedTotalSen, 0);
  assert.equal(calc.unclaimedTotalSen, 500);
});

test("claims with qtyClaimed 0 or 1 are ignored", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Nasi Kandar", qty: 2, totalPriceSen: 2400 })];
  const participants = [makeParticipant({ id: "p1" })];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 0 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  // Same participant claiming twice: merged, 1 unit = 1200 sen.
  assert.equal(calc.participants[0].subtotalSen, 1200);
  assert.equal(calc.items[0].claimedQty, 1);
});
test("claimedGrandTotalSen equals grandTotalSen when all items claimed (10% SC + 6% SST)", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600 });
  const items = [
    makeItem({ id: "i1", name: "Nasi Kandar Ayam Goreng", qty: 2, totalPriceSen: 2400, sortOrder: 0 }),
    makeItem({ id: "i2", name: "Teh Tarik", qty: 3, totalPriceSen: 900, sortOrder: 1 }),
    makeItem({ id: "i3", name: "Telur Dadar", totalPriceSen: 450, isShared: true, sortOrder: 2 }),
  ];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim" }),
  ];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 2 }),
    makeClaim({ id: "c2", itemId: "i2", participantId: "p2", qtyClaimed: 3 }),
    makeClaim({ id: "c3", itemId: "i3", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c4", itemId: "i3", participantId: "p2", qtyClaimed: 1 }),
  ];

  const calc = calculateBill(bill, items, participants, claims);
  // Participants only pay proportional SC+SST on their claimed shares, so with
  // everything claimed the sum of totals must equal the bill grand total.
  assert.equal(calc.claimedGrandTotalSen, calc.grandTotalSen);
  assert.equal(calc.unclaimedTotalSen, 0);
  // Participant totals sum to the same figure.
  const sum = calc.participants.reduce((a, b) => a + b.totalSen, 0);
  assert.equal(sum, calc.grandTotalSen);
});

test("claimedQty caps at item.qty on over-claimed multi-qty items", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Teh Tarik", qty: 3, totalPriceSen: 900 })];
  const participants = [
    makeParticipant({ id: "p1" }),
    makeParticipant({ id: "p2" }),
  ];
  // Amin claims 3, Hakim claims 5 -> raw total 8, but only 3 exist.
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 3 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 5 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.items[0].claimedQty, 3);
  assert.equal(calc.items[0].remainingQty, 0);
  // Over-claim beyond stock never allocates more than the item's sen total.
  assert.equal(calc.claimedTotalSen, 900);
  assert.equal(calc.unclaimedTotalSen, 0);
});

test("shared item with 2+ claimers shows full claimedQty and zero remaining", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", name: "Kangkung", qty: 1, totalPriceSen: 800, isShared: true })];
  const participants = [makeParticipant({ id: "p1" }), makeParticipant({ id: "p2" })];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.items[0].claimedQty, 1);
  assert.equal(calc.items[0].remainingQty, 0);
});

test("partial claim pays only proportional SC/SST (1 person claims RM 10 of RM 50 bill)", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600 });
  const items = [makeItem({ id: "i1", name: "Big Bill", qty: 5, totalPriceSen: 5000 })];
  const participants = [makeParticipant({ id: "p1", name: "Amin" })];
  // Amin claims only 1 of 5 units (RM 10.00 out of RM 50.00).
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  // SC 10% of RM 50 = RM 5.00, SST 6% = RM 3.00. Amin's 1/5 share: RM 1.00 + RM 0.60.
  assert.equal(calc.participants[0].subtotalSen, 1000);
  assert.equal(calc.participants[0].serviceChargeSen, 100);
  assert.equal(calc.participants[0].sstSen, 60);
  assert.equal(calc.participants[0].totalSen, 1160); // NOT 1800
  // Bill-level totals stay on the full bill.
  assert.equal(calc.serviceChargeTotalSen, 500);
  assert.equal(calc.sstTotalSen, 300);
  assert.equal(calc.grandTotalSen, 5800);
  assert.equal(calc.unclaimedTotalSen, 4000);
});

test("zero-weight participant never receives remainder sen (Hamilton method)", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600, hostName: "Amin" });
  // Host claims 0 items; Aisyah claims RM 10.00; extra unclaimed items pad the bill.
  const items = [
    makeItem({ id: "i1", name: "Nasi Kandar", qty: 1, totalPriceSen: 1000, sortOrder: 0 }),
    makeItem({ id: "i2", name: "Mega Platter", qty: 1, totalPriceSen: 9900, sortOrder: 1 }),
  ];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }), // host, no claims
    makeParticipant({ id: "p2", name: "Aisyah" }),
  ];
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.participants[0].serviceChargeSen, 0);
  assert.equal(calc.participants[0].sstSen, 0);
  assert.equal(calc.participants[0].totalSen, 0);
  assert.equal(calc.participants[1].subtotalSen, 1000);
  assert.equal(calc.participants[1].serviceChargeSen, 100);
  assert.equal(calc.participants[1].sstSen, 60);
  assert.equal(calc.participants[1].totalSen, 1160);
});

test("computeBnmRoundingSen maps all remainders", () => {
  assert.equal(computeBnmRoundingSen(0), 0);
  assert.equal(computeBnmRoundingSen(1), -1);
  assert.equal(computeBnmRoundingSen(2), -2);
  assert.equal(computeBnmRoundingSen(3), 2);
  assert.equal(computeBnmRoundingSen(4), 1);
  assert.equal(computeBnmRoundingSen(5), 0);
  assert.equal(computeBnmRoundingSen(28479), 1); // -> 28480
});

test("BNM rounding: Rembayung receipt exact math (25890 + 10% SC + 1 = 28480)", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 0, roundingSen: 1 });
  // One item claimed fully by one participant so rounding lands on her.
  const items = [makeItem({ id: "i1", name: "Hidangan Rembayung", qty: 1, totalPriceSen: 25890 })];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Aisyah" }),
  ];
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.itemsSubtotalSen, 25890);
  assert.equal(calc.serviceChargeTotalSen, 2589);
  assert.equal(calc.roundingSen, 1);
  assert.equal(calc.grandTotalSen, 28480);
  // Aisyah: 25890 + 2589 + 1 = 28480; Amin gets nothing (incl. no rounding).
  assert.equal(calc.participants[1].totalSen, 28480);
  assert.equal(calc.participants[0].totalSen, 0);
  assert.equal(calc.participants[0].roundingSen, 0);
  assert.equal(calc.participants[1].roundingSen, 1);
});

test("negative rounding skips zero-weight Host, lands on claimer", () => {
  const bill = makeBill({ serviceChargeBps: 0, sstBps: 0, roundingSen: -2 });
  const items = [makeItem({ id: "i1", name: "Mee", qty: 1, totalPriceSen: 1000 })];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }), // host, no claims
    makeParticipant({ id: "p2", name: "Aisyah" }),
  ];
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.grandTotalSen, 998);
  assert.equal(calc.participants[0].roundingSen, 0);
  assert.equal(calc.participants[0].totalSen, 0);
  assert.equal(calc.participants[1].roundingSen, -2);
  assert.equal(calc.participants[1].totalSen, 998);
  // Participant totals still sum exactly to the grand total.
  assert.equal(
    calc.participants.reduce((a, b) => a + b.totalSen, 0),
    calc.grandTotalSen,
  );
});

test("validatePriceInput strict format checks", () => {
  assert.deepEqual(validatePriceInput("12,50"), { sen: 0, error: "invalid_format" });
  assert.deepEqual(validatePriceInput("1e5"), { sen: 0, error: "invalid_format" });
  assert.deepEqual(validatePriceInput("0.005"), { sen: 0, error: "invalid_format" });
  assert.deepEqual(validatePriceInput("12.345"), { sen: 0, error: "invalid_format" });
  assert.deepEqual(validatePriceInput("abc"), { sen: 0, error: "invalid_format" });
  assert.deepEqual(validatePriceInput("99999999"), { sen: 0, error: "over_cap" });
  assert.deepEqual(validatePriceInput("-5.00"), { sen: 0, error: "not_positive" });
  assert.deepEqual(validatePriceInput("12.50"), { sen: 1250, error: null });
  assert.deepEqual(validatePriceInput("0.05"), { sen: 5, error: null });
  assert.deepEqual(validatePriceInput(""), { sen: 0, error: null });
  assert.equal(parsePositiveSen("12.50"), 1250);
  assert.equal(parsePositiveSen("12,50"), 0);
});

test("demo bill double-tie SC+SST rounding: Amin RM 20.01, Hakim RM 15.37", () => {
  const { bill, items, participants, claims } = createSampleBill();
  const calc = calculateBill(bill, items, participants, claims);
  const amin = calc.participants.find((p) => p.name === "Amin")!;
  const hakim = calc.participants.find((p) => p.name === "Hakim")!;
  assert.equal(amin.subtotalSen, 1725);
  assert.equal(amin.serviceChargeSen, 173);
  assert.equal(amin.sstSen, 103);
  assert.equal(amin.totalSen, 2001); // RM 20.01
  assert.equal(hakim.subtotalSen, 1325);
  assert.equal(hakim.serviceChargeSen, 132);
  assert.equal(hakim.sstSen, 80);
  assert.equal(hakim.totalSen, 1537); // RM 15.37
});

test("negative rounding on an RM 0.00 bill clamps grandTotalSen at 0", () => {
  const bill = makeBill({ roundingSen: -5, serviceChargeBps: 0, sstBps: 0 });
  const items: BillItem[] = [];
  const participants = [makeParticipant({ id: "p1", name: "Amin" })];
  const calc = calculateBill(bill, items, participants, []);
  assert.equal(calc.grandTotalSen, 0);
  assert.equal(calc.roundingSen, 0); // clamped from -5
  assert.equal(calc.participants[0].totalSen, 0);
});

test("createHostToken & verifyHostToken", () => {
  const billId = "abc123";
  const token = createHostToken(billId);
  assert.ok(typeof token === "string" && token.length > 0);
  assert.equal(verifyHostToken(billId, token), true);
  assert.equal(verifyHostToken(billId, "wrong-token"), false);
  assert.equal(verifyHostToken(billId, null), false);
  assert.equal(verifyHostToken(billId, undefined), false);
  assert.equal(verifyHostToken(billId, ""), false);
  assert.equal(verifyHostToken("other-bill", token), false);
});

test("no claims at all: everything unclaimed", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600 });
  const items = [makeItem({ id: "i1", qty: 3, totalPriceSen: 900 })];
  const participants = [makeParticipant({ id: "p1" })];
  const calc = calculateBill(bill, items, participants, []);
  assert.equal(calc.claimedTotalSen, 0);
  assert.equal(calc.unclaimedTotalSen, 900);
  assert.equal(calc.participants[0].totalSen, 0);
  // Grand total still includes SC + SST on the full bill.
  assert.equal(calc.grandTotalSen, 900 + 90 + 54);
});

test("hostOutstandingSen: sums unpaid guests, excludes paid and host", () => {
  const bill = makeBill({ serviceChargeBps: 1000, sstBps: 600, hostName: "Amin" });
  const items = [
    makeItem({ id: "i1", name: "Mee", qty: 1, totalPriceSen: 1000, sortOrder: 0 }),
    makeItem({ id: "i2", name: "Roti", qty: 1, totalPriceSen: 500, sortOrder: 1 }),
  ];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }), // host — excluded even if unpaid
    makeParticipant({ id: "p2", name: "Hakim" }), // paid — excluded
    makeParticipant({ id: "p3", name: "Zul" }), // unpaid — included
  ];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i2", participantId: "p3", qtyClaimed: 1 }),
  ];
  // Mark Hakim paid.
  participants[1].isPaid = true;

  const calc = calculateBill(bill, items, participants, claims);
  // Zul: 500 + proportional SC 50 + SST 30 = 580 (charges are proportional
  // to claimed subtotals; Hakim's claim is 2x Zul's so he carries 2x charge).
  assert.equal(calc.participants[2].totalSen, 580);
  assert.equal(calc.hostOutstandingSen, 580);
});

test("hostOutstandingSen is 0 when everyone paid or unclaimed", () => {
  const bill = makeBill({ hostName: "Amin" });
  const items = [makeItem({ id: "i1", totalPriceSen: 1000 })];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim", isPaid: true }),
  ];
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 })];
  const calc = calculateBill(bill, items, participants, claims);
  assert.equal(calc.hostOutstandingSen, 0);
});

test("corrupt rows (NaN/negative/zero qty) never poison the calculation", () => {
  const bill = makeBill({ serviceChargeBps: 1000, hostName: "Amin" });
  const items = [
    makeItem({ id: "i1", name: "OK Item", totalPriceSen: 1000, sortOrder: 0 }),
    // Stale/corrupt rows as could exist in a hand-edited store.
    makeItem({ id: "i2", name: "Bad Qty", qty: 0, totalPriceSen: 500, sortOrder: 1 }),
    makeItem({ id: "i3", name: "Bad Price", totalPriceSen: NaN, sortOrder: 2 }),
    makeItem({ id: "i4", name: "Negative", totalPriceSen: -300, sortOrder: 3 }),
  ];
  const participants = [
    makeParticipant({ id: "p1", name: "Amin" }),
    makeParticipant({ id: "p2", name: "Hakim" }),
  ];
  const claims = [makeClaim({ id: "c1", itemId: "i1", participantId: "p2", qtyClaimed: 1 })];

  const calc = calculateBill(bill, items, participants, claims);
  // Only prices contribute, not quantities: i1 (1000) + i2 (500, qty clamped
  // to 1) = 1500 + 10% SC = 1650. No NaN anywhere.
  assert.equal(calc.itemsSubtotalSen, 1500);
  assert.equal(calc.serviceChargeTotalSen, 150);
  assert.equal(calc.grandTotalSen, 1650);
  assert.equal(calc.participants[1].subtotalSen, 1000);
  assert.equal(calc.participants[1].serviceChargeSen, 100);
  assert.equal(calc.participants[1].totalSen, 1100);
  assert.ok(Number.isFinite(calc.participants[1].totalSen));
});

test("over-cap bps inputs are clamped (SST 200% treated as 100%)", () => {
  const bill = makeBill({ sstBps: 20000, hostName: "Amin" });
  const items = [makeItem({ id: "i1", totalPriceSen: 1000 })];
  const participants = [makeParticipant({ id: "p1", name: "Amin" })];
  const calc = calculateBill(bill, items, participants, []);
  assert.equal(calc.sstTotalSen, 1000); // clamped to 10000 bps = 100%
});

test("item qty 1 with 2 claims on corrupted qty=0 row still splits safely", () => {
  const bill = makeBill();
  const items = [makeItem({ id: "i1", qty: 0, totalPriceSen: 400 })]; // clamped to qty 1
  const participants = [
    makeParticipant({ id: "p1" }),
    makeParticipant({ id: "p2" }),
  ];
  const claims = [
    makeClaim({ id: "c1", itemId: "i1", participantId: "p1", qtyClaimed: 1 }),
    makeClaim({ id: "c2", itemId: "i1", participantId: "p2", qtyClaimed: 1 }),
  ];
  const calc = calculateBill(bill, items, participants, claims);
  assert.deepEqual(calc.participants.map((p) => p.subtotalSen).sort(), [200, 200]);
});
