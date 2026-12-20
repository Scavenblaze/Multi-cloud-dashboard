// All helpers operate in UTC: billing is bucketed by calendar day with no timezone, so using local
// time would shift a cost onto the wrong day for anyone not on UTC.

/** Milliseconds in one day. */
export const DAY = 86_400_000;
/** `YYYY-MM-DD` for a date's UTC day. */
export const ymd = (d: Date) => d.toISOString().slice(0, 10);
/** `d` shifted by `n` whole UTC days (n may be negative). */
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY);
/** First instant of `d`'s UTC month. */
export const startOfMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1));
/** Number of days in `d`'s UTC month (handles leap years). */
export const daysInMonth = (d: Date) => new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
/** `YYYY-MM` for a date's UTC month. */
export const monthKey = (d: Date) => d.toISOString().slice(0, 7);
