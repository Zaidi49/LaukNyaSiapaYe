"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";
import { cn } from "cn";
import { useLang } from "@/lib/i18n";
import { BANK_GROUP_ORDER, filterBanks, type MsiBank } from "@/lib/malaysian-banks";

interface BankSelectProps {
  value: string;
  onChange: (bank: string) => void;
  /** Accessible label; also shown as the floating section label above. */
  label: string;
  placeholder?: string;
  /** Rendered below the trigger (e.g. sibling account-number input alignment). */
  className?: string;
}

// Searchable, keyboard-navigable dropdown of Malaysian banks with grouped
// optheaders. Native <select> can't do grouping + filtering well on mobile,
// so this is a button + listbox pattern (ARIA 1.2 combobox-lite).
export function BankSelect({
  value,
  onChange,
  label,
  placeholder,
  className,
}: BankSelectProps) {
  const { t } = useLang();
  const effectivePlaceholder = placeholder ?? t.bank.placeholder;
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIdx, setActiveIdx] = useState(0);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const listId = useId();

  const results = useMemo(() => filterBanks(query), [query]);

  // Flat index over grouped results for arrow-key navigation.
  const flat = useMemo(() => {
    const out: { bank: MsiBank; groupIdx: number; itemIdx: number }[] = [];
    for (const group of BANK_GROUP_ORDER) {
      const items = results.filter((b) => b.group === group);
      items.forEach((bank, itemIdx) => out.push({ bank, groupIdx: BANK_GROUP_ORDER.indexOf(group), itemIdx }));
    }
    // Banks whose group is unknown (shouldn't happen) still reachable:
    for (const b of results) {
      if (!out.some((o) => o.bank === b)) out.push({ bank: b, groupIdx: 99, itemIdx: 0 });
    }
    return out;
  }, [results]);

  // Close on outside click / Escape; focus search when opened. Also resets
  // filter + highlight on open — done in the trigger's click handler via
  // toggleOpen so no setState runs inside an effect body.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    searchRef.current?.focus();
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  function toggleOpen() {
    setOpen((v) => {
      const next = !v;
      if (next) {
        setQuery("");
        setActiveIdx(0);
      }
      return next;
    });
  }

  function commit(bank: MsiBank) {
    onChange(bank.name);
    setOpen(false);
  }

  function onTriggerKey(e: React.KeyboardEvent) {
    if (e.key === "Enter" || e.key === " " || e.key === "ArrowDown") {
      e.preventDefault();
      if (!open) toggleOpen();
    }
  }

  function onSearchKey(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIdx((i) => Math.min(i + 1, flat.length - 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIdx((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter") {
      e.preventDefault();
      const pick = flat[activeIdx];
      if (pick) commit(pick.bank);
    }
  }

  const selected = value.trim() !== "";

  return (
    <div ref={rootRef} className={cn("relative flex flex-col gap-1.5", className)}>
      <label htmlFor={`${listId}-trigger`} className="text-sm font-medium">
        {label}
      </label>
      <button
        id={`${listId}-trigger`}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-haspopup="listbox"
        onClick={toggleOpen}
        onKeyDown={onTriggerKey}
        className={cn(
          "flex h-11 w-full items-center justify-between gap-2 rounded-xl border px-3 text-sm transition-colors",
          open ? "border-ring ring-3 ring-ring/50" : "border-input hover:bg-muted/50",
          !selected && "text-muted-foreground",
        )}
      >
        <span className="min-w-0 truncate text-left">{selected ? value : effectivePlaceholder}</span>
        <ChevronDown
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")}
        />
      </button>

      {open && (
        <div
          role="listbox"
          id={listId}
          aria-label={label}
          className="absolute top-full left-0 z-50 mt-1 flex max-h-72 w-full flex-col overflow-hidden rounded-xl border bg-popover shadow-lg"
        >
          <div className="flex items-center gap-2 border-b px-3 py-2">
            <Search className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              ref={searchRef}
              type="text"
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActiveIdx(0);
              }}
              onKeyDown={onSearchKey}
              placeholder={t.bank.searchPlaceholder}
              aria-label={t.bank.searchAria}
              className="h-7 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="overflow-y-auto">
            {flat.length === 0 && (
              <p className="px-3 py-4 text-center text-sm text-muted-foreground">
                {t.bank.empty}
              </p>
            )}
            {BANK_GROUP_ORDER.map((group) => {
              const items = results.filter((b) => b.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group}>
                  <p className="sticky top-0 bg-muted/80 px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur">
                    {group === "Local" ? t.bank.local : group === "International" ? t.bank.international : t.bank.digital}
                  </p>
                  {items.map((bank) => {
                    const idx = flat.findIndex((f) => f.bank === bank);
                    const isActive = idx === activeIdx;
                    const isSelected = bank.name === value;
                    return (
                      <button
                        key={bank.name}
                        type="button"
                        role="option"
                        aria-selected={isSelected}
                        onMouseEnter={() => setActiveIdx(idx)}
                        onClick={() => commit(bank)}
                        className={cn(
                          "flex min-h-11 w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-sm transition-colors",
                          isActive && "bg-muted",
                          isSelected && "font-semibold text-primary",
                        )}
                      >
                        <span className="min-w-0 truncate">{bank.name}</span>
                        {isSelected && <Check className="size-4 shrink-0 text-primary" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
