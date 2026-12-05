"use client";

import { useMemo, useSyncExternalStore } from "react";

// localStorage as an external store: getServerSnapshot keeps SSR/hydration
// consistent, then React re-renders with the client snapshot.
const LS_EVENT = "lauksiapa-ls";

function subscribe(cb: () => void) {
  window.addEventListener("storage", cb);
  window.addEventListener(LS_EVENT, cb);
  return () => {
    window.removeEventListener("storage", cb);
    window.removeEventListener(LS_EVENT, cb);
  };
}

export function useLocalStorage(key: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () => localStorage.getItem(key),
    () => null,
  );
}

export function useLocalStorageJson<T>(key: string, fallback: T): T {
  const raw = useLocalStorage(key);
  return useMemo(() => {
    try {
      return raw ? ({ ...(fallback as object), ...JSON.parse(raw) } as T) : fallback;
    } catch {
      return fallback;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- fallback is a stable literal
  }, [raw]);
}

export function writeLocalStorage(key: string, value: string) {
  localStorage.setItem(key, value);
  // "storage" only fires cross-tab, so notify same-tab subscribers manually.
  window.dispatchEvent(new Event(LS_EVENT));
}
