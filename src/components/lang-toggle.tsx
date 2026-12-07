"use client";

import { cn } from "cn";
import { useLang, type Lang } from "@/lib/i18n";

interface LangToggleProps {
  compact?: boolean;
}

export function LangToggle({ compact = false }: LangToggleProps) {
  const { lang, setLang, toggleLang } = useLang();

  if (compact) {
    return (
      <button
        type="button"
        onClick={toggleLang}
        aria-label={lang === "en" ? "Switch to Bahasa Melayu" : "Tukar ke English"}
        title={lang === "en" ? "Switch to Bahasa Melayu" : "Tukar ke English"}
        className="inline-flex h-11 shrink-0 items-center justify-center rounded-lg border border-border bg-background px-2.5 text-xs font-bold tracking-wide text-foreground hover:bg-muted"
      >
        {lang === "en" ? "EN" : "BM"}
      </button>
    );
  }

  return (
    <div
      role="group"
      aria-label="Language"
      className="inline-flex items-center rounded-full border border-border bg-muted/60 p-0.5 text-[11px] font-bold"
    >
      {(["en", "bm"] as const satisfies readonly Lang[]).map((code) => (
        <button
          key={code}
          type="button"
          aria-pressed={lang === code}
          onClick={() => setLang(code)}
          className={cn(
            "rounded-full px-2.5 py-1 uppercase transition-colors",
            lang === code
              ? "bg-primary text-primary-foreground shadow-xs"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {code}
        </button>
      ))}
    </div>
  );
}
