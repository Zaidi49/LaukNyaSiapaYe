// Strict price input validation — RM text -> integer sen with exact string
// parsing (no float drift), no silent rounding/dropping/zeroing.

export type PriceError = "invalid_format" | "not_positive" | "over_cap" | null;

export const MAX_ITEM_SEN = 999_999; // RM 9,999.99

export function validatePriceInput(rm: string): { sen: number; error: PriceError } {
  const trimmed = rm.trim();
  if (!trimmed) return { sen: 0, error: null };
  if (!/^\d+(?:\.\d{1,2})?$/.test(trimmed)) {
    if (trimmed.startsWith("-")) return { sen: 0, error: "not_positive" };
    // Catches "12,50", "1e5", "0.005", "12.345", "abc".
    return { sen: 0, error: "invalid_format" };
  }
  // Exact integer sen via string splitting.
  const [whole, frac = ""] = trimmed.split(".");
  const sen = Number(whole) * 100 + Number(frac.padEnd(2, "0"));
  if (sen <= 0) return { sen: 0, error: "not_positive" };
  if (!Number.isSafeInteger(sen) || sen > MAX_ITEM_SEN) return { sen: 0, error: "over_cap" };
  return { sen, error: null };
}

export function priceErrorMessage(error: PriceError, lang: "en" | "bm" = "en"): string | null {
  if (error === "invalid_format") {
    return lang === "bm"
      ? "Format harga tak sah — guna titik & maksimum 2 tempat perpuluhan (cth. 12.50)."
      : "Invalid price format — use a dot & max 2 decimal places (e.g. 12.50).";
  }
  if (error === "not_positive") {
    return lang === "bm"
      ? "Harga mesti lebih daripada RM 0.00."
      : "Price must be more than RM 0.00.";
  }
  if (error === "over_cap") {
    return lang === "bm"
      ? "Maksimum RM 9,999.99 sebaris — semak kalau tersalah taip."
      : "Maximum RM 9,999.99 per line — check for typos.";
  }
  return null;
}

// Back-compat helpers implemented via the validator.
export function parsePositiveSen(rm: string): number {
  const { sen, error } = validatePriceInput(rm);
  return error ? 0 : sen;
}

export function isPriceOverCap(rm: string): boolean {
  return validatePriceInput(rm).error === "over_cap";
}
