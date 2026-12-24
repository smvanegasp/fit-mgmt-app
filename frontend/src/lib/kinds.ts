import type { ExerciseSession, Peloton, Problem, SetData } from "../api";

/** Every drop-set ladder of an exercise, newest first, with its total reps (the best is marked). */
export function dropLadders(sessions: ExerciseSession[]): { date: string; workoutId: string; sets: SetData[]; total: number; best: boolean }[] {
  const ladders = sessions
    .map((s) => {
      const sets = (s.entry.sets ?? []).filter((x) => x.drop);
      return { date: s.date, workoutId: s.workoutId, sets, total: sets.reduce((n, x) => n + (x.reps ?? 0), 0), best: false };
    })
    .filter((l) => l.sets.length > 0);
  // The best: most total reps; a tie goes to the newest (they come newest first).
  const best = ladders.reduce<(typeof ladders)[number] | null>((b, l) => (!b || l.total > b.total ? l : b), null);
  if (best) best.best = true;
  return ladders;
}

const gradeNumber = (grade: string) => Number(grade.slice(1));
const howMany = (p: Problem) => p.count ?? 1;

/** Sends and attempts per grade, hardest first, and the hardest send (its first date). */
export function climbing(sessions: ExerciseSession[]): {
  grades: { grade: string; sent: number; attempted: number }[];
  hardest: { grade: string; date: string } | null;
} {
  const byGrade = new Map<string, { grade: string; sent: number; attempted: number }>();
  let hardest: { grade: string; date: string } | null = null;
  for (const s of [...sessions].sort((a, b) => a.date.localeCompare(b.date))) {
    for (const p of s.entry.problems ?? []) {
      const row = byGrade.get(p.grade) ?? { grade: p.grade, sent: 0, attempted: 0 };
      row[p.result === "sent" ? "sent" : "attempted"] += howMany(p);
      byGrade.set(p.grade, row);
      if (p.result === "sent" && (!hardest || gradeNumber(p.grade) > gradeNumber(hardest.grade))) hardest = { grade: p.grade, date: s.date };
    }
  }
  const grades = [...byGrade.values()].sort((a, b) => gradeNumber(b.grade) - gradeNumber(a.grade));
  return { grades, hardest };
}

/** A Peloton class's numbers as label/value pairs, in the order the Peloton app shows them. */
export function pelotonStats(p: Peloton): { label: string; value: string }[] {
  const rows: [string, number | undefined, string][] = [
    ["Output", p.outputKj, "kJ"], ["Distance", p.distanceMi, "mi"], ["Calories", p.calories, "kcal"],
    ["Avg output", p.avgWatts, "W"], ["Cadence", p.avgCadence, "rpm"], ["Resistance", p.avgResistance, "%"],
    ["Speed", p.avgSpeedMph, "mph"],
  ];
  return rows.filter(([, v]) => v !== undefined).map(([label, v, unit]) => ({ label, value: `${v} ${unit}` }));
}

/** "60 min Reggaeton Ride · Camila Ramón · 526 kJ" for a workout page. */
export function pelotonText(p: Peloton): string {
  return [p.title, p.instructor, p.outputKj !== undefined && `${p.outputKj} kJ`].filter(Boolean).join(" · ");
}

/**
 * A ride's usual pace, in miles a minute (Sergio, 2026-12-24: some bikes don't measure distance):
 * the median over its last 10 sessions with both distance and time, estimated ones left out.
 * Sessions come newest first; undefined when there are none.
 */
export function milesPerMinute(sessions: Pick<ExerciseSession, "workoutId" | "entry">[], exclude?: string): number | undefined {
  const paces = sessions
    .filter((s) => s.workoutId !== exclude && !s.entry.distanceEstimated && s.entry.distanceMi && s.entry.minutes)
    .slice(0, 10)
    .map((s) => s.entry.distanceMi! / s.entry.minutes!)
    .sort((a, b) => a - b);
  if (paces.length === 0) return undefined;
  const mid = Math.floor(paces.length / 2);
  return paces.length % 2 ? paces[mid] : (paces[mid - 1] + paces[mid]) / 2;
}

/** The distance estimated for a ride of these minutes, to a tenth of a mile. */
export function estimateMiles(minutes: number, pace: number): number {
  return Math.round(minutes * pace * 10) / 10;
}
