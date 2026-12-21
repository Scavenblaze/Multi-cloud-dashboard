import { describe, expect, it } from "vitest";
import { decodeDates, encodeDates } from "./wire";

const roundTrip = (v: unknown) => JSON.parse(JSON.stringify(v, encodeDates), decodeDates);

describe("encodeDates / decodeDates", () => {
  it("sends Dates as {$date} and turns them back into Dates, however deep", () => {
    const at = new Date("2026-12-21T08:00:00.000Z");
    expect(JSON.parse(JSON.stringify({ at }, encodeDates))).toEqual({ at: { $date: "2026-12-21T08:00:00.000Z" } });
    const back = roundTrip({ at, list: [{ day: at }], n: 1, s: "x", none: null });
    expect(back.at).toBeInstanceOf(Date);
    expect(back.at.getTime()).toBe(at.getTime());
    expect(back.list[0].day).toBeInstanceOf(Date);
    expect(back).toMatchObject({ n: 1, s: "x", none: null });
  });

  it("leaves strings that merely look like dates alone", () => {
    expect(roundTrip({ name: "2026-12-21T08:00:00.000Z" })).toEqual({ name: "2026-12-21T08:00:00.000Z" });
  });

  it("only revives the exact {$date: <valid time>} shape", () => {
    expect(roundTrip({ a: { $date: "nonsense" }, b: { $date: 5 }, c: { $date: "2026-01-01T00:00:00Z", extra: 1 }, d: [{ $date: "x" }] })).toEqual({
      a: { $date: "nonsense" },
      b: { $date: 5 },
      c: { $date: "2026-01-01T00:00:00Z", extra: 1 },
      d: [{ $date: "x" }],
    });
  });
});
