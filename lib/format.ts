const LOCALE = "en-IN";
const base = { style: "currency", currency: "INR" } as const;
const inr0 = new Intl.NumberFormat(LOCALE, { ...base, maximumFractionDigits: 0 });
const inr2 = new Intl.NumberFormat(LOCALE, { ...base, minimumFractionDigits: 2, maximumFractionDigits: 2 });
const inrCompact = new Intl.NumberFormat(LOCALE, { ...base, notation: "compact", maximumFractionDigits: 1 });

/**
 * Format `n` as INR (en-IN grouping). `compact` → short form (₹1.2L) above ₹1000; `paise` (or any
 * amount under ₹100) → two decimals; otherwise a whole-rupee figure.
 */
export function money(n: number, opts: { paise?: boolean; compact?: boolean } = {}) {
  if (opts.compact) return Math.abs(n) < 1000 ? inr0.format(n) : inrCompact.format(n);
  if (opts.paise || Math.abs(n) < 100) return inr2.format(n);
  return inr0.format(n);
}

export function pct(n: number, digits = 0) {
  return `${(n * 100).toFixed(digits)}%`;
}

/** Percentage with an explicit sign, using a true minus (−) so +/− columns align. */
export function signedPct(n: number, digits = 0) {
  return `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(digits)}%`;
}

export function shortDate(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString(LOCALE, { month: "short", day: "numeric", timeZone: "UTC" });
}

export function longDate(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString(LOCALE, { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
