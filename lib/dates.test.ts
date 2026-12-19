import { describe, expect, it } from "vitest";
import { addDays, daysInMonth, monthKey, startOfMonth, ymd } from "./dates";

const utc = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d));

describe("dates", () => {
  it("ymd formats the UTC calendar day", () => {
    expect(ymd(utc(2025, 0, 5))).toBe("2025-01-05");
    expect(ymd(utc(2025, 11, 31))).toBe("2025-12-31");
  });

  it("addDays moves by whole UTC days across month and year boundaries", () => {
    expect(ymd(addDays(utc(2025, 0, 31), 1))).toBe("2025-02-01");
    expect(ymd(addDays(utc(2025, 0, 1), -1))).toBe("2024-12-31");
    expect(ymd(addDays(utc(2025, 5, 15), 7))).toBe("2025-06-22");
  });

  it("startOfMonth returns the first UTC day of the month", () => {
    expect(ymd(startOfMonth(utc(2025, 5, 15)))).toBe("2025-06-01");
    expect(ymd(startOfMonth(utc(2025, 0, 1)))).toBe("2025-01-01");
  });

  it("daysInMonth handles leap years and 30/31-day months", () => {
    expect(daysInMonth(utc(2024, 1, 10))).toBe(29); // Feb 2024 (leap)
    expect(daysInMonth(utc(2025, 1, 10))).toBe(28); // Feb 2025
    expect(daysInMonth(utc(2025, 3, 10))).toBe(30); // April
    expect(daysInMonth(utc(2025, 0, 10))).toBe(31); // January
  });

  it("monthKey formats year-month", () => {
    expect(monthKey(utc(2025, 5, 15))).toBe("2025-06");
  });
});
