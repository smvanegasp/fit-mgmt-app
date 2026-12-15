import { describe, expect, it } from "vitest";

import {
  cars, circleOrder, favouriteWeekday, grouped, hours, loadSeen, monthName, periodDays, periodStreak, periodWeeks,
  saveSeen, seenMark, signed, typeCounts,
} from "./wrap";

const day = (date: string, type = "Push") => ({ date, type });
const year2026 = { start: "2026-01-01", end: "2026-12-31" };

describe("the recaps", () => {
  it("keeps the period's days and counts them by type in the usual order", () => {
    const days = [day("2025-12-30"), day("2026-01-05", "Legs"), day("2026-01-06"), day("2026-01-07", "Upper"), day("2026-04-08", "Custom")];
    expect(periodDays(days, year2026)).toHaveLength(4);
    expect(periodDays(days, { start: "2026-01-01", end: "2026-03-31" })).toHaveLength(3);
    expect(typeCounts(periodDays(days, year2026))).toEqual([
      { type: "Push", days: 1 }, { type: "Legs", days: 1 }, { type: "Custom", days: 1 }, { type: "Upper", days: 1 },
    ]);
  });

  it("finds the weekday trained most", () => {
    // 2026-12-07 and 12-14 are Mondays, 12-09 a Wednesday.
    expect(favouriteWeekday([day("2026-12-07"), day("2026-12-14"), day("2026-12-09")])).toBe("Monday");
    expect(favouriteWeekday([])).toBeNull();
  });

  it("replays the streak up to the period's end", () => {
    // 10 weeks of 4 days from Monday 2026-10-05.
    const days = Array.from({ length: 10 }, (_, w) => [0, 1, 2, 3].map((d) => {
      const dt = new Date(2026, 9, 5 + w * 7 + d, 12);
      return day(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
    })).flat();
    const s = periodStreak(days, year2026, "2026-12-14");
    expect(s.weeks).toBe(10);
    expect(s.tier?.name).toBe("Spark");
    expect(s.shieldsUsed).toBe(0);
    expect(periodStreak(days, { start: "2026-10-01", end: "2026-10-31" }, "2026-12-14").weeks).toBe(4);
  });

  it("lays the period out in weeks, up to today", () => {
    const weeks = periodWeeks(year2026, "2026-01-20");
    expect(weeks[0]).toBe("2025-12-29");
    expect(weeks.at(-1)).toBe("2026-01-19");
    expect(periodWeeks({ start: "2025-01-01", end: "2025-12-31" }, "2026-12-14")).toHaveLength(53);
    expect(periodWeeks({ start: "2026-04-01", end: "2026-06-30" }, "2026-12-14")).toHaveLength(14);
  });

  it("formats the numbers", () => {
    expect(grouped(1234567.4)).toBe("1,234,567");
    expect(signed(1200)).toBe("+1,200");
    expect(signed(-5)).toBe("−5");
    expect(hours(7932)).toBe("132");
    expect(hours(450)).toBe("7.5");
    expect(monthName("2026-03")).toBe("March");
    expect(cars(1_000_000)).toBe(250);
  });

  it("puts the circles not watched first, and this year's turns red again with each new quarter", () => {
    const ytd = { id: "2026", final: false, end: "2026-09-30" };
    const y2025 = { id: "2025", final: true, end: "2025-12-31" };
    const y2024 = { id: "2024", final: true, end: "2024-12-31" };
    const seen = new Set([seenMark(ytd), seenMark(y2025)]);
    expect(circleOrder([ytd, y2025, y2024], seen).map((r) => r.id)).toEqual(["2024", "2026", "2025"]);
    expect(seen.has(seenMark({ ...ytd, end: "2026-12-31", final: true }))).toBe(false);
  });

  it("remembers what was watched", () => {
    const store = new Map<string, string>();
    const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
    saveSeen(new Set(["2025"]), storage);
    expect([...loadSeen(storage)]).toEqual(["2025"]);
    store.set("gym.recapsSeen", "not json");
    expect(loadSeen(storage).size).toBe(0);
  });
});
