"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Check, ChevronDown, ChevronUp, Copy, Minus, Plus, Pencil, Share2, X } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { cn } from "cn";
import { calculateBill, formatRM } from "@/lib/calc";
import { useAnimatedNumber } from "@/lib/use-animated-number";
import type { OverpaidAlert } from "@/lib/api";
import type { Bill, BillCalculation, BillClaim, BillItem, BillParticipant } from "@/lib/types";
import { EditBillSheet } from "@/components/edit-bill-sheet";
import { PaySheet } from "@/components/pay-sheet";
import { useLocalStorage, writeLocalStorage } from "@/lib/use-local-storage";

interface SplitRoomProps {
  bill: Bill;
  items: BillItem[];
  participants: BillParticipant[];
  claims: BillClaim[];
  calc: BillCalculation;
}

type ApiPayload = SplitRoomProps & {
  resetPaidParticipantIds?: string[];
  overpaidParticipants?: OverpaidAlert[];
};

const ME_KEY = (billId: string) => `lauksiapa_me_${billId}`;

export function SplitRoom(props: SplitRoomProps) {
  const [state, setState] = useState(props);
  const { bill, items, participants, claims, calc } = state;
  const [nameInput, setNameInput] = useState("");
  const [joining, setJoining] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [unclaimedOpen, setUnclaimedOpen] = useState(false);
  const [mutationError, setMutationError] = useState("");
  const [resetNotice, setResetNotice] = useState(false);
  const [overpaidAlerts, setOverpaidAlerts] = useState<Record<string, OverpaidAlert>>({});

  // Dismiss a refund alert once the participant toggles paid off themselves.
  function dismissOverpaid(participantId: string) {
    setOverpaidAlerts((prev) => {
      if (!(participantId in prev)) return prev;
      const next = { ...prev };
      delete next[participantId];
      return next;
    });
  }

  const storedMeId = useLocalStorage(ME_KEY(bill.id));
  const [pickedMeId, setPickedMeId] = useState<string | null>(null);
  // Creator's browser is the trusted Host device; others get a confirmation.
  const isHostDevice = useLocalStorage(`lauksiapa_host_${bill.id}`) === "1";
  // Server-issued HMAC token — proves this browser created the bill. Only
  // holders can edit the receipt or remove members.
  const hostToken = useLocalStorage(`lauksiapa_host_token_${bill.id}`);
  const hasHostToken = Boolean(hostToken);
  const hostParticipant = participants.find(
    (p) => p.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase(),
  );
  // Host device auto-selects the host; no effect (setState-in-render) needed.
  const meId =
    pickedMeId ?? storedMeId ?? (hasHostToken || isHostDevice ? (hostParticipant?.id ?? null) : null);
  const [confirmHostPill, setConfirmHostPill] = useState(false);
  const [refundDone, setRefundDone] = useState("");
  const [pickNamePrompt, setPickNamePrompt] = useState(false);
  const [duplicateNameMatch, setDuplicateNameMatch] = useState<BillParticipant | null>(null);
  const [showJoinInput, setShowJoinInput] = useState(false);
  const [activeTab, setActiveTab] = useState<"lauk" | "status">("lauk");
  const identityCardRef = useRef<HTMLDivElement>(null);
  const nameInputRef = useRef<HTMLInputElement>(null);

  // Fresh visitors get scrolled to the identity card + prompt, not a dead button.
  function requireIdentity(): boolean {
    if (meId) return true;
    setPickNamePrompt(true);
    identityCardRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
    setTimeout(() => nameInputRef.current?.focus({ preventScroll: true }), 350);
    return false;
  }

  // Race guards: poll results are stale while a mutation is in flight.
  const inFlightRef = useRef(0);
  const mutationSeqRef = useRef(0);

  const recompute = useCallback(
    (next: Omit<SplitRoomProps, "calc">): SplitRoomProps => ({
      ...next,
      calc: calculateBill(next.bill, next.items, next.participants, next.claims),
    }),
    [],
  );

  const applyPayload = useCallback(
    (data: ApiPayload) => {
      setState({ bill: data.bill, items: data.items, participants: data.participants, claims: data.claims, calc: data.calc });
      if (meId && (data.resetPaidParticipantIds ?? []).includes(meId)) {
        setResetNotice(true);
      }
      if ((data.overpaidParticipants ?? []).length > 0) {
        setOverpaidAlerts((prev) => {
          const next = { ...prev };
          for (const a of data.overpaidParticipants ?? []) next[a.participantId] = a;
          return next;
        });
      }
      // An alert is stale once the participant is unpaid again or their
      // total moved back up past the alert's snapshot — except zero-total
      // alerts, which stay until the host settles them via Dah Refund.
      setOverpaidAlerts((prev) => {
        const next: Record<string, OverpaidAlert> = {};
        for (const [pid, alert] of Object.entries(prev)) {
          if (alert.newTotalSen === 0) {
            next[pid] = alert;
            continue;
          }
          const p = data.participants.find((x) => x.id === pid);
          const total = data.calc.participants.find((x) => x.participantId === pid)?.totalSen ?? 0;
          if (p && p.isPaid && total >= alert.newTotalSen && total <= alert.prevTotalSen) {
            next[pid] = alert;
          }
        }
        return next;
      });
    },
    [meId],
  );

  const refresh = useCallback(async () => {
    if (document.hidden || inFlightRef.current > 0) return;
    const seqAtStart = mutationSeqRef.current;
    try {
      // Cache-busting query so intermediate caches can't reuse the response.
      const res = await fetch(`/api/bills/${bill.id}?t=${Date.now()}`, { cache: "no-store" });
      // A mutation landed while this GET was in flight — its optimistic state
      // (or its own response) is newer than this snapshot.
      if (res.ok && mutationSeqRef.current === seqAtStart && inFlightRef.current === 0) {
        applyPayload((await res.json()) as ApiPayload);
      }
    } catch {
      /* transient network error -> keep last state, next poll retries */
    }
  }, [bill.id, applyPayload]);

  // 2s polling + instant refresh when the tab becomes visible/focused again.
  useEffect(() => {
    const timer = setInterval(() => void refresh(), 2000);
    const onVisible = () => {
      if (!document.hidden) void refresh();
    };
    const onFocus = () => void refresh();
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  // Same-browser cross-tab sync: mutations broadcast, other tabs re-poll.
  const broadcastRef = useRef<BroadcastChannel | null>(null);
  const broadcastUpdate = useCallback(() => {
    broadcastRef.current?.postMessage({ type: "updated" });
  }, []);

  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const channel = new BroadcastChannel(`lauksiapa_bill_${bill.id}`);
    broadcastRef.current = channel;
    channel.onmessage = () => void refresh();
    return () => {
      channel.close();
      broadcastRef.current = null;
    };
  }, [bill.id, refresh]);

  // Claim / kongsi / pay mutations: optimistic first, reconcile after.
  async function post(
    path: string,
    body: object,
    optimistic: (prev: Omit<SplitRoomProps, "calc">) => Omit<SplitRoomProps, "calc">,
  ) {
    const prev = { bill, items, participants, claims };
    setState(recompute(optimistic({ ...prev })));
    inFlightRef.current += 1;
    mutationSeqRef.current += 1;
    const seq = mutationSeqRef.current;
    setMutationError("");
    try {
      const res = await fetch(`/api/bills/${bill.id}${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      if (res.ok && mutationSeqRef.current === seq) {
        applyPayload((await res.json()) as ApiPayload);
        broadcastUpdate();
      } else if (!res.ok) {
        setState(recompute(prev));
        setMutationError("Tak dapat simpan tuntutan — cuba lagi.");
      }
    } catch {
      if (mutationSeqRef.current === seq) {
        setState(recompute(prev));
        setMutationError("Tak dapat simpan tuntutan — cuba lagi.");
      }
    } finally {
      inFlightRef.current -= 1;
    }
  }

  // Edit-sheet saves: race-guarded like post() so a 3s poll can't resurrect
  // deleted items while the PATCH is in flight. Returns success for the sheet.
  async function patch(body: object): Promise<boolean> {
    setMutationError("");
    inFlightRef.current += 1;
    mutationSeqRef.current += 1;
    const seq = mutationSeqRef.current;
    try {
      const res = await fetch(`/api/bills/${bill.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", "X-Host-Token": hostToken ?? "" },
        body: JSON.stringify(body),
      });
      if (res.ok && mutationSeqRef.current === seq) {
        applyPayload((await res.json()) as ApiPayload);
        broadcastUpdate();
        return true;
      }
      if (!res.ok) setMutationError("Tak dapat simpan edit — cuba lagi.");
      return false;
    } catch {
      setMutationError("Tak dapat simpan edit — cuba lagi.");
      return false;
    } finally {
      inFlightRef.current -= 1;
    }
  }

  // Host removing a typo/zero-balance member — race-guarded like other mutations.
  async function removeParticipant(participantId: string) {
    setMutationError("");
    inFlightRef.current += 1;
    mutationSeqRef.current += 1;
    const seq = mutationSeqRef.current;
    try {
      const res = await fetch(`/api/bills/${bill.id}/participants`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json", "X-Host-Token": hostToken ?? "" },
        body: JSON.stringify({ participantId }),
      });
      if (res.ok && mutationSeqRef.current === seq) {
        applyPayload((await res.json()) as ApiPayload);
        broadcastUpdate();
        if (meId === participantId) {
          setPickedMeId(null);
          localStorage.removeItem(ME_KEY(bill.id));
        }
      } else if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        setMutationError(data?.error ?? "Tak dapat buang ahli.");
      }
    } catch {
      setMutationError("Tak dapat buang ahli — cuba lagi.");
    } finally {
      inFlightRef.current -= 1;
    }
  }

  async function join() {
    const name = nameInput.trim();
    if (!name) return;
    // Typing an existing name gets a confirmation, not a silent no-op.
    const existing = participants.find(
      (p) => p.name.trim().toLowerCase() === name.toLowerCase(),
    );
    if (existing) {
      setDuplicateNameMatch(existing);
      return;
    }
    setJoining(true);
    try {
      const res = await fetch(`/api/bills/${bill.id}/participants`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      if (res.ok) {
        const data = (await res.json()) as ApiPayload & { participant: BillParticipant };
        writeLocalStorage(ME_KEY(bill.id), data.participant.id);
        setPickedMeId(data.participant.id);
        setNameInput("");
        setPickNamePrompt(false);
        applyPayload(data);
        broadcastUpdate();
      }
    } finally {
      setJoining(false);
    }
  }

  const me = participants.find((p) => p.id === meId) ?? null;
  const isHost = !!me && me.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase();
  const myCalc = calc.participants.find((p) => p.participantId === meId) ?? null;
  const progressPct =
    calc.grandTotalSen > 0
      ? Math.min(100, Math.round((calc.claimedGrandTotalSen / calc.grandTotalSen) * 100))
      : 0;
  const allClaimed = calc.grandTotalSen > 0 && progressPct >= 100;
  // Amber dot on the Status tab when someone still owes money.
  const unpaidActiveCount = calc.participants.filter(
    (p) => !p.isPaid && p.totalSen > 0 && p.name.trim().toLowerCase() !== bill.hostName.trim().toLowerCase(),
  ).length;
  // Animated display value: ticks up/down when claims change the total.
  const myAnimatedTotalSen = useAnimatedNumber(myCalc?.totalSen ?? 0);

  const unclaimedList = items
    .map((item) => {
      const status = calc.items.find((s) => s.itemId === item.id);
      if (!status || status.remainingQty <= 0) return null;
      const label =
        item.isShared || item.qty === 1
          ? item.name
          : `${status.remainingQty}x ${item.name}`;
      return `${label} (${formatRM(status.unclaimedSen)})`;
    })
    .filter((x): x is string => x !== null);

  function claimFor(itemId: string, participantId: string): BillClaim | undefined {
    return claims.find((c) => c.itemId === itemId && c.participantId === participantId);
  }

  function itemClaimerPills(item: BillItem) {
    return claims
      .filter((c) => c.itemId === item.id && c.qtyClaimed > 0)
      .map((c) => {
        const name = participants.find((p) => p.id === c.participantId)?.name ?? "?";
        // ×N only on personal multi-qty items — never on 1x or Kongsi dishes.
        return item.qty > 1 && !item.isShared && c.qtyClaimed > 1
          ? `${name} ×${c.qtyClaimed}`
          : name;
      });
  }

  // Read at event time (not render): href isn't known during SSR and refreshes
  // whenever the user re-opens a shared WhatsApp link.
  function copyRoomLink() {
    const url = window.location.href;
    const text = `LaukSiapa: ${bill.restaurantName} — tanda lauk kau sini ${url}`;
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopied(true);
        setTimeout(() => setCopied(false), 2000);
      })
      .catch(() => {
        window.prompt("Salin link bil ni:", url);
      });
  }

  function whatsAppCollect(participant: BillParticipant) {
    const pCalc = calc.participants.find((p) => p.participantId === participant.id);
    const total = pCalc ? formatRM(pCalc.totalSen) : "RM 0.00";
    const url = window.location.href;
    const text = `Eh ${participant.name}, resit ${bill.restaurantName} dah split. Kau punya ${total}. Boleh check & settle sini: ${url}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener");
  }

  // Optimistic helpers: pure snapshot transforms for claims/items/participants.
  function optimisticClaim(
    itemId: string,
    participantId: string | null,
    qtyClaimed: number,
  ) {
    return (prev: Omit<SplitRoomProps, "calc">) => {
      const others = prev.claims.filter(
        (c) => !(c.itemId === itemId && c.participantId === participantId),
      );
      const claims =
        qtyClaimed > 0 && participantId
          ? [...others, { id: `optimistic-${itemId}-${participantId}`, billId: prev.bill.id, itemId, participantId, qtyClaimed }]
          : others;
      return { ...prev, claims };
    };
  }

  function optimisticToggleShared(itemId: string) {
    return (prev: Omit<SplitRoomProps, "calc">) => ({
      ...prev,
      items: prev.items.map((it) => (it.id === itemId ? { ...it, isShared: !it.isShared } : it)),
    });
  }

  function optimisticTogglePaid(participantId: string) {
    return (prev: Omit<SplitRoomProps, "calc">) => ({
      ...prev,
      participants: prev.participants.map((p) =>
        p.id === participantId ? { ...p, isPaid: !p.isPaid } : p,
      ),
    });
  }

  return (
    <main className="mx-auto flex min-h-dvh w-full max-w-md flex-col px-4 pb-28">
      {/* Compact sticky header: title row, progress, identity strip, tabs */}
      <div
        ref={identityCardRef}
        className={cn(
          "sticky top-0 z-30 -mx-4 border-b bg-card/95 px-4 pt-3 pb-2.5 backdrop-blur",
          pickNamePrompt && !me && "ring-2 ring-inset ring-alert/50",
        )}
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Balik ke halaman utama"
              className="-ml-2 size-11 shrink-0"
              render={<Link href="/" />}
            >
              <ArrowLeft className="size-4" />
            </Button>
            <h1 className="min-w-0 flex-1 line-clamp-2 break-words [overflow-wrap:anywhere] text-base leading-tight font-bold">
              {bill.restaurantName}
            </h1>
          </div>
          <div className="flex shrink-0 gap-1.5">
            {isHost && hasHostToken && (
              <Button
                variant="outline"
                size="icon"
                aria-label="Edit resit"
                className="size-11"
                onClick={() => setEditOpen(true)}
              >
                <Pencil className="size-4" />
              </Button>
            )}
            <Button
              variant="outline"
              className={cn(
                "h-11 px-2.5 text-xs font-semibold whitespace-nowrap",
                copied && "border-settled/50 bg-settled/10 text-settled",
              )}
              onClick={copyRoomLink}
            >
              {copied ? <Check className="size-4" /> : <Copy />} {copied ? "Link Disalin!" : "Kongsi"}
            </Button>
          </div>
        </div>
        <div className="mt-2 flex items-baseline justify-between text-xs">
          <span className={cn("text-muted-foreground", allClaimed && "font-semibold text-settled")}>
            {allClaimed ? "Semua dah dituntut 🎉" : "Dituntut"}
          </span>
          <span className="font-mono font-semibold tabular-nums">
            {formatRM(calc.claimedGrandTotalSen)} / {formatRM(calc.grandTotalSen)} ({progressPct}%)
          </span>
        </div>
        <div className={cn("mt-1.5", allClaimed && "animate-settle-glow rounded-full")}>
          <Progress value={progressPct} aria-label="Progress tuntutan bil" />
        </div>

        {/* Horizontal avatar identity strip */}
        {pickNamePrompt && !me && (
          <p
            role="status"
            className="mt-2 rounded-lg bg-alert/10 px-3 py-2 text-xs font-medium text-alert"
          >
            Pilih nama kau atau taip nama baru dulu sebelum tanda lauk.
          </p>
        )}
        {duplicateNameMatch && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-alert/10 px-3 py-2 text-xs text-alert">
            <span>
              Nama &apos;{duplicateNameMatch.name}&apos; dah ada dalam bil ni. Kalau kau{" "}
              {duplicateNameMatch.name}, tekan &apos;Ya, Itu Saya&apos; — atau taip nama lain.
            </span>
            <span className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-9"
                onClick={() => {
                  const match = duplicateNameMatch;
                  setDuplicateNameMatch(null);
                  setNameInput("");
                  setPickNamePrompt(false);
                  const isHostMatch =
                    match.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase();
                  if (isHostMatch && !isHostDevice && !hasHostToken) {
                    // Selecting the Host identity on another device still
                    // needs the host confirmation (and grants no token).
                    setConfirmHostPill(true);
                    return;
                  }
                  setPickedMeId(match.id);
                  writeLocalStorage(ME_KEY(bill.id), match.id);
                }}
              >
                Ya, Itu Saya
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => {
                  setDuplicateNameMatch(null);
                  nameInputRef.current?.focus();
                }}
              >
                Tukar Nama
              </Button>
            </span>
          </div>
        )}
        {confirmHostPill && (
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-alert/10 px-3 py-2 text-xs text-alert">
            <span>
              Ini Host bil ({bill.hostName}). Pasti kau {bill.hostName}?
            </span>
            <span className="flex gap-1.5">
              <Button
                type="button"
                size="sm"
                className="h-9"
                onClick={() => {
                  writeLocalStorage(`lauksiapa_host_${bill.id}`, "1");
                  setConfirmHostPill(false);
                  const hostP = participants.find(
                    (x) => x.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase(),
                  );
                  if (hostP) {
                    setPickedMeId(hostP.id);
                    writeLocalStorage(ME_KEY(bill.id), hostP.id);
                  }
                }}
              >
                Ya, Saya Host
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                onClick={() => setConfirmHostPill(false)}
              >
                Batal
              </Button>
            </span>
          </div>
        )}
        <div className="mt-2.5 flex items-center gap-1.5 overflow-x-auto pb-1">
          {participants.map((p) => {
            const isHostPill = p.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase();
            return (
              <button
                key={p.id}
                type="button"
                aria-pressed={p.id === meId}
                onClick={() => {
                  if (isHostPill && !isHostDevice) {
                    // Guardrail: don't switch until they confirm they're the host.
                    setConfirmHostPill(true);
                    return;
                  }
                  setPickedMeId(p.id);
                  setPickNamePrompt(false);
                  writeLocalStorage(ME_KEY(bill.id), p.id);
                }}
                className={cn(
                  "h-10 shrink-0 rounded-full border pl-1.5 pr-3 text-xs font-semibold flex items-center gap-1.5 transition-colors",
                  p.id === meId
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-foreground hover:bg-muted",
                )}
              >
                <span
                  className={cn(
                    "size-6 rounded-full flex items-center justify-center text-xs font-bold",
                    p.id === meId ? "bg-primary-foreground/20" : "bg-muted",
                  )}
                >
                  {p.name.trim().charAt(0).toUpperCase() || "?"}
                </span>
                <span className="truncate max-w-[7rem]">
                  {p.name}
                  {isHostPill ? " · Host" : ""}
                </span>
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowJoinInput((v) => !v)}
            className="h-10 shrink-0 rounded-full border border-dashed px-3 text-xs font-semibold text-muted-foreground hover:bg-muted"
          >
            + Nama
          </button>
        </div>
        {(showJoinInput || (pickNamePrompt && !me) || (participants.length <= 1 && !me)) && (
          <div className="mt-2 flex gap-2">
            <Input
              ref={nameInputRef}
              aria-label="Nama kau"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value);
                setDuplicateNameMatch(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") void join();
              }}
              placeholder="Nama kau?"
              className="h-11 flex-1"
            />
            <Button className="h-11" disabled={joining} onClick={() => void join()}>
              {joining ? "Masuk…" : "Masuk"}
            </Button>
          </div>
        )}

        {/* 2-tab segmented switch */}
        <div className="mt-2.5 grid grid-cols-2 rounded-xl bg-muted p-1 text-xs font-semibold">
          <button
            type="button"
            aria-pressed={activeTab === "lauk"}
            onClick={() => setActiveTab("lauk")}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg transition-colors",
              activeTab === "lauk"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Senarai Lauk ({items.length})
          </button>
          <button
            type="button"
            aria-pressed={activeTab === "status"}
            onClick={() => setActiveTab("status")}
            className={cn(
              "flex h-9 items-center justify-center gap-1.5 rounded-lg transition-colors",
              activeTab === "status"
                ? "bg-card text-foreground shadow-xs"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            Status Bayar ({participants.length})
            {unpaidActiveCount > 0 && (
              <span className="size-1.5 rounded-full bg-alert" aria-label={`${unpaidActiveCount} belum bayar`} />
            )}
          </button>
        </div>

        {mutationError && (
          <p role="alert" className="mt-2 rounded-lg bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {mutationError}
          </p>
        )}
        {resetNotice && meId && (
          <p role="status" className="mt-2 rounded-lg bg-alert/10 px-3 py-2 text-xs leading-relaxed text-alert">
            Jumlah kau naik! Status bayaran ditukar ke Belum Bayar — sila semak baki baru.
          </p>
        )}
        {refundDone && (
          <p role="status" className="mt-2 rounded-lg bg-settled/10 px-3 py-2 text-xs text-settled">
            {refundDone}
          </p>
        )}
        {Object.entries(overpaidAlerts).map(([pid, a]) => (
          <div
            key={pid}
            role="status"
            className="mt-2 flex items-center justify-between gap-2 rounded-lg bg-alert/10 px-3 py-2 text-xs leading-relaxed text-alert"
          >
            <span>
              Lebih bayar! <span className="font-semibold">{a.name}</span> perlu refund{" "}
              {formatRM(a.refundSen)} (total turun ke {formatRM(a.newTotalSen)}).
            </span>
            <span className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                className="rounded bg-alert/20 px-2 py-1 font-semibold hover:bg-alert/30"
                onClick={() => {
                  setRefundDone(`Refund kepada ${a.name} ditanda selesai ✓`);
                  dismissOverpaid(pid);
                  setTimeout(() => setRefundDone(""), 4000);
                }}
              >
                Dah Refund ✓
              </button>
              <button
                type="button"
                aria-label="Buang notis lebih bayar"
                className="rounded px-1 font-semibold hover:bg-alert/20"
                onClick={() => dismissOverpaid(pid)}
              >
                ✕
              </button>
            </span>
          </div>
        ))}
        {unclaimedList.length > 0 && (
          <div className="mt-2">
            <button
              type="button"
              aria-expanded={unclaimedOpen}
              onClick={() => setUnclaimedOpen((v) => !v)}
              className="flex min-h-11 w-full items-center justify-between rounded-lg bg-alert/10 px-3 py-2 text-xs font-semibold text-alert"
            >
              <span>Belum Ada Tuan: {unclaimedList.length} item</span>
              <span className="flex items-center gap-0.5">
                {unclaimedOpen ? "Tutup" : "Lihat"}{" "}
                {unclaimedOpen ? <ChevronUp className="size-3.5" /> : <ChevronDown className="size-3.5" />}
              </span>
            </button>
            {unclaimedOpen && (
              <p
                role="status"
                className="max-h-36 overflow-y-auto rounded-lg bg-alert/10 px-3 py-2 text-xs leading-relaxed text-alert"
              >
                {unclaimedList.join(", ")}
              </p>
            )}
          </div>
        )}
      </div>

      <div className="flex flex-col gap-3 pt-3 pb-36">

        {activeTab === "lauk" ? (
        <section aria-label="Senarai lauk" className="flex flex-col gap-2.5">
          {items.map((item) => {
            const status = calc.items.find((s) => s.itemId === item.id);
            const myClaim = meId ? claimFor(item.id, meId) : undefined;
            const claimerNames = itemClaimerPills(item);
            const isMine = (myClaim?.qtyClaimed ?? 0) > 0;
            const perPersonSen =
              claimerNames.length > 0 && (item.isShared || item.qty === 1)
                ? Math.floor(item.totalPriceSen / claimerNames.length)
                : null;

            if (item.qty > 1 && !item.isShared) {
              // Multi-qty personal card with compact stepper.
              return (
                <div
                  key={item.id}
                  className={cn(
                    "rounded-xl border p-3.5 transition-colors",
                    isMine ? "border-primary/45 bg-primary/[0.06]" : "border-border bg-card",
                  )}
                >
                  <div className="flex items-center justify-between gap-2.5">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        <span className="font-mono text-muted-foreground">{item.qty}x </span>
                        {item.name}
                      </p>
                      <p className="mt-0.5 text-xs text-muted-foreground font-mono tabular-nums">
                        {formatRM(item.totalPriceSen)} ·{" "}
                        <span className="font-sans">{status?.claimedQty ?? 0}/{item.qty} dituntut</span>
                      </p>
                    </div>
                    <div className="shrink-0">
                      <div className="inline-flex items-center rounded-xl border bg-background">
                        <button
                          type="button"
                          aria-label="Kurang tuntutan"
                          disabled={!meId || (myClaim?.qtyClaimed ?? 0) <= 0}
                          onClick={() =>
                            void post(
                              "/claim",
                              {
                                itemId: item.id,
                                participantId: meId,
                                qtyClaimed: Math.max(0, (myClaim?.qtyClaimed ?? 0) - 1),
                              },
                              optimisticClaim(item.id, meId, Math.max(0, (myClaim?.qtyClaimed ?? 0) - 1)),
                            )
                          }
                          className="flex size-11 items-center justify-center rounded-l-xl hover:bg-muted disabled:opacity-40"
                        >
                          <Minus className="size-4" />
                        </button>
                        <span className="w-11 text-center font-mono text-xs font-bold tabular-nums">
                          {myClaim?.qtyClaimed ?? 0}/{item.qty}
                        </span>
                        <button
                          type="button"
                          aria-label="Tambah tuntutan"
                          disabled={
                            !!meId && (myClaim?.qtyClaimed ?? 0) >= (status?.remainingQty ?? 0) + (myClaim?.qtyClaimed ?? 0)
                          }
                          onClick={() => {
                            if (!requireIdentity()) return;
                            void post(
                              "/claim",
                              {
                                itemId: item.id,
                                participantId: meId,
                                qtyClaimed: (myClaim?.qtyClaimed ?? 0) + 1,
                              },
                              optimisticClaim(item.id, meId, (myClaim?.qtyClaimed ?? 0) + 1),
                            );
                          }}
                          className={cn(
                            "flex size-11 items-center justify-center rounded-r-xl hover:bg-muted disabled:opacity-40",
                            !meId && "opacity-75",
                          )}
                        >
                          <Plus className="size-4" />
                        </button>
                      </div>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                      {claimerNames.map((n) => (
                        <Badge
                          key={n}
                          variant="secondary"
                          className="animate-claim-pop max-w-[11rem] overflow-hidden"
                        >
                          <span className="truncate">{n}</span>
                        </Badge>
                      ))}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (!requireIdentity()) return;
                        void post(
                          "/claim",
                          {
                            itemId: item.id,
                            participantId: meId,
                            qtyClaimed: 1,
                            toggleShared: true,
                          },
                          optimisticToggleShared(item.id),
                        );
                      }}
                      className={cn(
                        "h-9 rounded-lg border border-dashed px-2.5 text-xs font-semibold text-muted-foreground hover:bg-muted",
                        !meId && "opacity-75",
                      )}
                    >
                      Jadikan Kongsi
                    </button>
                  </div>
                </div>
              );
            }

            if (item.qty > 1 && item.isShared) {
              // Multi-qty shared: whole card toggles the claim, nested
              // Batal Kongsi needs a div role=button wrapper (no nested buttons).
              return (
                <div
                  key={item.id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={isMine}
                  onClick={() => {
                    if (!requireIdentity()) return;
                    void post(
                      "/claim",
                      {
                        itemId: item.id,
                        participantId: meId,
                        qtyClaimed: isMine ? 0 : 1,
                      },
                      optimisticClaim(item.id, meId, isMine ? 0 : 1),
                    );
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      (e.currentTarget as HTMLElement).click();
                    }
                  }}
                  className={cn(
                    "rounded-xl border p-3.5 transition-all active:scale-[0.99] cursor-pointer",
                    isMine
                      ? "border-primary/45 bg-primary/[0.06]"
                      : "border-border bg-card hover:border-primary/35",
                    !meId && "opacity-85",
                  )}
                >
                  <div className="flex items-center gap-3">
                    <span
                      className={cn(
                        "size-6 rounded-full shrink-0 flex items-center justify-center",
                        isMine
                          ? "bg-primary text-primary-foreground animate-claim-pop"
                          : "border-2 border-muted-foreground/30 bg-background",
                      )}
                    >
                      {isMine && <Check className="size-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold">
                        {item.name}
                        <Badge variant="outline" className="ml-1.5 border-alert/40 text-alert">
                          Kongsi
                        </Badge>
                      </p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        {claimerNames.length === 0 ? (
                          "Tap baris ni untuk tanda"
                        ) : (
                          <>
                            <span className="font-medium text-alert">Kongsi semua {item.qty} unit</span>
                            {claimerNames.map((n) => (
                              <Badge
                                key={n}
                                variant="secondary"
                                className="animate-claim-pop max-w-[11rem] overflow-hidden"
                              >
                                <span className="truncate">{n}</span>
                              </Badge>
                            ))}
                          </>
                        )}
                      </p>
                    </div>
                    <span className="shrink-0 text-right font-mono text-sm font-bold tabular-nums">
                      {formatRM(item.totalPriceSen)}
                    </span>
                  </div>
                  <div className="mt-2.5 flex justify-end border-t pt-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!requireIdentity()) return;
                        void post(
                          "/claim",
                          {
                            itemId: item.id,
                            participantId: meId,
                            qtyClaimed: 1,
                            toggleShared: true,
                          },
                          optimisticToggleShared(item.id),
                        );
                      }}
                      className={cn(
                        "h-9 rounded-lg border px-2.5 text-xs font-medium text-muted-foreground hover:bg-muted",
                        !meId && "opacity-75",
                      )}
                    >
                      Batal Kongsi
                    </button>
                  </div>
                </div>
              );
            }

            // Single-qty: the whole card is the toggle button.
            return (
              <button
                key={item.id}
                type="button"
                aria-pressed={isMine}
                onClick={() => {
                  if (!requireIdentity()) return;
                  void post(
                    "/claim",
                    {
                      itemId: item.id,
                      participantId: meId,
                      qtyClaimed: isMine ? 0 : 1,
                    },
                    optimisticClaim(item.id, meId, isMine ? 0 : 1),
                  );
                }}
                className={cn(
                  "rounded-xl border p-3.5 transition-all active:scale-[0.99] cursor-pointer text-left",
                  isMine
                    ? "border-primary/45 bg-primary/[0.06]"
                    : "border-border bg-card hover:border-primary/35",
                  !meId && "opacity-85",
                )}
              >
                <div className="flex items-center gap-3">
                  <span
                    className={cn(
                      "size-6 rounded-full shrink-0 flex items-center justify-center",
                      isMine
                        ? "bg-primary text-primary-foreground animate-claim-pop"
                        : "border-2 border-muted-foreground/30 bg-background",
                    )}
                  >
                    {isMine && <Check className="size-3.5" />}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{item.name}</p>
                    <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                      {claimerNames.length === 0 ? (
                        "Tap baris ni untuk tanda"
                      ) : (
                        <>
                          {claimerNames.length >= 2 && perPersonSen !== null && (
                            <span className="font-medium text-alert">
                              Kongsi · {formatRM(perPersonSen)}/org
                            </span>
                          )}
                          {claimerNames.map((n) => (
                            <span
                              key={n}
                              className="animate-claim-pop inline-flex max-w-[7rem] items-center overflow-hidden rounded-full bg-muted px-2 py-0.5"
                            >
                              <span className="truncate">{n}</span>
                            </span>
                          ))}
                        </>
                      )}
                    </p>
                  </div>
                  <span className="shrink-0 text-right font-mono text-sm font-bold tabular-nums">
                    {formatRM(item.totalPriceSen)}
                  </span>
                </div>
              </button>
            );
          })}
        </section>
        ) : (
        <section aria-label="Status bayar" className="flex flex-col gap-2.5">
          <div className="rounded-2xl border bg-card divide-y divide-border overflow-hidden">
            {calc.participants.map((p) => {
              const isHostRow =
                p.name.trim().toLowerCase() === bill.hostName.trim().toLowerCase();
              const statusBadge = isHostRow
                ? p.totalSen === 0
                  ? { label: "Host · Tiada Lauk", cls: "border-border text-muted-foreground" }
                  : { label: "Host · Dah Bayar ✅", cls: "border-settled/40 text-settled" }
                : p.isPaid
                  ? { label: "Dah Bayar ✅", cls: "border-settled/40 text-settled" }
                  : p.totalSen === 0
                    ? { label: "Belum Tuntut", cls: "border-border text-muted-foreground" }
                    : { label: "Belum Bayar", cls: "border-alert/40 text-alert" };
              const hasActions =
                (isHost && !p.isPaid && p.totalSen > 0) ||
                (isHost && hasHostToken && !isHostRow && !p.isPaid && p.totalSen === 0) ||
                overpaidAlerts[p.participantId];
              return (
                <div key={p.participantId} className="p-3.5 flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="size-8 rounded-full bg-muted flex items-center justify-center text-xs font-bold shrink-0">
                        {p.name.trim().charAt(0).toUpperCase() || "?"}
                      </span>
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="truncate text-sm font-semibold">{p.name}</span>
                        <Badge variant="outline" className={cn("w-fit", statusBadge.cls)}>
                          {statusBadge.label}
                        </Badge>
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-sm font-bold tabular-nums">
                      {formatRM(p.totalSen)}
                    </span>
                  </div>
                  {hasActions && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {isHost && !p.isPaid && p.totalSen > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-11"
                          onClick={() => whatsAppCollect(participants.find((x) => x.id === p.participantId)!)}
                        >
                          <Share2 className="size-3.5" /> Kutip via WhatsApp
                        </Button>
                      )}
                      {isHost &&
                        hasHostToken &&
                        !isHostRow &&
                        !p.isPaid &&
                        p.totalSen === 0 && (
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-11 px-2.5"
                            aria-label={`Buang ${p.name}`}
                            onClick={() => void removeParticipant(p.participantId)}
                          >
                            <X className="size-3.5" /> Buang
                          </Button>
                        )}
                      {overpaidAlerts[p.participantId] && (
                        <div className="flex flex-wrap items-center gap-1">
                          <span className="inline-flex h-7 items-center rounded-lg border border-alert/40 bg-alert/10 px-2 text-xs font-semibold text-alert">
                            Lebih bayar {formatRM(overpaidAlerts[p.participantId].refundSen)} · Refund
                          </span>
                          <button
                            type="button"
                            className="inline-flex h-7 items-center rounded-lg border border-alert/40 bg-alert/10 px-2 text-xs font-semibold text-alert transition-colors hover:bg-alert/20"
                            onClick={() => {
                              const name = overpaidAlerts[p.participantId].name;
                              setRefundDone(`Refund kepada ${name} ditanda selesai ✓`);
                              dismissOverpaid(p.participantId);
                              setTimeout(() => setRefundDone(""), 4000);
                            }}
                          >
                            Dah Refund ✓
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
        )}
      </div>

      {/* Desktop-matched sticky bottom bar */}
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-20">
        <div className="pointer-events-auto mx-auto flex w-full max-w-md items-center justify-between gap-3 border-t bg-card/95 px-4 py-3 shadow-lg backdrop-blur sm:rounded-t-2xl sm:border-x">
          {!me ? (
            <>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">Belum pilih nama</span>
                <span className="text-sm font-semibold">Pilih nama kau dulu</span>
              </div>
              <Button
                className="h-12 px-5 text-sm font-semibold"
                onClick={() => requireIdentity()}
              >
                Pilih Nama ↑
              </Button>
            </>
          ) : (
            <>
              <div className="flex flex-col">
                <span className="text-xs text-muted-foreground">
                  {isHost ? "Bahagian Kau (Host)" : "Total Kau"}
                </span>
                <span
                  key={myAnimatedTotalSen}
                  className={cn(
                    "font-mono text-xl font-bold tabular-nums",
                    myAnimatedTotalSen !== (myCalc?.totalSen ?? 0) && "text-primary",
                  )}
                >
                  {formatRM(myAnimatedTotalSen)}
                </span>
              </div>
              {!isHost && (myCalc?.totalSen ?? 0) === 0 && !me.isPaid ? (
                <Button variant="secondary" className="h-12 px-5 text-sm font-semibold" disabled>
                  Tanda Lauk Dulu
                </Button>
              ) : (
                <Button
                  className="h-12 px-6 text-base font-semibold"
                  onClick={() => setPayOpen(true)}
                >
                  {isHost ? "Ringkasan Host →" : "Bayar Sekarang →"}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {me && (
        <PaySheet
          bill={bill}
          items={items}
          myBreakdown={myCalc}
          allBreakdowns={calc.participants}
          hostOutstandingSen={calc.hostOutstandingSen}
          overpaidAlerts={Object.values(overpaidAlerts)}
          isHost={isHost}
          open={payOpen}
          onOpenChange={setPayOpen}
          onPaid={() => {
            dismissOverpaid(me.id);
            void post(
              "/pay",
              { participantId: me.id },
              optimisticTogglePaid(me.id),
            );
          }}
        />
      )}
      {isHost && hasHostToken && (
        <EditBillSheet
          bill={bill}
          items={items}
          claims={claims}
          participants={participants}
          open={editOpen}
          onOpenChange={setEditOpen}
          onSave={patch}
        />
      )}
    </main>
  );
}
