"use client";

import { useEffect, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useLang } from "@/lib/i18n";
import { writeLocalStorage } from "@/lib/use-local-storage";

export function DemoBillButton() {
  const router = useRouter();
  const { t } = useLang();
  const [fetching, setFetching] = useState(false);
  const [isPending, startTransition] = useTransition();

  // bfcache/Router-Cache restores "fetching" state on back-nav; reset it.
  useEffect(() => {
    const reset = () => setFetching(false);
    window.addEventListener("pageshow", reset);
    return () => window.removeEventListener("pageshow", reset);
  }, []);

  async function create() {
    setFetching(true);
    try {
      const res = await fetch("/api/bills/sample", { method: "POST" });
      const data = (await res.json()) as { billId?: string; hostToken?: string };
      if (res.ok && data.billId) {
        writeLocalStorage(`lauksiapa_host_${data.billId}`, "1");
        if (data.hostToken) {
          writeLocalStorage(`lauksiapa_host_token_${data.billId}`, data.hostToken);
        }
        setFetching(false);
        startTransition(() => {
          router.push(`/b/${data.billId}`);
        });
        return;
      }
    } catch {
      /* fall through to re-enable */
    }
    setFetching(false);
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="h-11 w-full rounded-xl bg-card text-xs font-semibold hover:bg-muted/60"
      disabled={fetching || isPending}
      onClick={() => void create()}
    >
      {fetching || isPending ? (
        <>
          <Loader2 className="animate-spin" /> {t.demo.creating}
        </>
      ) : (
        t.demo.label
      )}
    </Button>
  );
}
