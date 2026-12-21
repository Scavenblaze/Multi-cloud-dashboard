// How dates cross the wire between the Express API and the React client. Plain JSON turns a Date into a string that
// the client can't tell apart from any other string (a budget could be *named* like a date), so the API sends each
// Date as {"$date": "<ISO time>"} (MongoDB's Extended JSON shape) and the client turns exactly that shape back into
// a Date. Kept free of Node imports: both sides use it.

/** JSON.stringify replacer: `this[key]` is the value before Date#toJSON ran, so a Date can be recognised. */
export function encodeDates(this: unknown, key: string, value: unknown): unknown {
  const raw = (this as Record<string, unknown>)[key];
  return raw instanceof Date ? { $date: raw.toISOString() } : value;
}

/** JSON.parse reviver: the inverse of {@link encodeDates}. */
export function decodeDates(_key: string, value: unknown): unknown {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    const keys = Object.keys(value);
    const iso = (value as { $date?: unknown }).$date;
    if (keys.length === 1 && typeof iso === "string") {
      const d = new Date(iso);
      if (!Number.isNaN(d.getTime())) return d;
    }
  }
  return value;
}
