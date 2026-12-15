/**
 * The recaps (Sergio, 2026-12-14: year-end stories as story circles, one per year; this year's is
 * year to date and updates every quarter): the numbers each story shows, from `/api/wraps` and the training days. The
 * streak is replayed over the whole history up to the period's end, like everywhere else
 * (lib/progress.ts). Which circles were watched is kept on the phone.
 */
import type { Recaps, YearWrap } from "../api";
import { addDays, DAY_TYPES, streaks } from "./progress";
import { STREAK_TIERS, tierAt, type Tier } from "./tiers";
import { weekStart } from "./weeks";

type Day = Recaps["days"][number];

const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

/** The period's last day so far: its end, or today while it's still running. */
function lastDay(period: Pick<YearWrap, "end">, today: string): string {
  return period.end < today ? period.end : today;
}

export function periodDays(days: Day[], period: Pick<YearWrap, "start" | "end">): Day[] {
  return days.filter((d) => d.date >= period.start && d.date <= period.end);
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

export interface PeriodStreak {
  /** The streak at the period's end (or today, while it runs). */
  weeks: number;
  /** The longest run so far, over the whole log. */
  longest: number;
  tier: Tier | null;
  /** Shields used on weeks of the period. */
  shieldsUsed: number;
}

export function periodStreak(days: Day[], period: Pick<YearWrap, "start" | "end">, today: string): PeriodStreak {
  const end = lastDay(period, today);
  const run = streaks(days.filter((d) => d.date <= end), end);
  const first = weekStart(period.start);
  return {
    weeks: run.current,
    longest: run.longest,
    tier: tierAt(STREAK_TIERS, run.current),
    shieldsUsed: run.shielded.filter((monday) => monday >= first && monday <= end).length,
  };
}

/** The Mondays from the period's first week to its end (or today): the period as a grid. */
export function periodWeeks(period: Pick<YearWrap, "start" | "end">, today: string): string[] {
  const end = lastDay(period, today);
  const weeks: string[] = [];
  for (let monday = weekStart(period.start); monday <= end; monday = addDays(monday, 7)) weeks.push(monday);
  return weeks;
}

/** 1234567 -> "1,234,567". */
export function grouped(n: number): string {
  return Math.round(n).toLocaleString("en-US");
}

/** +1234 -> "+1,234", -5 -> "−5". */
export function signed(n: number): string {
  return n > 0 ? `+${grouped(n)}` : n < 0 ? `−${grouped(-n)}` : "the same";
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

// ------------------------------------------------------------------ watched circles

const SEEN_KEY = "gym.recapsSeen";

/**
 * A recap's watched mark. This year's (year to date) grows every quarter, so its mark holds the
 * day it runs to: it turns red again when a new quarter is added.
 */
export function seenMark(recap: Pick<YearWrap, "id" | "final" | "end">): string {
  return recap.final ? recap.id : `${recap.id}@${recap.end}`;
}

export function loadSeen(storage: Pick<Storage, "getItem"> = localStorage): Set<string> {
  try {
    return new Set(JSON.parse(storage.getItem(SEEN_KEY) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function saveSeen(seen: Set<string>, storage: Pick<Storage, "setItem"> = localStorage): void {
  storage.setItem(SEEN_KEY, JSON.stringify([...seen].slice(-100)));
}

/** The circles in order: the ones not watched yet first (like stories everywhere), each group as the server sent them. */
export function circleOrder<T extends Pick<YearWrap, "id" | "final" | "end">>(recaps: T[], seen: Set<string>): T[] {
  return [...recaps.filter((r) => !seen.has(seenMark(r))), ...recaps.filter((r) => seen.has(seenMark(r)))];
}
