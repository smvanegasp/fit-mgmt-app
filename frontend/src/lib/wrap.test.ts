import { describe, expect, it } from "vitest";

import { cars, favouriteWeekday, grouped, hours, monthName, typeCounts, yearDays, yearStreak, yearWeeks } from "./wrap";

const day = (date: string, type = "Push") => ({ date, type });

describe("the year in review", () => {
  it("keeps the year's days and counts them by type in the usual order", () => {
    const days = [day("2025-12-30"), day("2026-01-05", "Legs"), day("2026-01-06"), day("2026-01-07", "Upper"), day("2026-01-08", "Custom")];
    const year = yearDays(days, 2026);
    expect(year).toHaveLength(4);
    expect(typeCounts(year)).toEqual([{ type: "Push", days: 1 }, { type: "Legs", days: 1 }, { type: "Custom", days: 1 }, { type: "Upper", days: 1 }]);
  });

  it("finds the weekday trained most", () => {
    // 2026-12-07 and 12-14 are Mondays, 12-09 a Wednesday.
    expect(favouriteWeekday([day("2026-12-07"), day("2026-12-14"), day("2026-12-09")])).toBe("Monday");
    expect(favouriteWeekday([])).toBeNull();
  });

  it("replays the streak up to the year's end", () => {
    // 10 weeks of 4 days from Monday 2026-10-05.
    const days = Array.from({ length: 10 }, (_, w) => [0, 1, 2, 3].map((d) => {
      const dt = new Date(2026, 9, 5 + w * 7 + d, 12);
      return day(`${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}-${String(dt.getDate()).padStart(2, "0")}`);
    })).flat();
    const s = yearStreak(days, 2026, "2026-12-14");
    expect(s.weeks).toBe(10);
    expect(s.tier?.name).toBe("Spark");
    expect(s.shieldsUsed).toBe(0);
  });

  it("lays the year out in weeks, up to today", () => {
    const weeks = yearWeeks(2026, "2026-01-20");
    expect(weeks[0]).toBe("2025-12-29");
    expect(weeks.at(-1)).toBe("2026-01-19");
    expect(yearWeeks(2025, "2026-12-14")).toHaveLength(53);
  });

  it("formats the numbers", () => {
    expect(grouped(1234567.4)).toBe("1,234,567");
    expect(hours(7932)).toBe("132");
    expect(hours(450)).toBe("7.5");
    expect(monthName("2026-03")).toBe("March");
    expect(cars(1_000_000)).toBe(250);
  });
});
