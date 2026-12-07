"use client";

import { useState } from "react";
import { Check, Copy, Download, Share2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Separator } from "@/components/ui/separator";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatRM } from "@/lib/calc";
import type { OverpaidAlert } from "@/lib/api";
import type { Bill, BillItem, ParticipantBreakdown } from "@/lib/types";

interface PaySheetProps {
  bill: Bill;
  items: BillItem[];
  myBreakdown: ParticipantBreakdown | null;
  allBreakdowns: ParticipantBreakdown[];
  hostOutstandingSen?: number;
  overpaidAlerts: OverpaidAlert[];
  isHost: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onPaid: () => void;
}

export function PaySheet({
  bill,
  items,
  myBreakdown,
  allBreakdowns,
  hostOutstandingSen,
  overpaidAlerts,
  isHost,
  open,
  onOpenChange,
  onPaid,
}: PaySheetProps) {
  const [copiedWhat, setCopiedWhat] = useState("");

  function copy(text: string, what: string) {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedWhat(what);
        setTimeout(() => setCopiedWhat(""), 2000);
      })
      .catch(() => window.prompt(`Salin ${what}:`, text));
  }

  if (!myBreakdown) return null;
  const claimedItems = items.filter((item) => (myBreakdown.itemSen[item.id] ?? 0) > 0);

  // RM 0.00 participants can't mark Dah Bayar — count them out so the
  // host's collection progress can still reach 100%.
  const activeBreakdowns = allBreakdowns.filter((p) => p.totalSen > 0);
  const paidCount = activeBreakdowns.filter((p) => p.isPaid).length;
  const unpaidTotalSen = allBreakdowns
    .filter((p) => !p.isPaid)
    .reduce((sum, p) => sum + p.totalSen, 0);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="bottom"
        className="mx-auto flex max-h-[88dvh] max-w-md flex-col gap-0 overflow-hidden p-0"
      >
        <SheetHeader className="shrink-0 border-b border-dashed px-4 py-3.5 pr-14">
          <SheetTitle>{isHost ? "Ringkasan Host" : "Bayar & Settle"}</SheetTitle>
          <SheetDescription>
            {isHost
              ? "Kau Host bil ni — dah bayar kedai"
              : `Teruskan bayaran ke host: ${bill.hostName}`}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-3">
            {/* Host collection status */}
            {isHost && (
              <section
                aria-label="Status kutipan"
                className="flex flex-col gap-1.5 rounded-lg border border-dashed p-3 text-sm"
              >
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Sudah bayar</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {activeBreakdowns.length > 0
                      ? `${paidCount}/${activeBreakdowns.length} ahli`
                      : "Belum ada tuntutan"}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Baki belum dikutip</span>
                  <span className="font-mono font-semibold tabular-nums text-alert">
                    {formatRM(unpaidTotalSen)}
                  </span>
                </div>
                {typeof hostOutstandingSen === "number" && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Kutipan bersih (excl. bahagian kau)</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatRM(hostOutstandingSen)}
                    </span>
                  </div>
                )}
                {overpaidAlerts.length > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Perlu refund</span>
                    <span className="font-mono font-semibold tabular-nums text-alert">
                      {overpaidAlerts.map((a) => `${a.name} ${formatRM(a.refundSen)}`).join(" · ")}
                    </span>
                  </div>
                )}
              </section>
            )}

            {/* Itemized mini receipt */}
            <section
              aria-label="Pecahan bil kau"
              className="flex flex-col gap-1.5 rounded-lg border border-dashed p-3 text-sm"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                {isHost ? "Bahagian Kau" : bill.restaurantName}
              </p>
              <Separator className="border-dashed" />
              {claimedItems.map((item) => (
                <div key={item.id} className="flex justify-between gap-2">
                  <span className="truncate">{item.name}</span>
                  <span className="shrink-0 font-mono tabular-nums">
                    {formatRM(myBreakdown.itemSen[item.id] ?? 0)}
                  </span>
                </div>
              ))}
              {claimedItems.length === 0 && (
                <p className="text-sm text-muted-foreground">Kau belum tanda lauk lagi.</p>
              )}
              <Separator className="border-dashed" />
              <div className="flex justify-between text-muted-foreground">
                <span>Lauk subtotal</span>
                <span className="font-mono tabular-nums">{formatRM(myBreakdown.subtotalSen)}</span>
              </div>
              {bill.serviceChargeBps > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Service Charge ({bill.serviceChargeBps / 100}%)</span>
                  <span className="font-mono tabular-nums">
                    {formatRM(myBreakdown.serviceChargeSen)}
                  </span>
                </div>
              )}
              {bill.sstBps > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>SST ({bill.sstBps / 100}%)</span>
                  <span className="font-mono tabular-nums">{formatRM(myBreakdown.sstSen)}</span>
                </div>
              )}
              {myBreakdown.roundingSen !== 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>Rounding</span>
                  <span className="font-mono tabular-nums">
                    {myBreakdown.roundingSen > 0 ? "+" : ""}
                    {formatRM(myBreakdown.roundingSen).replace("RM ", "")}
                  </span>
                </div>
              )}
              <Separator className="border-dashed" />
              <div className="flex justify-between text-base font-bold">
                <span>{isHost ? "Bahagian Kau" : "Jumlah Kau"}</span>
                <span className="font-mono tabular-nums">{formatRM(myBreakdown.totalSen)}</span>
              </div>
            </section>

            {/* Host QR (always shown: guests pay from it, host previews it) */}
            {bill.duitnowQrDataUrl && (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL, no optimizer needed */}
                <img src={bill.duitnowQrDataUrl} alt="DuitNow QR host" className="size-40" />
                <a
                  href={bill.duitnowQrDataUrl}
                  download="lauksiapa-duitnow-qr.jpg"
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium hover:bg-muted"
                >
                  <Download className="size-4" /> Simpan QR
                </a>
              </div>
            )}

            {!isHost && (
              <>
                {bill.bankAccountNo && (
                  <div className="flex flex-col gap-1.5 text-sm">
                    {bill.bankName && (
                      <span className="text-muted-foreground">{bill.bankName}</span>
                    )}
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-base tracking-wide tabular-nums">
                        {bill.bankAccountNo}
                      </span>
                      <button
                        type="button"
                        className="inline-flex h-11 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium hover:bg-muted"
                        onClick={() => copy(bill.bankAccountNo, "no. akaun")}
                      >
                        {copiedWhat === "no. akaun" ? (
                          <Check className="size-4" />
                        ) : (
                          <Copy className="size-4" />
                        )}
                        Salin No. Akaun
                      </button>
                    </div>
                  </div>
                )}
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => copy((myBreakdown.totalSen / 100).toFixed(2), "jumlah")}
                >
                  {copiedWhat === "jumlah" ? <Check /> : <Copy />} Salin Jumlah
                </Button>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() =>
                    window.open(
                      `https://wa.me/?text=${encodeURIComponent(
                        `Resit ${bill.restaurantName} dah split! Tanda lauk kau sini: ${window.location.href}`,
                      )}`,
                      "_blank",
                      "noopener",
                    )
                  }
                >
                  <Share2 /> Kongsi Link ke WhatsApp
                </Button>
                <Badge variant="secondary" className="mx-auto w-fit">
                  {bill.duitnowQrDataUrl
                    ? "Scan DuitNow QR & bayar exact amount"
                    : bill.bankAccountNo
                      ? "Transfer ke no. akaun di atas & bayar exact amount"
                      : `Bayar terus kepada ${bill.hostName} & tekan Saya Dah Bayar`}
                </Badge>
              </>
            )}
          </div>
        </div>

        {/* Sticky bottom footer: the primary CTA never scrolls away */}
        <div className="shrink-0 border-t bg-card px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))] flex flex-col gap-2">
          {!isHost ? (
            <>
              <Button
                className="h-12 w-full rounded-xl bg-settled text-base font-semibold text-white hover:bg-settled/85"
                aria-pressed={myBreakdown.isPaid}
                disabled={!myBreakdown.isPaid && myBreakdown.totalSen <= 0}
                onClick={onPaid}
              >
                {myBreakdown.isPaid ? (
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={3}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="size-4"
                    aria-hidden="true"
                  >
                    <path d="M20 6 9 17l-5-5" className="animate-check-draw" />
                  </svg>
                ) : (
                  <Check />
                )}
                {myBreakdown.isPaid ? "Dah Bayar (tap untuk buang)" : "Saya Dah Bayar"}
              </Button>
              {!myBreakdown.isPaid && myBreakdown.totalSen <= 0 && (
                <p role="note" className="text-center text-xs text-muted-foreground">
                  Tanda lauk kau dulu sebelum tanda Dah Bayar.
                </p>
              )}
            </>
          ) : (
            <Button
              className="h-12 w-full rounded-xl text-base font-semibold"
              onClick={() =>
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(
                    `Resit ${bill.restaurantName} dah split! Tanda lauk kau sini: ${window.location.href}`,
                  )}`,
                  "_blank",
                  "noopener",
                )
              }
            >
              <Share2 /> Kongsi Link ke WhatsApp
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
