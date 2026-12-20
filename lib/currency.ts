export const CURRENCY = "INR";

/**
 * Rupees per unit of `currency`: 1 for INR, `usdInrRate` for USD, else `<CODE>_INR_RATE` from the
 * environment. Returns `null` when no positive rate is known, so callers can reject the import rather
 * than silently mis-converting (see lib/ingest.ts).
 */
export function inrRate(currency: string, usdInrRate: number): number | null {
  const code = currency.trim().toUpperCase() || "USD";
  if (code === CURRENCY) return 1;
  const rate = code === "USD" ? usdInrRate : Number(process.env[`${code}_INR_RATE`]);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
