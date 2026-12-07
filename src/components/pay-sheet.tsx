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
import { useLang } from "@/lib/i18n";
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
  const { t } = useLang();
  const [copiedWhat, setCopiedWhat] = useState("");

  function copy(text: string, what: string) {
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopiedWhat(what);
        setTimeout(() => setCopiedWhat(""), 2000);
      })
      .catch(() => window.prompt(t.pay.copyPrompt(what), text));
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
          <SheetTitle>{isHost ? t.pay.hostTitle : t.pay.guestTitle}</SheetTitle>
          <SheetDescription>
            {isHost ? t.pay.hostDesc : t.pay.guestDesc(bill.hostName)}
          </SheetDescription>
        </SheetHeader>

        <div className="flex-1 overflow-y-auto px-4 py-4">
          <div className="flex flex-col gap-3">
            {/* Host collection status */}
            {isHost && (
              <section
                aria-label={t.pay.collectionAria}
                className="flex flex-col gap-1.5 rounded-lg border border-dashed p-3 text-sm"
              >
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.pay.paidLabel}</span>
                  <span className="font-mono font-semibold tabular-nums">
                    {activeBreakdowns.length > 0
                      ? t.pay.paidProgress(paidCount, activeBreakdowns.length)
                      : t.pay.noClaimsYet}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">{t.pay.uncollectedLabel}</span>
                  <span className="font-mono font-semibold tabular-nums text-alert">
                    {formatRM(unpaidTotalSen)}
                  </span>
                </div>
                {typeof hostOutstandingSen === "number" && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t.pay.netCollectionLabel}</span>
                    <span className="font-mono font-semibold tabular-nums">
                      {formatRM(hostOutstandingSen)}
                    </span>
                  </div>
                )}
                {overpaidAlerts.length > 0 && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">{t.pay.refundNeededLabel}</span>
                    <span className="font-mono font-semibold tabular-nums text-alert">
                      {overpaidAlerts.map((a) => `${a.name} ${formatRM(a.refundSen)}`).join(" · ")}
                    </span>
                  </div>
                )}
              </section>
            )}

            {/* Itemized mini receipt */}
            <section
              aria-label={t.pay.breakdownAria}
              className="flex flex-col gap-1.5 rounded-lg border border-dashed p-3 text-sm"
            >
              <p className="text-xs font-semibold text-muted-foreground">
                {isHost ? t.pay.yourShare : bill.restaurantName}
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
                <p className="text-sm text-muted-foreground">{t.pay.noItemsClaimed}</p>
              )}
              <Separator className="border-dashed" />
              <div className="flex justify-between text-muted-foreground">
                <span>{t.pay.itemsSubtotal}</span>
                <span className="font-mono tabular-nums">{formatRM(myBreakdown.subtotalSen)}</span>
              </div>
              {bill.serviceChargeBps > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>{t.pay.serviceCharge(bill.serviceChargeBps / 100)}</span>
                  <span className="font-mono tabular-nums">
                    {formatRM(myBreakdown.serviceChargeSen)}
                  </span>
                </div>
              )}
              {bill.sstBps > 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>{t.pay.sst(bill.sstBps / 100)}</span>
                  <span className="font-mono tabular-nums">{formatRM(myBreakdown.sstSen)}</span>
                </div>
              )}
              {myBreakdown.roundingSen !== 0 && (
                <div className="flex justify-between text-muted-foreground">
                  <span>{t.pay.rounding}</span>
                  <span className="font-mono tabular-nums">
                    {myBreakdown.roundingSen > 0 ? "+" : ""}
                    {formatRM(myBreakdown.roundingSen).replace("RM ", "")}
                  </span>
                </div>
              )}
              <Separator className="border-dashed" />
              <div className="flex justify-between text-base font-bold">
                <span>{isHost ? t.pay.yourShare : t.pay.yourTotal}</span>
                <span className="font-mono tabular-nums">{formatRM(myBreakdown.totalSen)}</span>
              </div>
            </section>

            {/* Host QR (always shown: guests pay from it, host previews it) */}
            {bill.duitnowQrDataUrl && (
              <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-3">
                {/* eslint-disable-next-line @next/next/no-img-element -- data URL, no optimizer needed */}
                <img src={bill.duitnowQrDataUrl} alt={t.pay.qrAlt} className="size-40" />
                <a
                  href={bill.duitnowQrDataUrl}
                  download="lauksiapa-duitnow-qr.jpg"
                  className="inline-flex h-11 items-center gap-1.5 rounded-lg border px-4 text-sm font-medium hover:bg-muted"
                >
                  <Download className="size-4" /> {t.pay.saveQr}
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
                        onClick={() => copy(bill.bankAccountNo, t.pay.whatAccount)}
                      >
                        {copiedWhat === t.pay.whatAccount ? (
                          <Check className="size-4" />
                        ) : (
                          <Copy className="size-4" />
                        )}
                        {t.pay.copyAccount}
                      </button>
                    </div>
                  </div>
                )}
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() => copy((myBreakdown.totalSen / 100).toFixed(2), t.pay.whatAmount)}
                >
                  {copiedWhat === t.pay.whatAmount ? <Check /> : <Copy />} {t.pay.copyAmount}
                </Button>
                <Button
                  variant="outline"
                  className="h-11"
                  onClick={() =>
                    window.open(
                      `https://wa.me/?text=${encodeURIComponent(
                        t.pay.waShareText(bill.restaurantName, window.location.href),
                      )}`,
                      "_blank",
                      "noopener",
                    )
                  }
                >
                  <Share2 /> {t.pay.shareWhatsApp}
                </Button>
                <Badge variant="secondary" className="mx-auto w-fit">
                  {bill.duitnowQrDataUrl
                    ? t.pay.hintQr
                    : bill.bankAccountNo
                      ? t.pay.hintBank
                      : t.pay.hintCash(bill.hostName)}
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
                {myBreakdown.isPaid ? t.pay.paidUndo : t.pay.markPaid}
              </Button>
              {!myBreakdown.isPaid && myBreakdown.totalSen <= 0 && (
                <p role="note" className="text-center text-xs text-muted-foreground">
                  {t.pay.markPaidHint}
                </p>
              )}
            </>
          ) : (
            <Button
              className="h-12 w-full rounded-xl text-base font-semibold"
              onClick={() =>
                window.open(
                  `https://wa.me/?text=${encodeURIComponent(
                    t.pay.waShareText(bill.restaurantName, window.location.href),
                  )}`,
                  "_blank",
                  "noopener",
                )
              }
            >
              <Share2 /> {t.pay.shareWhatsApp}
            </Button>
          )}
        </div>
      </SheetContent>
    </Sheet>
  );
}
