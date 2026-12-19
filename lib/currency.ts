export const CURRENCY = "INR";

export function inrRate(currency: string): number | null {
  const code = currency.trim().toUpperCase() || "USD";
  if (code === CURRENCY) return 1;
  const fallback = code === "USD" ? "88" : undefined;
  const rate = Number(process.env[`${code}_INR_RATE`] ?? fallback);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
