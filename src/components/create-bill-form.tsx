"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Camera, ChevronDown, ChevronUp, Loader2, Minus, Plus, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { BankSelect } from "@/components/bank-select";
import { DemoBillButton } from "@/components/demo-bill-button";
import { cn } from "cn";
import { computeBnmRoundingSen, formatRM } from "@/lib/calc";
import { compressQrImage, compressReceiptImage } from "@/lib/compress-image";
import {
  isPriceOverCap,
  parsePositiveSen,
  priceErrorMessage,
  validatePriceInput,
} from "@/lib/parse-sen";
import { useLocalStorageJson, writeLocalStorage } from "@/lib/use-local-storage";

interface DraftItem {
  name: string;
  qty: number;
  rm: string; // user-facing total price in RM, converted to sen on submit
  isShared: boolean;
}

const PAYMENT_KEY = "lauksiapa_host_payment";

interface SavedPayment {
  duitnowQrDataUrl: string;
  bankName: string;
  bankAccountNo: string;
}

interface ScannedReceipt {
  restaurantName?: string;
  items?: { name: string; qty: number; totalPriceSen: number; isShared: boolean }[];
  serviceChargeBps?: number;
  sstBps?: number;
  notAReceipt?: boolean;
}

export function CreateBillForm() {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const receiptRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);

  const [restaurantName, setRestaurantName] = useState("");
  const [hostName, setHostName] = useState("");
  const [items, setItems] = useState<DraftItem[]>([
    { name: "", qty: 1, rm: "", isShared: false },
  ]);
  const [serviceChargeBps, setServiceChargeBps] = useState(1000);
  const [sstBps, setSstBps] = useState(600);
  const [roundingMode, setRoundingMode] = useState<"none" | "auto" | "manual">("none");
  const [manualRoundingSen, setManualRoundingSen] = useState(0);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanProgress, setScanProgress] = useState("");
  const [scanInfo, setScanInfo] = useState("");
  const [scanError, setScanError] = useState("");
  // Progressive disclosure: manual entry stays hidden until asked for (or a
  // scan completes/fails — then the review form opens itself).
  const [formOpen, setFormOpen] = useState(false);
  const [chargesOpen, setChargesOpen] = useState(false);

  // Auto-remembered host payment details (QR, bank, account) across bills.
  const savedPayment = useLocalStorageJson<SavedPayment>(PAYMENT_KEY, {
    duitnowQrDataUrl: "",
    bankName: "",
    bankAccountNo: "",
  });
  const [qrOverride, setQrOverride] = useState<string | null>(null);
  const [bankName, setBankName] = useState<string | null>(null);
  const [bankAccountNo, setBankAccountNo] = useState<string | null>(null);

  const qrDataUrl = qrOverride ?? savedPayment.duitnowQrDataUrl;
  const effectiveBankName = bankName ?? savedPayment.bankName;
  const effectiveBankAccountNo = bankAccountNo ?? savedPayment.bankAccountNo;

  function savePayment(next: Partial<SavedPayment>) {
    try {
      const current = JSON.parse(localStorage.getItem(PAYMENT_KEY) ?? "{}") as SavedPayment;
      writeLocalStorage(PAYMENT_KEY, JSON.stringify({ ...current, ...next }));
    } catch {
      /* storage full/blocked -> payment details just won't persist */
    }
  }

  async function onQrFile(file: File) {
    try {
      const dataUrl = await compressQrImage(file);
      setQrOverride(dataUrl);
      savePayment({ duitnowQrDataUrl: dataUrl });
    } catch {
      setError("Gambar QR tak boleh diproses, cuba gambar lain.");
    }
  }

  async function scanReceipts(files: File[]) {
    if (files.length === 0) return;
    setScanInfo("");
    setScanError("");
    setScanning(true);
    let totalFound = 0;
    let rejectedPhotos = 0;
    try {
      for (let i = 0; i < files.length; i++) {
        setScanProgress(`Membaca gambar ${i + 1}/${files.length} dengan ILMU Vision…`);
        // compressReceiptImage can itself throw (corrupt file, huge image).
        const imageDataUrl = await compressReceiptImage(files[i]);
        const res = await fetch("/api/parse-receipt", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ imageDataUrl }),
        });
        const data = (await res.json().catch(() => null)) as
          | (ScannedReceipt & { error?: string })
          | null;
        if (!res.ok || !data) {
          // 422 = gambar bukan resit (cth. selfie); lain = API/bacaan bermasalah.
          // Non-blocking: user falls straight into manual edit.
          setScanError(data?.error ?? "Resit tak dapat dibaca — isi manual dulu ya.");
          if (res.status === 422) rejectedPhotos++;
          continue;
        }
        const scannedItems = (data.items ?? []).filter(
          (it) => it.name.trim() !== "" && it.totalPriceSen > 0,
        );
        if (scannedItems.length > 0) {
          const mapped = scannedItems.map((it) => ({
            name: it.name,
            qty: it.qty,
            rm: (it.totalPriceSen / 100).toFixed(2),
            isShared: it.isShared,
          }));
          setItems((prev) => {
            // Drop the untouched placeholder row before merging new items.
            const existing = prev.filter((it) => it.name.trim() || it.rm.trim());
            return [...existing, ...mapped];
          });
        }
        // First non-empty name wins; later photos only add items.
        setRestaurantName((prev) => prev.trim() || (data.restaurantName ?? "").trim() || "");
        // A later photo (receipt bottom) may carry the charges the top one lacked.
        if ((data.serviceChargeBps ?? 0) > 0) setServiceChargeBps(data.serviceChargeBps!);
        if ((data.sstBps ?? 0) > 0) setSstBps(data.sstBps!);
        totalFound += scannedItems.length;
      }
      if (totalFound > 0) {
        if (error) setError("");
        setScanInfo(
          rejectedPhotos > 0
            ? `Jumpa ${totalFound} item — ${rejectedPhotos} gambar bukan resit, diabaikan. Semak harga sebelum cipta bil.`
            : `Jumpa ${totalFound} item — semak harga sebelum cipta bil.`,
        );
      } else if (rejectedPhotos > 0) {
        // Single/multi rejected photos — the per-photo scanError set above
        // already carries the server's explanation, keep it.
        setScanInfo("");
      } else {
        setScanError(
          "Tiada item dikenal pasti dalam gambar ni. Snap gambar resit dengan lebih jelas, atau isi manual dulu ya.",
        );
      }
    } catch {
      setScanError(
        "Resit tak dapat dibaca — gambar mungkin rosak atau terlalu besar. Cuba lagi atau isi manual dulu ya.",
      );
    } finally {
      setScanProgress("");
      setScanning(false);
      // Scanned items or the manual-fallback path both need the form visible.
      setFormOpen(true);
    }
  }

  const hasScannedOrItems = scanInfo !== "" || items.some((it) => it.name.trim() || it.rm.trim());

  // Over-cap rows are excluded from the live total — RM 100,000 typos must
  // not silently inflate the preview.
  const itemsSubtotalSen = items.reduce(
    (sum, it) => sum + (isPriceOverCap(it.rm) ? 0 : parsePositiveSen(it.rm)),
    0,
  );
  const scSen = Math.round((itemsSubtotalSen * serviceChargeBps) / 10000);
  const sstSen = Math.round((itemsSubtotalSen * sstBps) / 10000);
  // "auto" recomputes live so editing a price never leaves a stale delta.
  // Manual negative rounding is clamped so the total never dips below zero.
  const preRoundingSen = itemsSubtotalSen + scSen + sstSen;
  const minRoundingSen = Math.max(-5, -preRoundingSen);
  const autoRoundingSen = computeBnmRoundingSen(preRoundingSen);
  const effectiveRoundingSen =
    roundingMode === "auto"
      ? autoRoundingSen
      : roundingMode === "manual"
        ? Math.max(minRoundingSen, Math.min(5, manualRoundingSen))
        : 0;
  const grandSen = itemsSubtotalSen + scSen + sstSen + effectiveRoundingSen;

  function updateItem(idx: number, patch: Partial<DraftItem>) {
    if (error) setError("");
    setItems((prev) => prev.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  }

  // A row is invalid when the price text is malformed OR partially filled
  // without a name/price.
  function rowIsInvalid(it: DraftItem): boolean {
    if (validatePriceInput(it.rm).error !== null) return it.rm.trim() !== "";
    const filled = it.name.trim() !== "" || it.rm.trim() !== "";
    return filled && (!it.name.trim() || parsePositiveSen(it.rm) <= 0);
  }

  async function submit() {
    setError("");
    if (!restaurantName.trim() || !hostName.trim()) {
      setError("Isi nama kedai dan nama kau dulu.");
      return;
    }
    const firstPriceError = items
      .map((it) => validatePriceInput(it.rm).error)
      .find((e) => e !== null);
    const payloadItems = items
      .filter((it) => it.name.trim() || it.rm.trim())
      .map((it) => ({
        name: it.name.trim(),
        qty: it.qty,
        totalPriceSen: parsePositiveSen(it.rm),
        isShared: it.isShared,
      }))
      .filter((it) => it.name !== "" && it.totalPriceSen > 0);
    if (firstPriceError) {
      setError(priceErrorMessage(firstPriceError) ?? "Harga tak sah.");
      return;
    }
    if (payloadItems.length === 0 || items.some(rowIsInvalid)) {
      setError("Harga setiap lauk/air mesti lebih daripada RM 0.00 (dan ada nama).");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          restaurantName: restaurantName.trim(),
          hostName: hostName.trim(),
          duitnowQrDataUrl: qrDataUrl,
          bankName: effectiveBankName.trim(),
          bankAccountNo: effectiveBankAccountNo.trim(),
          serviceChargeBps,
          sstBps,
          roundingSen: effectiveRoundingSen,
          items: payloadItems,
        }),
      });
      const data = (await res.json()) as { billId?: string; hostToken?: string; error?: string };
      if (!res.ok || !data.billId) throw new Error(data.error ?? "Cipta bil gagal");
      writeLocalStorage(`lauksiapa_host_${data.billId}`, "1");
      if (data.hostToken) {
        writeLocalStorage(`lauksiapa_host_token_${data.billId}`, data.hostToken);
      }
      router.push(`/b/${data.billId}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Cipta bil gagal");
      setSubmitting(false);
    }
  }

  return (
    <div className="flex flex-col gap-3">
        <input
          ref={cameraRef}
          type="file"
          accept="image/*"
          // capture: rear camera on mobile, file picker on desktop
          capture="environment"
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) void scanReceipts(files);
            e.target.value = "";
          }}
        />
        <input
          ref={receiptRef}
          type="file"
          accept="image/*"
          multiple
          className="hidden"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            if (files.length > 0) void scanReceipts(files);
            e.target.value = "";
          }}
        />

        {/* Scan-first hero dropzone */}
        <div className="rounded-2xl border-2 border-dashed border-primary/35 bg-card p-5 text-center shadow-xs">
          <div className="mx-auto flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
            <Camera className="size-5" aria-hidden="true" />
          </div>
          <p className="mt-2.5 text-sm font-bold">Snap / Upload Gambar Resit</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Sokong resit panjang (multi-gambar) · AI baca automatik
          </p>
          <div className="mt-3.5 flex flex-col gap-2 sm:flex-row">
            <Button
              type="button"
              className="h-12 flex-1 rounded-xl text-sm font-semibold"
              disabled={scanning}
              onClick={() => cameraRef.current?.click()}
            >
              {scanning ? (
                <>
                  <Loader2 className="animate-spin" /> {scanProgress || "Membaca resit…"}
                </>
              ) : (
                <>
                  <Camera /> Ambil Gambar
                </>
              )}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="h-12 flex-1 rounded-xl text-sm font-semibold"
              disabled={scanning}
              onClick={() => receiptRef.current?.click()}
            >
              <Upload /> Pilih Dari Galeri
            </Button>
          </div>
        </div>

        <DemoBillButton />

        {/* Manual entry toggle */}
        <div className="rounded-xl border bg-card overflow-hidden">
          <button
            type="button"
            aria-expanded={formOpen}
            onClick={() => setFormOpen((v) => !v)}
            className="flex min-h-12 w-full items-center justify-between px-4 py-3 text-xs font-semibold hover:bg-muted/50"
          >
            <span>
              {hasScannedOrItems
                ? `Semak & Edit Bil (${items.filter((it) => it.name.trim() || it.rm.trim()).length} item)`
                : "✍️ Atau taip item secara manual"}
            </span>
            <span className="flex shrink-0 items-center gap-1">
              {formOpen ? "Tutup" : "Buka"}{" "}
              {formOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </span>
          </button>
        </div>

        {formOpen && (
        <div className="rounded-2xl border bg-card p-4 shadow-xs flex flex-col gap-4">
        {hasScannedOrItems && !scanning && (
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => receiptRef.current?.click()}
          >
            <Plus /> Tambah Gambar Resit
          </Button>
        )}
        {scanInfo && (
          <Badge variant="outline" className="w-fit border-settled/40 text-settled">
            {scanInfo}
          </Badge>
        )}
        {scanError && (
          <p role="alert" className="rounded-lg bg-alert/10 px-3 py-2 text-sm text-alert">
            {scanError}
          </p>
        )}
        <div className="flex flex-col gap-1.5">
          <label htmlFor="restaurant-name" className="text-sm font-medium">
            Nama Kedai <span className="text-destructive" aria-hidden="true">*</span>
          </label>
          <Input
            id="restaurant-name"
            required
            value={restaurantName}
            onChange={(e) => {
              if (error) setError("");
              setRestaurantName(e.target.value);
            }}
            placeholder="cth. Restoran Pelita Nasi Kandar"
            className={cn(
              "h-11",
              error && !restaurantName.trim() && "border-destructive",
            )}
          />
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="host-name" className="text-sm font-medium">
            Nama Kau (Host) <span className="text-destructive" aria-hidden="true">*</span>
          </label>
          <Input
            id="host-name"
            required
            value={hostName}
            onChange={(e) => {
              if (error) setError("");
              setHostName(e.target.value);
            }}
            placeholder="cth. Amin"
            className={cn(
              "h-11",
              error && !hostName.trim() && "border-destructive",
            )}
          />
        </div>

        <div className="flex flex-col gap-2.5">
          <span className="text-sm font-medium">Lauk & Air</span>
          {items.map((it, idx) => {
            const invalid = rowIsInvalid(it);
            const priceCheck = validatePriceInput(it.rm);
            return (
            <div
              key={idx}
              className={cn(
                "rounded-xl border bg-background/60 p-3 flex flex-col gap-2",
                invalid && "border-destructive",
              )}
            >
              <div className="flex items-center gap-2">
                <Input
                  aria-label={`Nama item ${idx + 1}`}
                  value={it.name}
                  onChange={(e) => updateItem(idx, { name: e.target.value })}
                  placeholder="cth. Nasi Kandar Ayam"
                  className={cn("h-11 flex-1", invalid && !it.name.trim() && "border-destructive")}
                />
                <button
                  type="button"
                  aria-label={`Buang item ${idx + 1}`}
                  onClick={() => {
                    if (error) setError("");
                    setItems((prev) => prev.filter((_, i) => i !== idx));
                  }}
                  disabled={items.length === 1}
                  className="flex size-11 shrink-0 items-center justify-center rounded-lg text-muted-foreground hover:bg-muted disabled:opacity-40"
                >
                  <X className="size-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center rounded-lg border">
                  <button
                    type="button"
                    aria-label={`Kurangkan qty item ${idx + 1}`}
                    onClick={() => updateItem(idx, { qty: Math.max(1, it.qty - 1) })}
                    className="flex size-11 items-center justify-center rounded-l-lg hover:bg-muted"
                  >
                    <Minus className="size-4" />
                  </button>
                  <span aria-live="polite" className="w-6 text-center font-mono text-sm tabular-nums">
                    {it.qty}
                  </span>
                  <button
                    type="button"
                    aria-label={`Tambah qty item ${idx + 1}`}
                    onClick={() => updateItem(idx, { qty: Math.min(99, it.qty + 1) })}
                    className="flex size-11 items-center justify-center rounded-r-lg hover:bg-muted"
                  >
                    <Plus className="size-4" />
                  </button>
                </div>
                <div className="relative min-w-[6.5rem] flex-1">
                  <span className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 font-mono text-xs text-muted-foreground">
                    RM
                  </span>
                  <Input
                    inputMode="decimal"
                    aria-label={`Harga jumlah item ${idx + 1}`}
                    value={it.rm}
                    onChange={(e) => updateItem(idx, { rm: e.target.value })}
                    placeholder="0.00"
                    className={cn(
                      "h-11 pr-2.5 pl-8 text-right font-mono tabular-nums",
                      priceCheck.error !== null && "border-destructive",
                    )}
                  />
                </div>
                <button
                  type="button"
                  aria-pressed={it.isShared}
                  onClick={() => updateItem(idx, { isShared: !it.isShared })}
                  className={cn(
                    "h-11 shrink-0 rounded-lg border px-3 text-xs font-semibold transition-colors",
                    it.isShared
                      ? "border-alert/40 bg-alert/10 text-alert"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  Kongsi
                </button>
              </div>
              {priceCheck.error !== null && (
                <p role="alert" className="text-xs text-destructive">
                  {priceErrorMessage(priceCheck.error)}
                </p>
              )}
            </div>
            );
          })}
          <Button
            type="button"
            variant="outline"
            className="h-11 rounded-xl"
            onClick={() => {
              if (error) setError("");
              setItems((prev) => [...prev, { name: "", qty: 1, rm: "", isShared: false }]);
            }}
          >
            <Plus /> Tambah Lauk / Air
          </Button>
        </div>

        {/* Collapsible charges accordion */}
        <div className="flex flex-col gap-2.5">
          <button
            type="button"
            aria-expanded={chargesOpen}
            onClick={() => setChargesOpen((v) => !v)}
            className="flex min-h-11 w-full items-center justify-between rounded-xl border bg-background/60 px-3 py-2 text-xs"
          >
            <span className="text-left">
              <span className="font-semibold">Caj Kedai</span>
              <span className="text-muted-foreground">
                {" "}
                · {serviceChargeBps / 100}% SC · {sstBps / 100}% SST
                {effectiveRoundingSen !== 0 ? ` · ${formatRM(effectiveRoundingSen)}` : ""}
              </span>
            </span>
            <span className="flex shrink-0 items-center gap-1 text-muted-foreground">
              Ubah
              {chargesOpen ? <ChevronUp className="size-4" /> : <ChevronDown className="size-4" />}
            </span>
          </button>
          {chargesOpen && (
            <div className="flex flex-col gap-2.5">
              <div className="flex items-center gap-2">
                <span className="w-24 shrink-0 text-xs text-muted-foreground">Service Charge</span>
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
                <span className="w-24 shrink-0 text-xs text-muted-foreground">SST</span>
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
                <span className="w-24 shrink-0 text-xs text-muted-foreground">Rounding</span>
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
                  Auto 5-sen
                </button>
              </div>
              <div className="flex items-center gap-2 pl-0 sm:pl-[6.5rem]">
                <div className="inline-flex items-center rounded-lg border">
                  <button
                    type="button"
                    aria-label="Kurangkan rounding 1 sen"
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
                    aria-label="Tambah rounding 1 sen"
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
                  {roundingMode === "auto" ? "Auto" : roundingMode === "manual" ? "Manual" : "Tiada"}
                </span>
              </div>
            </div>
          )}
          <div className="flex items-baseline justify-between pt-1 text-sm">
            <span className="text-muted-foreground">Jumlah + caj</span>
            <span className="font-mono text-base font-semibold tabular-nums">
              {formatRM(grandSen)}
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-2">
          <span className="text-sm font-medium">DuitNow QR Host (pilihan)</span>
          {qrDataUrl ? (
            <div className="flex items-center gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element -- data URL snapshot, no optimizer needed */}
              <img
                src={qrDataUrl}
                alt="DuitNow QR host"
                className="size-20 rounded-lg border object-cover"
              />
              <Button
                type="button"
                variant="outline"
                className="h-11"
                onClick={() => {
                  setQrOverride("");
                  savePayment({ duitnowQrDataUrl: "" });
                }}
              >
                <X /> Buang QR
              </Button>
            </div>
          ) : (
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void onQrFile(file);
                e.target.value = "";
              }}
            />
          )}
          {!qrDataUrl && (
            <Button type="button" variant="outline" className="h-11 rounded-xl" onClick={() => fileRef.current?.click()}>
              <Upload /> Upload QR DuitNow
            </Button>
          )}
          <div className="flex flex-col gap-2.5">
            <BankSelect
              label="Nama bank"
              value={effectiveBankName}
              onChange={(bank) => {
                setBankName(bank);
                savePayment({ bankName: bank });
              }}
              className="w-full"
            />
            <Input
              aria-label="No. akaun"
              inputMode="numeric"
              value={effectiveBankAccountNo}
              onChange={(e) => {
                setBankAccountNo(e.target.value);
                savePayment({ bankAccountNo: e.target.value });
              }}
              placeholder="No. Akaun"
              className="h-11 w-full font-mono"
            />
          </div>
          <Badge variant="secondary" className="w-fit">
            QR & bank auto-remember untuk bil seterusnya
          </Badge>
        </div>

        {error && (
          <p role="alert" className="rounded-lg bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        )}

        <Button
          type="button"
          className="h-12 rounded-xl text-base font-semibold"
          disabled={submitting}
          onClick={() => void submit()}
        >
          {submitting ? "Mencipta…" : "Cipta Bil & Kongsi Link"}
        </Button>
        </div>
        )}
    </div>
  );
}
