import { promises as fs } from "node:fs";
import path from "node:path";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Bill, BillClaim, BillItem, BillParticipant } from "./types";

export interface BillSnapshot {
  bill: Bill;
  items: BillItem[];
  participants: BillParticipant[];
  claims: BillClaim[];
}

export interface NewBillInput {
  bill: Bill;
  items: (Omit<BillItem, "id" | "billId" | "sortOrder"> & { sortOrder?: number })[];
  participant?: Pick<BillParticipant, "name">;
}

export interface BillStore {
  createBill(input: NewBillInput): Promise<Bill>;
  seedBill(snapshot: BillSnapshot): Promise<Bill>;
  getBill(billId: string): Promise<BillSnapshot | null>;
  updateBill(billId: string, patch: Partial<Bill>): Promise<Bill | null>;
  upsertParticipant(billId: string, name: string): Promise<BillParticipant | null>;
  deleteParticipant(billId: string, participantId: string): Promise<boolean>;
  togglePaid(billId: string, participantId: string): Promise<BillParticipant | null>;
  setPaid(billId: string, participantId: string, isPaid: boolean): Promise<void>;
  upsertClaim(billId: string, itemId: string, participantId: string, qtyClaimed: number): Promise<void>;
  updateItems(billId: string, items: BillItem[]): Promise<void>;
}

interface DbShape {
  bills: Record<string, Bill>;
  items: Record<string, BillItem[]>;
  participants: Record<string, BillParticipant[]>;
  claims: Record<string, BillClaim[]>;
}

const EMPTY_DB: DbShape = { bills: {}, items: {}, participants: {}, claims: {} };

// Local JSON fallback so Day 1-2 testing works before Supabase is wired (Task 03).
// shortcut: single-process file locking, fine for local dev only; swap for Supabase in prod.
export class LocalJsonBillStore implements BillStore {
  constructor(private readonly filePath = path.join(process.cwd(), ".data", "bills.json")) {}

  private async read(): Promise<DbShape> {
    try {
      return { ...EMPTY_DB, ...(JSON.parse(await fs.readFile(this.filePath, "utf8")) as DbShape) };
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === "ENOENT") return { ...EMPTY_DB };
      throw e;
    }
  }

  private async write(db: DbShape): Promise<void> {
    await fs.mkdir(path.dirname(this.filePath), { recursive: true });
    await fs.writeFile(this.filePath, JSON.stringify(db, null, 2), "utf8");
  }

  private id(len = 10): string {
    // crypto.randomUUID is available in Node 19+ and Edge; used for portability.
    return crypto.randomUUID().replace(/-/g, "").slice(0, len);
  }

  async createBill(input: NewBillInput): Promise<Bill> {
    const db = await this.read();
    const billId = this.id();
    const bill: Bill = { ...input.bill, id: billId, createdAt: new Date().toISOString() };
    db.bills[billId] = bill;
    db.items[billId] = input.items.map((item, i) => ({
      ...item,
      id: this.id(8),
      billId,
      sortOrder: item.sortOrder ?? i,
    }));
    db.participants[billId] = [];
    db.claims[billId] = [];
    if (input.participant) {
      db.participants[billId].push({
        id: this.id(8),
        billId,
        name: input.participant.name,
        isPaid: true, // Host already settled the cashier at the table
        createdAt: new Date().toISOString(),
      });
    }
    await this.write(db);
    return bill;
  }

  async seedBill(snapshot: BillSnapshot): Promise<Bill> {
    const db = await this.read();
    const billId = this.id();
    const bill: Bill = { ...snapshot.bill, id: billId };
    db.bills[billId] = bill;
    db.items[billId] = snapshot.items.map((item) => ({ ...item, billId }));
    db.participants[billId] = snapshot.participants.map((p) => ({ ...p, billId }));
    db.claims[billId] = snapshot.claims.map((c) => ({ ...c, billId }));
    await this.write(db);
    return bill;
  }

  async getBill(billId: string): Promise<BillSnapshot | null> {
    const db = await this.read();
    const bill = db.bills[billId];
    if (!bill) return null;
    return {
      bill,
      items: [...(db.items[billId] ?? [])].sort((a, b) => a.sortOrder - b.sortOrder),
      participants: db.participants[billId] ?? [],
      claims: db.claims[billId] ?? [],
    };
  }

  async updateBill(billId: string, patch: Partial<Bill>): Promise<Bill | null> {
    const db = await this.read();
    const bill = db.bills[billId];
    if (!bill) return null;
    db.bills[billId] = { ...bill, ...patch, id: billId };
    await this.write(db);
    return db.bills[billId];
  }

  async upsertParticipant(billId: string, name: string): Promise<BillParticipant | null> {
    const db = await this.read();
    if (!db.bills[billId]) return null;
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Nama kosong la");
    const existing = (db.participants[billId] ?? []).find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase(),
    );
    if (existing) return existing;
    const participant: BillParticipant = {
      id: this.id(8),
      billId,
      name: trimmed,
      isPaid: false,
      createdAt: new Date().toISOString(),
    };
    db.participants[billId] = [...(db.participants[billId] ?? []), participant];
    await this.write(db);
    return participant;
  }

  async deleteParticipant(billId: string, participantId: string): Promise<boolean> {
    const db = await this.read();
    if (!db.bills[billId]) return false;
    const exists = (db.participants[billId] ?? []).some((p) => p.id === participantId);
    if (!exists) return false;
    db.participants[billId] = (db.participants[billId] ?? []).filter((p) => p.id !== participantId);
    db.claims[billId] = (db.claims[billId] ?? []).filter((c) => c.participantId !== participantId);
    await this.write(db);
    return true;
  }

  async togglePaid(billId: string, participantId: string): Promise<BillParticipant | null> {
    const db = await this.read();
    if (!db.bills[billId]) return null;
    const list = db.participants[billId] ?? [];
    const idx = list.findIndex((p) => p.id === participantId);
    if (idx === -1) return null;
    list[idx] = { ...list[idx], isPaid: !list[idx].isPaid };
    await this.write(db);
    return list[idx];
  }

  async setPaid(billId: string, participantId: string, isPaid: boolean): Promise<void> {
    const db = await this.read();
    if (!db.bills[billId]) return;
    const list = db.participants[billId] ?? [];
    const idx = list.findIndex((p) => p.id === participantId);
    if (idx === -1) return;
    list[idx] = { ...list[idx], isPaid };
    await this.write(db);
  }

  async upsertClaim(
    billId: string,
    itemId: string,
    participantId: string,
    qtyClaimed: number,
  ): Promise<void> {
    const db = await this.read();
    if (!db.bills[billId]) return;
    const list = db.claims[billId] ?? [];
    const idx = list.findIndex(
      (c) => c.itemId === itemId && c.participantId === participantId,
    );
    if (qtyClaimed <= 0) {
      if (idx !== -1) list.splice(idx, 1);
    } else if (idx !== -1) {
      list[idx] = { ...list[idx], qtyClaimed };
    } else {
      list.push({ id: this.id(8), billId, itemId, participantId, qtyClaimed });
    }
    db.claims[billId] = list;
    await this.write(db);
  }

  async updateItems(billId: string, items: BillItem[]): Promise<void> {
    const db = await this.read();
    if (!db.bills[billId]) return;
    db.items[billId] = items.map((item, i) => ({
      ...item,
      id: item.id || this.id(8), // freshly added items arrive with empty ids
      billId,
      sortOrder: item.sortOrder ?? i,
    }));
    // Remove claims for deleted items and clamp stale counts to new stock.
    db.claims[billId] = clampClaims(db.claims[billId] ?? [], db.items[billId]);
    await this.write(db);
  }
}

// Snake_case row shapes <-> camelCase domain objects.
interface BillRow {
  id: string;
  restaurant_name: string;
  host_name: string;
  duitnow_qr_data_url: string;
  bank_name: string;
  bank_account_no: string;
  service_charge_bps: number;
  sst_bps: number;
  rounding_sen?: number;
  created_at: string;
}

interface ItemRow {
  id: string;
  bill_id: string;
  name: string;
  qty: number;
  total_price_sen: number;
  is_shared: boolean;
  sort_order: number;
}

interface ParticipantRow {
  id: string;
  bill_id: string;
  name: string;
  is_paid: boolean;
  created_at: string;
}

interface ClaimRow {
  id: string;
  bill_id: string;
  item_id: string;
  participant_id: string;
  qty_claimed: number;
}

const newId = (len = 10) => crypto.randomUUID().replace(/-/g, "").slice(0, len);

// After items change (qty lowered, kongsi toggled), stale claims must be
// clamped so nobody holds qtyClaimed > 1 on a 1x/kongsi item or a total
// above the new stock.
function clampClaims(claims: BillClaim[], items: BillItem[]): BillClaim[] {
  const byId = new Map(items.map((it) => [it.id, it]));
  const perItem = new Map<string, number>();
  const kept: BillClaim[] = [];
  for (const c of claims) {
    const item = byId.get(c.itemId);
    if (!item || c.qtyClaimed <= 0) continue;
    if (item.isShared || item.qty === 1) {
      kept.push({ ...c, qtyClaimed: 1 });
      continue;
    }
    const used = perItem.get(c.itemId) ?? 0;
    const allowed = Math.min(c.qtyClaimed, item.qty - used);
    if (allowed <= 0) continue; // excess claim dropped entirely
    perItem.set(c.itemId, used + allowed);
    kept.push({ ...c, qtyClaimed: allowed });
  }
  return kept;
}

export class SupabaseBillStore implements BillStore {
  private readonly client: SupabaseClient;

  constructor(url: string, anonKey: string) {
    this.client = createClient(url, anonKey);
  }

  private static billToRow(bill: Bill): BillRow {
    return {
      id: bill.id,
      restaurant_name: bill.restaurantName,
      host_name: bill.hostName,
      duitnow_qr_data_url: bill.duitnowQrDataUrl,
      bank_name: bill.bankName,
      bank_account_no: bill.bankAccountNo,
      service_charge_bps: bill.serviceChargeBps,
      sst_bps: bill.sstBps,
      rounding_sen: bill.roundingSen ?? 0,
      created_at: bill.createdAt,
    };
  }

  private static billFromRow(row: BillRow): Bill {
    return {
      id: row.id,
      restaurantName: row.restaurant_name,
      hostName: row.host_name,
      duitnowQrDataUrl: row.duitnow_qr_data_url,
      bankName: row.bank_name,
      bankAccountNo: row.bank_account_no,
      serviceChargeBps: row.service_charge_bps,
      sstBps: row.sst_bps,
      roundingSen: row.rounding_sen ?? 0,
      createdAt: row.created_at,
    };
  }

  // Inserts/updates send rounding_sen; if the migration hasn't run yet,
  // retry without it so live prod keeps working.
  private async upsertBillRow(row: BillRow, update: boolean): Promise<void> {
    const table = this.client.from("bills");
    const op = update ? table.update(row).eq("id", row.id) : table.insert(row);
    const { error } = await op;
    if (error && /rounding_sen/i.test(error.message)) {
      const { rounding_sen: _omit, ...withoutRounding } = row;
      void _omit;
      const retry = update
        ? this.client.from("bills").update(withoutRounding).eq("id", row.id)
        : this.client.from("bills").insert(withoutRounding);
      const { error: retryError } = await retry;
      if (retryError) throw new Error(`Supabase upsert bill: ${retryError.message}`);
      return;
    }
    if (error) throw new Error(`Supabase upsert bill: ${error.message}`);
  }

  private static itemToRow(item: BillItem): ItemRow {
    return {
      id: item.id,
      bill_id: item.billId,
      name: item.name,
      qty: item.qty,
      total_price_sen: item.totalPriceSen,
      is_shared: item.isShared,
      sort_order: item.sortOrder,
    };
  }

  private static itemFromRow(row: ItemRow): BillItem {
    return {
      id: row.id,
      billId: row.bill_id,
      name: row.name,
      qty: row.qty,
      totalPriceSen: row.total_price_sen,
      isShared: row.is_shared,
      sortOrder: row.sort_order,
    };
  }

  async createBill(input: NewBillInput): Promise<Bill> {
    return this.insertGraph(
      { ...input.bill, id: newId(), createdAt: new Date().toISOString() },
      input.items,
      input.participant,
    );
  }

  async seedBill(snapshot: BillSnapshot): Promise<Bill> {
    const bill = { ...snapshot.bill, id: newId() };
    const client = this.client;

    await this.upsertBillRow(SupabaseBillStore.billToRow(bill), false);

    if (snapshot.items.length > 0) {
      const { error: itemsErr } = await client
        .from("bill_items")
        .insert(snapshot.items.map((it) => SupabaseBillStore.itemToRow({ ...it, billId: bill.id })));
      if (itemsErr) throw new Error(`Supabase insert items: ${itemsErr.message}`);
    }
    if (snapshot.participants.length > 0) {
      const { error: pErr } = await client.from("bill_participants").insert(
        snapshot.participants.map((p) => ({
          id: p.id,
          bill_id: bill.id,
          name: p.name,
          is_paid: p.isPaid,
          created_at: p.createdAt,
        })),
      );
      if (pErr) throw new Error(`Supabase insert participants: ${pErr.message}`);
    }
    if (snapshot.claims.length > 0) {
      const { error: cErr } = await client.from("bill_claims").insert(
        snapshot.claims.map((c) => ({
          id: c.id,
          bill_id: bill.id,
          item_id: c.itemId,
          participant_id: c.participantId,
          qty_claimed: c.qtyClaimed,
        })),
      );
      if (cErr) throw new Error(`Supabase insert claims: ${cErr.message}`);
    }
    return bill;
  }

  private async insertGraph(
    bill: Bill,
    items: (Omit<BillItem, "id" | "billId" | "sortOrder"> & { sortOrder?: number })[],
    participant?: Pick<BillParticipant, "name">,
  ): Promise<Bill> {
    const client = this.client;
    await this.upsertBillRow(SupabaseBillStore.billToRow(bill), false);

    const itemRows: ItemRow[] = items.map((it, i) => ({
      id: newId(8),
      bill_id: bill.id,
      name: it.name,
      qty: it.qty,
      total_price_sen: it.totalPriceSen,
      is_shared: it.isShared,
      sort_order: it.sortOrder ?? i,
    }));
    if (itemRows.length > 0) {
      const { error: itemsErr } = await client.from("bill_items").insert(itemRows);
      if (itemsErr) throw new Error(`Supabase insert items: ${itemsErr.message}`);
    }

    if (participant?.name) {
      const { error: pErr } = await client.from("bill_participants").insert({
        id: newId(8),
        bill_id: bill.id,
        name: participant.name,
        is_paid: true, // Host already settled the cashier at the table
        created_at: new Date().toISOString(),
      });
      if (pErr) throw new Error(`Supabase insert participant: ${pErr.message}`);
    }
    return bill;
  }

  async getBill(billId: string): Promise<BillSnapshot | null> {
    const client = this.client;
    const { data: billData, error } = await client.from("bills").select("*").eq("id", billId).maybeSingle<BillRow>();
    if (error) throw new Error(`Supabase get bill: ${error.message}`);
    if (!billData) return null;

    const [itemsRes, participantsRes, claimsRes] = await Promise.all([
      client.from("bill_items").select("*").eq("bill_id", billId).order("sort_order"),
      client.from("bill_participants").select("*").eq("bill_id", billId).order("created_at"),
      client.from("bill_claims").select("*").eq("bill_id", billId),
    ]);
    if (itemsRes.error) throw new Error(`Supabase get items: ${itemsRes.error.message}`);
    if (participantsRes.error) throw new Error(`Supabase get participants: ${participantsRes.error.message}`);
    if (claimsRes.error) throw new Error(`Supabase get claims: ${claimsRes.error.message}`);

    return {
      bill: SupabaseBillStore.billFromRow(billData),
      items: (itemsRes.data as ItemRow[]).map(SupabaseBillStore.itemFromRow),
      participants: (participantsRes.data as ParticipantRow[]).map((p) => ({
        id: p.id,
        billId: p.bill_id,
        name: p.name,
        isPaid: p.is_paid,
        createdAt: p.created_at,
      })),
      claims: (claimsRes.data as ClaimRow[]).map((c) => ({
        id: c.id,
        billId: c.bill_id,
        itemId: c.item_id,
        participantId: c.participant_id,
        qtyClaimed: c.qty_claimed,
      })),
    };
  }

  async updateBill(billId: string, patch: Partial<Bill>): Promise<Bill | null> {
    const row: Partial<BillRow> = {};
    if (patch.restaurantName !== undefined) row.restaurant_name = patch.restaurantName;
    if (patch.duitnowQrDataUrl !== undefined) row.duitnow_qr_data_url = patch.duitnowQrDataUrl;
    if (patch.bankName !== undefined) row.bank_name = patch.bankName;
    if (patch.bankAccountNo !== undefined) row.bank_account_no = patch.bankAccountNo;
    if (patch.serviceChargeBps !== undefined) row.service_charge_bps = patch.serviceChargeBps;
    if (patch.sstBps !== undefined) row.sst_bps = patch.sstBps;
    if (patch.roundingSen !== undefined) row.rounding_sen = patch.roundingSen;

    if (Object.keys(row).length > 0) {
      const table = this.client.from("bills");
      const { error } = await table.update(row).eq("id", billId);
      if (error && /rounding_sen/i.test(error.message) && row.rounding_sen !== undefined) {
        // Migration not run yet — retry without the new column.
        const { rounding_sen: _omit, ...withoutRounding } = row;
        void _omit;
        const { error: retryError } = await this.client
          .from("bills")
          .update(withoutRounding)
          .eq("id", billId);
        if (retryError) throw new Error(`Supabase update bill: ${retryError.message}`);
      } else if (error) {
        throw new Error(`Supabase update bill: ${error.message}`);
      }
    }
    const snapshot = await this.getBill(billId);
    return snapshot?.bill ?? null;
  }

  async upsertParticipant(billId: string, name: string): Promise<BillParticipant | null> {
    const trimmed = name.trim();
    if (!trimmed) throw new Error("Nama kosong la");
    const client = this.client;
    const { data: existing, error: findErr } = await client
      .from("bill_participants")
      .select("*")
      .eq("bill_id", billId)
      .ilike("name", trimmed)
      .maybeSingle<ParticipantRow>();
    if (findErr) throw new Error(`Supabase find participant: ${findErr.message}`);
    if (existing) {
      return {
        id: existing.id,
        billId: existing.bill_id,
        name: existing.name,
        isPaid: existing.is_paid,
        createdAt: existing.created_at,
      };
    }
    const row: ParticipantRow = {
      id: newId(8),
      bill_id: billId,
      name: trimmed,
      is_paid: false,
      created_at: new Date().toISOString(),
    };
    const { error } = await client.from("bill_participants").insert(row);
    if (error) throw new Error(`Supabase insert participant: ${error.message}`);
    return {
      id: row.id,
      billId: row.bill_id,
      name: row.name,
      isPaid: row.is_paid,
      createdAt: row.created_at,
    };
  }

  async togglePaid(billId: string, participantId: string): Promise<BillParticipant | null> {
    const client = this.client;
    const { data, error } = await client
      .from("bill_participants")
      .select("*")
      .eq("bill_id", billId)
      .eq("id", participantId)
      .maybeSingle<ParticipantRow>();
    if (error) throw new Error(`Supabase get participant: ${error.message}`);
    if (!data) return null;
    const { error: updateErr } = await client
      .from("bill_participants")
      .update({ is_paid: !data.is_paid })
      .eq("id", participantId);
    if (updateErr) throw new Error(`Supabase toggle paid: ${updateErr.message}`);
    return {
      id: data.id,
      billId: data.bill_id,
      name: data.name,
      isPaid: !data.is_paid,
      createdAt: data.created_at,
    };
  }

  async deleteParticipant(billId: string, participantId: string): Promise<boolean> {
    const client = this.client;
    // Claims cascade on participant delete (FK on delete cascade).
    const { error } = await client
      .from("bill_participants")
      .delete()
      .eq("id", participantId)
      .eq("bill_id", billId);
    if (error) throw new Error(`Supabase delete participant: ${error.message}`);
    return true;
  }

  async setPaid(billId: string, participantId: string, isPaid: boolean): Promise<void> {
    const { error } = await this.client
      .from("bill_participants")
      .update({ is_paid: isPaid })
      .eq("id", participantId)
      .eq("bill_id", billId);
    if (error) throw new Error(`Supabase set paid: ${error.message}`);
  }

  async upsertClaim(
    billId: string,
    itemId: string,
    participantId: string,
    qtyClaimed: number,
  ): Promise<void> {
    const client = this.client;
    if (qtyClaimed <= 0) {
      const { error } = await client
        .from("bill_claims")
        .delete()
        .eq("item_id", itemId)
        .eq("participant_id", participantId);
      if (error) throw new Error(`Supabase delete claim: ${error.message}`);
      return;
    }
    // unique(item_id, participant_id) makes upsert clean.
    const { error } = await client.from("bill_claims").upsert(
      {
        id: newId(8),
        bill_id: billId,
        item_id: itemId,
        participant_id: participantId,
        qty_claimed: qtyClaimed,
      },
      { onConflict: "item_id,participant_id" },
    );
    if (error) throw new Error(`Supabase upsert claim: ${error.message}`);
  }

  async updateItems(billId: string, items: BillItem[]): Promise<void> {
    const client = this.client;
    const rows = items.map((it, i) =>
      SupabaseBillStore.itemToRow({
        ...it,
        id: it.id || newId(8),
        billId,
        sortOrder: it.sortOrder ?? i,
      }),
    );
    // Upsert by id: deleting by bill_id would cascade-wipe every claim.
    if (rows.length > 0) {
      const { error } = await client.from("bill_items").upsert(rows, { onConflict: "id" });
      if (error) throw new Error(`Supabase upsert items: ${error.message}`);
    }
    const keepIds = new Set(rows.map((r) => r.id));
    const { data: existing, error: selErr } = await client
      .from("bill_items")
      .select("id")
      .eq("bill_id", billId);
    if (selErr) throw new Error(`Supabase list items: ${selErr.message}`);
    const removedIds = (existing as { id: string }[])
      .map((r) => r.id)
      .filter((id) => !keepIds.has(id));
    if (removedIds.length > 0) {
      const { error: delErr } = await client.from("bill_items").delete().in("id", removedIds);
      if (delErr) throw new Error(`Supabase delete items: ${delErr.message}`);
    }

    // Clamp stale claims to the new item stock (claims for deleted items
    // were already cascade-removed by the delete above).
    const { data: claimRows, error: claimErr } = await client
      .from("bill_claims")
      .select("*")
      .eq("bill_id", billId);
    if (claimErr) throw new Error(`Supabase list claims: ${claimErr.message}`);
    const currentClaims = (claimRows as ClaimRow[]).map((c) => ({
      id: c.id,
      billId: c.bill_id,
      itemId: c.item_id,
      participantId: c.participant_id,
      qtyClaimed: c.qty_claimed,
    }));
    const clamped = clampClaims(currentClaims, items);
    for (let i = 0; i < currentClaims.length; i++) {
      if (clamped.find((c) => c.id === currentClaims[i].id)?.qtyClaimed !== currentClaims[i].qtyClaimed) {
        const target = clamped.find((c) => c.id === currentClaims[i].id);
        if (!target) {
          const { error } = await client.from("bill_claims").delete().eq("id", currentClaims[i].id);
          if (error) throw new Error(`Supabase delete claim: ${error.message}`);
        } else {
          const { error } = await client
            .from("bill_claims")
            .update({ qty_claimed: target.qtyClaimed })
            .eq("id", target.id);
          if (error) throw new Error(`Supabase clamp claim: ${error.message}`);
        }
      }
    }
  }
}

let storeSingleton: BillStore | null = null;

export function getBillStore(): BillStore {
  if (storeSingleton) return storeSingleton;
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  // "anon key" was renamed "publishable key" in newer Supabase projects —
  // accept both so either env-var name activates the Supabase store.
  const anonKey =
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  storeSingleton =
    url && anonKey ? new SupabaseBillStore(url, anonKey) : new LocalJsonBillStore();
  return storeSingleton;
}
