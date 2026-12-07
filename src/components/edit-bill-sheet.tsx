"use client";

import { useRef, useState } from "react";
import { Check, Plus, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { BankSelect } from "@/components/bank-select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "cn";
import { computeBnmRoundingSen, formatRM } from "@/lib/calc";
import { compressQrImage } from "@/lib/compress-image";
import {
  isPriceOverCap,
  parsePositiveSen,
  priceErrorMessage,
  validatePriceInput,
} from "@/lib/parse-sen";
import { writeLocalStorage } from "@/lib/use-local-storage";
import { useLang } from "@/lib/i18n";
import type { Bill, BillClaim, BillItem, BillParticipant } from "@/lib/types";

interface EditDraftItem extends Partial<BillItem> {
  name: string;
  qty: number;
  rm: string;
  isShared: boolean;
}

interface EditBillSheetProps {
  bill: Bill;
  items: BillItem[];
  claims: BillClaim[];
  participants: BillParticipant[];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (patch: {
    restaurantName?: string;
    serviceChargeBps?: number;
    sstBps?: number;
    roundingSen?: number;
    duitnowQrDataUrl?: string;
    bankName?: string;
    bankAccountNo?: string;
    items: BillItem[];
  }) => Promise<boolean>;
}

function toDraft(items: BillItem[]): EditDraftItem[] {
  return items.map((it) => ({
    id: it.id,
    name: it.name,
    qty: it.qty,
    rm: (it.totalPriceSen / 100).toFixed(2),
    isShared: it.isShared,
    sortOrder: it.sortOrder,
  }));
}

// Initial subtotal from the saved bill (not the live draft).
function billSubtotal(items: BillItem[]): number {
  return items.reduce((sum, it) => sum + it.totalPriceSen, 0);
}

export function EditBillSheet({ bill, items, claims, participants, open, onOpenChange, onSave }: EditBillSheetProps) {
  // key on open so a fresh draft state is created each time the sheet opens
  return open ? (
    <EditBillSheetInner
      key={`${bill.id}-${items.length}-${items[0]?.id ?? ""}`}
      bill={bill}
      items={items}
      claims={claims}
      participants={participants}
      onOpenChange={onOpenChange}
      onSave={onSave}
    />
  ) : null;
}

function EditBillSheetInner({
  bill,
  items,
  claims,
  participants,
  onOpenChange,
  onSave,
}: Omit<EditBillSheetProps, "open">) {
  const { lang, t } = useLang();
  // Rendered only when open=true; closing unmounts this tree entirely.
  const open = true;
  const qrFileRef = useRef<HTMLInputElement>(null);
  const [restaurantName, setRestaurantName] = useState(bill.restaurantName);
  const [serviceChargeBps, setServiceChargeBps] = useState(bill.serviceChargeBps);
  const [sstBps, setSstBps] = useState(bill.sstBps);
  const [draftItems, setDraftItems] = useState<EditDraftItem[]>(toDraft(items));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [confirmDeleteIdx, setConfirmDeleteIdx] = useState<number | null>(null);

  // Host payment details — prefilled, persisted to localStorage on save.
  const [qrDataUrl, setQrDataUrl] = useState(bill.duitnowQrDataUrl);
  const [bankName, setBankName] = useState(bill.bankName);
  const [bankAccountNo, setBankAccountNo] = useState(bill.bankAccountNo);

  // Over-cap rows excluded so typos never inflate the live subtotal.
  const itemsSubtotalSen = draftItems.reduce(
    (sum, it) => sum + (isPriceOverCap(it.rm) ? 0 : parsePositiveSen(it.rm)),
    0,
  );
  const scSen = Math.round((itemsSubtotalSen * serviceChargeBps) / 10000);
  const sstSen = Math.round((itemsSubtotalSen * sstBps) / 10000);

  // "auto" matches the current receipt's natural BNM delta; a stored value
  // that matches it re-selects auto, anything non-zero is manual. Manual
  // negative rounding is clamped so the total never dips below zero.
  const preRoundingSen = itemsSubtotalSen + scSen + sstSen;
  const minRoundingSen = Math.max(-5, -preRoundingSen);
  const autoRoundingSen = computeBnmRoundingSen(preRoundingSen);
  const [roundingMode, setRoundingMode] = useState<"none" | "auto" | "manual">(() => {
    const stored = bill.roundingSen ?? 0;
    if (stored === 0) return "none";
    if (stored === computeBnmRoundingSen(billSubtotal(items) + Math.round((billSubtotal(items) * bill.serviceChargeBps) / 10000) + Math.round((billSubtotal(items) * bill.sstBps) / 10000))) {
      return "auto";
    }
    return "manual";
  });
  const [manualRoundingSen, setManualRoundingSen] = useState(bill.roundingSen ?? 0);
  const effectiveRoundingSen =
    roundingMode === "auto"
      ? autoRoundingSen
      : roundingMode === "manual"
        ? Math.max(minRoundingSen, Math.min(5, manualRoundingSen))
        : 0;

  async function onQrFile(file: File) {
    try {
      const dataUrl = await compressQrImage(file);
      setQrDataUrl(dataUrl);
    } catch {
      setError(t.edit.qrInvalid);
    }
  }

  function updateDraft(idx: number, patch: Partial<EditDraftItem>) {
    setDraftItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  function rowIsInvalid(it: EditDraftItem): boolean {
    if (validatePriceInput(it.rm).error !== null) return it.rm.trim() !== "";
    const filled = it.name.trim() !== "" || it.rm.trim() !== "";
    return filled && (!it.name.trim() || parsePositiveSen(it.rm) <= 0);
  }

  function claimerNamesFor(itemId: string | undefined): string[] {
    if (!itemId) return [];
    return claims
      .filter((c) => c.itemId === itemId && c.qtyClaimed > 0)
      .map((c) => participants.find((p) => p.id === c.participantId)?.name ?? "?");
  }

  async function save() {
    const payloadItems = draftItems
      .filter((it) => it.name.trim() || it.rm.trim())
      .map((it, i) => ({
        id: it.id ?? "",
        billId: bill.id,
        name: it.name.trim(),
        qty: it.qty,
        totalPriceSen: parsePositiveSen(it.rm),
        isShared: it.isShared,
        sortOrder: i,
      }))
      .filter((it) => it.name !== "" && it.totalPriceSen > 0);
    const firstPriceError = draftItems
      .map((it) => validatePriceInput(it.rm).error)
      .find((e) => e !== null);
    if (firstPriceError) {
      setError(priceErrorMessage(firstPriceError, lang) ?? t.edit.invalidPriceFallback);
      return;
    }
    if (draftItems.some(rowIsInvalid) || payloadItems.length === 0) {
      setError(t.edit.errItemMin);
      return;
    }
    setError("");
    setSaving(true);
    const ok = await onSave({
      restaurantName: restaurantName.trim() || bill.restaurantName,
      serviceChargeBps,
      sstBps,
      roundingSen: effectiveRoundingSen,
      duitnowQrDataUrl: qrDataUrl,
      bankName: bankName.trim(),
      bankAccountNo: bankAccountNo.trim(),
      items: payloadItems,
    });
    if (ok) {
      // Keep the host's remembered payment details in sync (strict private
      // browsing can make localStorage throw or hold corrupted JSON).
      let saved: Record<string, string> = {};
      try {
        saved = JSON.parse(localStorage.getItem("lauksiapa_host_payment") ?? "{}") as Record<string, string>;
      } catch {
        saved = {};
      }
      writeLocalStorage("lauksiapa_host_payment", JSON.stringify({
        ...saved,
        duitnowQrDataUrl: qrDataUrl,
        bankName: bankName.trim(),
        bankAccountNo: bankAccountNo.trim(),
      }));
    }
    setSaving(false);
    // Stay open on failure so the host's edits aren't thrown away.
    if (ok) onOpenChange(false);
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        initialFocus={false}
        className="mx-auto flex max-h-[88dvh] max-w-md flex-col gap-0 overflow-hidden p-0"
      >
        <SheetHeader className="shrink-0 border-b border-dashed px-4 py-3.5 pr-14">
          <SheetTitle>{t.edit.title}</SheetTitle>
          <SheetDescription>{t.edit.description}</SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 pt-4 pb-4">
          <div className="flex flex-col gap-4">
          {error && (
            <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          )}
          <div className="flex flex-col gap-1.5">
            <label htmlFor="edit-restaurant" className="text-sm font-medium">
              {t.edit.restaurantLabel}
            </label>
            <Input
              id="edit-restaurant"
              value={restaurantName}
              onChange={(e) => setRestaurantName(e.target.value)}
              className="h-11"
            />
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t.edit.chargesLabel}</span>
            <div className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">{t.edit.serviceCharge}</span>
              {[0, 1000].map((bps) => (
                <button
                  key={bps}
                  type="button"
                  aria-pressed={serviceChargeBps === bps}
                  onClick={() => setServiceChargeBps(bps)}
                  className={cn(
                    "h-11 flex-1 rounded-lg border font-mono text-sm tabular-nums transition-colors",
                    serviceChargeBps === bps
                      ? "border-primary bg-primary/10 font-semibold text-primary"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {bps / 100}%
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">{t.edit.sst}</span>
              {[0, 600, 800].map((bps) => (
                <button
                  key={bps}
                  type="button"
                  aria-pressed={sstBps === bps}
                  onClick={() => setSstBps(bps)}
                  className={cn(
                    "h-11 flex-1 rounded-lg border font-mono text-sm tabular-nums transition-colors",
                    sstBps === bps
                      ? "border-primary bg-primary/10 font-semibold text-primary"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {bps / 100}%
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <span className="w-24 shrink-0 text-xs text-muted-foreground">{t.edit.rounding}</span>
              <button
                type="button"
                aria-pressed={roundingMode === "none"}
                onClick={() => setRoundingMode("none")}
                className={cn(
                  "h-11 flex-1 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors",
                  roundingMode === "none"
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                RM 0.00
              </button>
              <button
                type="button"
                aria-pressed={roundingMode === "auto"}
                onClick={() => setRoundingMode("auto")}
                className={cn(
                  "h-11 flex-1 rounded-lg border text-xs font-medium whitespace-nowrap transition-colors",
                  roundingMode === "auto"
                    ? "border-primary bg-primary/10 font-semibold text-primary"
                    : "border-border text-muted-foreground hover:bg-muted",
                )}
              >
                {t.edit.auto5Sen}
              </button>
            </div>
            <div className="flex items-center gap-2 pl-0 sm:pl-[6.5rem]">
              <div className="inline-flex items-center rounded-lg border">
                <button
                  type="button"
                  aria-label={t.edit.decRoundingAria}
                  disabled={effectiveRoundingSen <= minRoundingSen}
                  onClick={() => {
                    setRoundingMode("manual");
                    setManualRoundingSen(Math.max(minRoundingSen, effectiveRoundingSen - 1));
                  }}
                  className="h-11 w-11 rounded-l-lg text-sm font-semibold text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  −1
                </button>
                <span className="min-w-[4.75rem] px-2 text-center font-mono text-xs font-medium tabular-nums">
                  {effectiveRoundingSen === 0
                    ? "RM 0.00"
                    : `${effectiveRoundingSen > 0 ? "+" : "-"}${formatRM(Math.abs(effectiveRoundingSen))}`}
                </span>
                <button
                  type="button"
                  aria-label={t.edit.incRoundingAria}
                  onClick={() => {
                    setRoundingMode("manual");
                    setManualRoundingSen(Math.min(5, effectiveRoundingSen + 1));
                  }}
                  className="h-11 w-11 rounded-r-lg text-sm font-semibold text-muted-foreground hover:bg-muted"
                >
                  +1
                </button>
              </div>
              <span className="text-xs text-muted-foreground">
                {roundingMode === "auto" ? t.edit.roundingAuto : roundingMode === "manual" ? t.edit.roundingManual : t.edit.roundingNone}
              </span>
            </div>
          </div>

          {/* DuitNow QR & Bank Host */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t.edit.qrBankLabel}</span>
            <input
              ref={qrFileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onQrFile(file);
                e.target.value = "";
              }}
            />
            {qrDataUrl ? (
              <div className="flex items-center gap-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL, no optimizer needed */}
                <img src={qrDataUrl} alt={t.edit.qrAlt} className="size-20 rounded-lg border object-cover" />
                <div className="flex flex-col gap-1.5">
                  <Button type="button" variant="outline" className="h-11" onClick={() => qrFileRef.current?.click()}>
                    <Upload /> {t.edit.replaceQr}
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    className="h-11"
                    onClick={() => setQrDataUrl("")}
                  >
                    <X /> {t.edit.removeQr}
                  </Button>
                </div>
              </div>
            ) : (
              <Button type="button" variant="outline" className="h-11" onClick={() => qrFileRef.current?.click()}>
                <Upload /> {t.edit.uploadQr}
              </Button>
            )}
            <div className="flex flex-col gap-2.5">
              <BankSelect
                label={t.edit.bankLabel}
                value={bankName}
                onChange={setBankName}
                className="w-full"
              />
              <Input
                aria-label={t.edit.accountAria}
                inputMode="numeric"
                value={bankAccountNo}
                onChange={(e) => setBankAccountNo(e.target.value)}
                placeholder={t.edit.accountPlaceholder}
                className="h-11 w-full font-mono"
              />
            </div>
          </div>

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">{t.edit.itemsLabel}</span>
            {draftItems.map((it, idx) => {
              const invalid = rowIsInvalid(it);
              const priceCheck = validatePriceInput(it.rm);
              return (
              <div
                key={idx}
                className={cn(
                  "flex flex-col gap-1.5 rounded-lg border border-dashed p-2.5",
                  invalid && "border-destructive",
                )}
              >
                <div className="flex items-center gap-2">
                  <Input
                    aria-label={t.edit.itemNameAria(idx + 1)}
                    value={it.name}
                    onChange={(e) => updateDraft(idx, { name: e.target.value })}
                    className={cn("h-11 flex-1", invalid && !it.name.trim() && "border-destructive")}
                  />
                  <button
                    type="button"
                    aria-label={t.edit.removeItemAria(idx + 1)}
                    onClick={() => {
                      if (claimerNamesFor(it.id).length > 0) {
                        setConfirmDeleteIdx((prev) => (prev === idx ? null : idx));
                      } else {
                        setDraftItems((prev) => prev.filter((_, i) => i !== idx));
                      }
                    }}
                    disabled={draftItems.length === 1}
                    className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-40"
                  >
                    <X className="size-4" />
                  </button>
                </div>
                {confirmDeleteIdx === idx && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-alert/10 px-3 py-2 text-xs text-alert">
                    <span>
                      {t.edit.claimedConfirm(claimerNamesFor(it.id).join(", "))}
                    </span>
                    <span className="flex gap-1.5">
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-9"
                        onClick={() => {
                          setConfirmDeleteIdx(null);
                          setDraftItems((prev) => prev.filter((_, i) => i !== idx));
                        }}
                      >
                        {t.edit.confirmRemove}
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-9"
                        onClick={() => setConfirmDeleteIdx(null)}
                      >
                        {t.edit.cancel}
                      </Button>
                    </span>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  <div className="flex items-center rounded-lg border">
                    <button
                      type="button"
                      aria-label={t.edit.decQtyAria(idx + 1)}
                      onClick={() => updateDraft(idx, { qty: Math.max(1, it.qty - 1) })}
                      className="h-11 w-11 hover:bg-muted"
                    >
                      −
                    </button>
                    <span className="w-6 text-center font-mono text-sm tabular-nums">{it.qty}</span>
                    <button
                      type="button"
                      aria-label={t.edit.incQtyAria(idx + 1)}
                      onClick={() => updateDraft(idx, { qty: Math.min(99, it.qty + 1) })}
                      className="h-11 w-11 hover:bg-muted"
                    >
                      +
                    </button>
                  </div>
                  <div className="relative min-w-0 flex-1">
                    <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                      RM
                    </span>
                    <Input
                      inputMode="decimal"
                      aria-label={t.edit.itemPriceAria(idx + 1)}
                      value={it.rm}
                      onChange={(e) => updateDraft(idx, { rm: e.target.value })}
                      className={cn(
                        "h-11 pr-2.5 pl-8 text-right font-mono tabular-nums",
                        priceCheck.error !== null && "border-destructive",
                      )}
                    />
                  </div>
                  <button
                    type="button"
                    aria-pressed={it.isShared}
                    onClick={() => updateDraft(idx, { isShared: !it.isShared })}
                    className={cn(
                      "h-11 shrink-0 rounded-lg border px-3 text-xs font-semibold transition-colors",
                      it.isShared
                        ? "border-alert/40 bg-alert/10 text-alert"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {t.edit.shared}
                  </button>
                </div>
                {priceCheck.error !== null && (
                  <p role="alert" className="text-xs text-destructive">
                    {priceErrorMessage(priceCheck.error, lang)}
                  </p>
                )}
              </div>
              );
            })}
            <Button
              type="button"
              variant="outline"
              className="h-11"
              onClick={() =>
                setDraftItems((prev) => [...prev, { name: "", qty: 1, rm: "", isShared: false }])
              }
            >
              <Plus /> {t.edit.addItem}
            </Button>
          </div>

          </div>
        </div>

        {/* Sticky drawer footer — Simpan Edit never scrolls away */}
        <div className="shrink-0 border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <Button
            className="h-12 w-full rounded-xl text-base font-semibold"
            disabled={saving}
            onClick={() => void save()}
          >
            <Check /> {saving ? t.edit.saving : t.edit.saveBtn}
          </Button>
        </div>
      </SheetContent>
    </Sheet>
  );
}
