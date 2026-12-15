/**
 * The year in review (Sergio, 2026-12-14: stories that recap a year of training, minimal): the
 * numbers each story shows, from `/api/wrap` and the training days. The streak is replayed over the
 * whole history up to the year's end, like everywhere else (lib/progress.ts).
 */
import type { YearWrap } from "../api";
import { addDays, DAY_TYPES, streaks } from "./progress";
import { STREAK_TIERS, tierAt, type Tier } from "./tiers";
import { weekStart } from "./weeks";

type Day = YearWrap["days"][number];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

export function yearDays(days: Day[], year: number): Day[] {
  return days.filter((d) => d.date.startsWith(String(year)));
}

/** Days per day type, in the usual order (Push, Legs, Pull, Cardio, Custom, then mixed days), none left out. */
export function typeCounts(days: Day[]): { type: string; days: number }[] {
  const counts = new Map<string, number>();
  for (const d of days) counts.set(d.type, (counts.get(d.type) ?? 0) + 1);
  const order = [...DAY_TYPES, ...[...counts.keys()].filter((t) => !(DAY_TYPES as readonly string[]).includes(t)).sort()];
  return order.filter((t) => counts.has(t)).map((type) => ({ type, days: counts.get(type)! }));
}

/** The weekday trained most (the earliest in the week wins a tie), or null without days. */
export function favouriteWeekday(days: Day[]): string | null {
  if (days.length === 0) return null;
  const counts = Array(7).fill(0);
  for (const d of days) counts[(new Date(`${d.date}T12:00:00`).getDay() + 6) % 7] += 1;
  return WEEKDAYS[counts.indexOf(Math.max(...counts))];
}

/** "2026-03" -> "March". */
export function monthName(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

export interface YearStreak {
  /** The streak at the year's end (or today, for this year). */
  weeks: number;
  /** The longest run so far, over the whole log. */
  longest: number;
  tier: Tier | null;
  /** Shields used on weeks of this year. */
  shieldsUsed: number;
}

export function yearStreak(days: Day[], year: number, today: string): YearStreak {
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  const run = streaks(days.filter((d) => d.date <= end), end);
  const first = weekStart(`${year}-01-01`);
  return {
    weeks: run.current,
    longest: run.longest,
    tier: tierAt(STREAK_TIERS, run.current),
    shieldsUsed: run.shielded.filter((monday) => monday >= first && monday <= end).length,
  };
}

/** Weeks from the first Monday on or before Jan 1 to the year's end (or today): the year as a grid. */
export function yearWeeks(year: number, today: string): string[] {
  const end = `${year}-12-31` < today ? `${year}-12-31` : today;
  const weeks: string[] = [];
  for (let monday = weekStart(`${year}-01-01`); monday <= end; monday = addDays(monday, 7)) weeks.push(monday);
  return weeks;
}

/** 1234567 -> "1,234,567". */
export function grouped(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** Hours, whole when there are many: 132.4 -> "132", 7.5 -> "7.5". */
export function hours(minutes: number): string {
  const h = minutes / 60;
  return h >= 20 ? String(Math.round(h)) : String(Math.round(h * 10) / 10);
}

/** The pounds moved as something to picture: cars of about 4,000 lbs. */
export const CAR_LB = 4000;
export function cars(lbs: number): number {
  return Math.round(lbs / CAR_LB);
}
