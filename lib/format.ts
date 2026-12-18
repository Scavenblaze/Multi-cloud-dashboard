const usd0 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
const usd2 = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });
const usdCompact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 });

export function usd(n: number, opts: { cents?: boolean; compact?: boolean } = {}) {
  if (opts.compact) return Math.abs(n) < 1000 ? usd0.format(n) : usdCompact.format(n);
  if (opts.cents || Math.abs(n) < 100) return usd2.format(n);
  return usd0.format(n);
}

export function pct(n: number, digits = 0) {
  return `${(n * 100).toFixed(digits)}%`;
}

export function signedPct(n: number, digits = 0) {
  return `${n >= 0 ? "+" : "−"}${Math.abs(n * 100).toFixed(digits)}%`;
}

export function shortDate(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function longDate(d: Date | string) {
  const date = typeof d === "string" ? new Date(d) : d;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}
