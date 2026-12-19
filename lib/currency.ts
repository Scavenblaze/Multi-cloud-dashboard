export const CURRENCY = "INR";

export function inrRate(currency: string, usdInrRate: number): number | null {
  const code = currency.trim().toUpperCase() || "USD";
  if (code === CURRENCY) return 1;
  const rate = code === "USD" ? usdInrRate : Number(process.env[`${code}_INR_RATE`]);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}
