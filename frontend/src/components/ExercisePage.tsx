import { ArrowsMerge, CaretRight, PencilSimple } from "@phosphor-icons/react";
import { useState } from "react";

import type { Exercise, Group, Load } from "../api";
import { useExerciseHistory, useExerciseProgress, useExerciseSummary, useExercises, useMergeExercise, useUpdateExercise } from "../hooks";
import { mainSessions, topSeries } from "../lib/series";
import { dayType, summarizeSets, weightText } from "../lib/sets";
import { friendlyDate, localIso } from "../lib/time";
import { BottomSheet } from "./BottomSheet";
import { CueManager } from "./Cues";
import { Ladder, TargetGame } from "./EntryCard";
import { ExercisePicker, GROUP_NAMES, LOAD_NAMES } from "./ExercisePicker";
import { InfoTip } from "./InfoTip";
import { PhotoStrip } from "./Photos";
import { Climbing, DropSets, ProgressionLadder, groupColor } from "./Progression";
import { Screen } from "./Screen";
import { LineChart } from "./LineChart";
import { useScreens } from "./Screens";

/** The home for one exercise: its progression (targets, the current one on top), technique cues,
 * photos and sessions. Other places show a summary and link here. */
export function ExercisePage({ exerciseId, onClose }: { exerciseId: string; onClose: () => void }) {
  const exercises = useExercises();
  const summary = useExerciseSummary(exerciseId);
  const history = useExerciseHistory(exerciseId);
  const lift = useExerciseProgress(exerciseId);
  const screens = useScreens();
  const [managing, setManaging] = useState(false);
  const [allSessions, setAllSessions] = useState(false);
  const exercise = (exercises.data ?? []).find((e) => e.id === exerciseId) ?? summary.data?.exercise;
  const sessions = history.data?.sessions ?? [];
  const best = history.data?.best;
  const today = localIso().slice(0, 10);
  const series = exercise ? topSeries(sessions, exercise) : null;
  // Sessions done second (lighter) are left out of a main lift's line.
  const onlyFirst = mainSessions(sessions).length < sessions.length;

  return (
    <Screen
      title={exercise?.name ?? "Exercise"}
      subtitle={exercise ? GROUP_NAMES[exercise.group] : undefined}
      onBack={onClose}
      actions={
        exercise && (
          <button type="button" onClick={() => setManaging(true)} className="rounded-full p-2 text-stone-600" aria-label="Rename or merge">
            <PencilSimple size={20} weight="fill" aria-hidden />
          </button>
        )
      }
    >
      {exercise && (
        <div className="space-y-3">
          {sessions.length > 0 && (
            <p className="px-1 text-sm text-stone-600">
              {sessions.length} {sessions.length === 1 ? "session" : "sessions"} since {monthYear(sessions.at(-1)!.date)}
              {best && (
                <>
                  {" · best set "}
                  <span className="font-semibold text-stone-900">
                    {best.set.seconds ? `${best.set.seconds}s` : best.set.reps}
                    {weightText(best.set, exercise.load) ? ` × ${weightText(best.set, exercise.load)}` : ""}
                  </span>
                  {` (${friendlyDate(best.date)})`}
                </>
              )}
            </p>
          )}

          {lift.data && lift.data.steps.length > 0 ? (
            <ProgressionLadder lift={lift.data} color={groupColor(exercise.group)} load={exercise.load} today={today}
              onOpenWorkout={screens.openWorkout} />
          ) : (
            summary.data?.streak && <TargetGame streak={summary.data.streak} load={exercise.load} today={[]} />
          )}
          {exercise.measure === "reps" && (
            <ProgressionStyle exercise={exercise} style={lift.data?.style ?? summary.data?.streak?.style ?? "heavy"} />
          )}
          {series && series.points.length >= 2 && (
            <section className="rounded-2xl border border-stone-200 bg-white p-4">
              <h2 className="font-semibold">{series.title}</h2>
              <p className="mb-2 text-xs text-stone-500">{onlyFirst ? "Every session as the day's first lift" : "Every session"} since {monthYear(series.points[0].date)} · tap a point to open it</p>
              <LineChart points={series.points} format={series.format} color={groupColor(exercise.group)} label={series.title}
                onOpen={screens.openWorkout} />
            </section>
          )}
          <DropSets sessions={sessions} color={groupColor(exercise.group)} today={today} onOpenWorkout={screens.openWorkout} />
          {exercise.measure === "climb" && <Climbing sessions={sessions} color={groupColor(exercise.group)} today={today} />}

          <section className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="mb-1 font-semibold">Keep in mind</h2>
            <CueManager exerciseId={exercise.id} cues={summary.data?.cues ?? []} />
          </section>

          {/* Setup photos, and apart from them the screenshots of workouts (Peloton summaries). */}
          {[
            { title: "Photos", photos: (history.data?.photos ?? []).filter((p) => p.kind !== "screenshot") },
            { title: "Screenshots", photos: (history.data?.photos ?? []).filter((p) => p.kind === "screenshot") },
          ].filter((g) => g.photos.length > 0).map((g) => (
            <section key={g.title} className="rounded-2xl border border-stone-200 bg-white p-4">
              <h2 className="font-semibold">{g.title}</h2>
              <PhotoStrip grid photos={g.photos.map((p) => ({ ...p, caption: p.caption ?? friendlyDate(p.date) }))} />
            </section>
          ))}

          <section className="rounded-2xl border border-stone-200 bg-white p-4">
            <h2 className="font-semibold">Sessions</h2>
            {history.isLoading && <p className="py-3 text-sm text-stone-500">Loading...</p>}
            {!history.isLoading && sessions.length === 0 && <p className="py-3 text-sm text-stone-500">Not done yet.</p>}
            <ul className="mt-1 divide-y divide-stone-100">
              {(allSessions ? sessions : sessions.slice(0, 5)).map((s) => {
                const work = (s.entry.sets ?? []).filter((x) => !x.drop);
                const drop = (s.entry.sets ?? []).filter((x) => x.drop);
                return (
                  <li key={s.workoutId}>
                    <button type="button" onClick={() => screens.openWorkout(s.workoutId)} className="flex w-full items-center gap-3 py-2.5 text-left">
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-medium">
                          {friendlyDate(s.date)} <span className="font-normal text-stone-500">· {dayType(s.label)}{s.entry.uncounted ? " · not counted" : ""}</span>
                        </div>
                        <div className="text-sm text-stone-600">
                          {work.length > 0 && summarizeSets(work, exercise.load)}
                          {(s.entry.problems ?? []).length > 0 && s.entry.problems!.map((p) => p.grade).join(", ")}
                          {s.entry.distanceMi ? `${s.entry.distanceEstimated ? "~" : ""}${s.entry.distanceMi} mi` : ""}
                        </div>
                        {drop.length > 0 && <div className="mt-1"><Ladder sets={drop} /></div>}
                      </div>
                      <CaretRight size={16} className="shrink-0 text-stone-400" aria-hidden />
                    </button>
                  </li>
                );
              })}
            </ul>
            {sessions.length > 5 && (
              <button type="button" onClick={() => setAllSessions(!allSessions)} className="mt-1 w-full py-2 text-sm font-medium text-blue-700">
                {allSessions ? "Show fewer" : `Show all ${sessions.length}`}
              </button>
            )}
          </section>
        </div>
      )}
      {managing && exercise && <ManageSheet exercise={exercise} onClose={() => setManaging(false)} onMerged={onClose} />}
    </Screen>
  );
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "Sep 2025" */
function monthYear(day: string): string {
  return `${MONTHS[Number(day.slice(5, 7)) - 1]} ${day.slice(0, 4)}`;
}


const GROUPS: Group[] = ["push", "pull", "legs", "core", "cardio", "custom"];

export const STYLES = [
  { id: "heavy", label: "Heavy", ladder: "3x2 → 5x5" },
  { id: "reps", label: "Reps", ladder: "3x6 → 3x10" },
] as const;

/**
 * How the exercise moves up (Sergio, 2026-11-23): heavy (3x2, 4x2, 5x2, 3x3 ... 5x5, then weight) or
 * reps (3x6 ... 3x10, then weight). Inferred from the sessions until Sergio picks one; "Automatic"
 * goes back to the inferred one. The target and its messages follow it.
 */
function ProgressionStyle({ exercise, style }: { exercise: Exercise; style: "heavy" | "reps" }) {
  const update = useUpdateExercise();
  const set = (progression: "heavy" | "reps" | "auto") => update.mutate({ id: exercise.id, patch: { progression } });
  return (
    <section className="rounded-2xl border border-stone-200 bg-white p-4">
      <h2 className="flex items-center gap-1 font-semibold">
        Aiming for
        <InfoTip title="Aiming for">How the target moves up. Heavy: more sets, then more reps, up to 5x5. Reps: one more rep up to 3x10. Then more weight.</InfoTip>
        <span className="ml-auto text-xs font-normal text-stone-500">{exercise.progression ? "set by you" : "automatic"}</span>
      </h2>
      <div role="radiogroup" aria-label="Progression" className="mt-3 grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1">
        {STYLES.map((s) => (
          <button key={s.id} type="button" role="radio" aria-checked={style === s.id} disabled={update.isPending}
            onClick={() => style !== s.id && set(s.id)}
            className={`rounded-lg px-2 py-2 text-center ${style === s.id ? "bg-blue-50 text-blue-900 ring-1 ring-blue-600" : "text-stone-600"}`}>
            <span className="block font-semibold">{s.label}</span>
            <span className={`block text-xs ${style === s.id ? "text-blue-700" : "text-stone-500"}`}>{s.ladder}</span>
          </button>
        ))}
      </div>
      {exercise.progression && (
        <button type="button" onClick={() => set("auto")} disabled={update.isPending}
          className="mt-2 text-xs font-medium text-stone-500 underline">
          Back to automatic
        </button>
      )}
      {update.error && <p className="mt-2 text-sm text-red-600">{update.error.message}</p>}
    </section>
  );
}

/** Rename, change category, weight or reps/seconds, or merge a duplicate into another exercise
 * (Sergio, 2026-12-18: anything set when creating one can be fixed here). */
function ManageSheet({ exercise, onClose, onMerged }: { exercise: Exercise; onClose: () => void; onMerged: () => void }) {
  const update = useUpdateExercise();
  const merge = useMergeExercise();
  const [name, setName] = useState(exercise.name);
  const [picking, setPicking] = useState(false);
  const [into, setInto] = useState<Exercise | null>(null);

  if (picking) {
    return (
      <ExercisePicker
        title={`Merge ${exercise.name} into...`}
        allowCreate={false}
        inWorkout={[exercise.id]}
        onClose={() => setPicking(false)}
        onPick={(e) => {
          setPicking(false);
          if (e.id !== exercise.id) setInto(e);
        }}
      />
    );
  }

  return (
    <BottomSheet title="Edit exercise" onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (name.trim() && name.trim() !== exercise.name) await update.mutateAsync({ id: exercise.id, patch: { name: name.trim() } });
          onClose();
        }}
        className="space-y-4"
      >
        <label className="block">
          <span className="text-sm font-medium text-stone-600">Name</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80}
            className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2" />
        </label>
        <label className="block">
          <span className="text-sm font-medium text-stone-600">Category</span>
          <select
            value={exercise.group === "skill" ? "core" : exercise.group === "climbing" ? "pull" : exercise.group === "posterior" ? "legs" : exercise.group}
            onChange={(e) => update.mutate({ id: exercise.id, patch: { group: e.target.value as Group } })}
            className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2"
          >
            {GROUPS.map((g) => <option key={g} value={g}>{GROUP_NAMES[g]}</option>)}
          </select>
        </label>
        {(exercise.measure === "reps" || exercise.measure === "seconds") && (
          <>
            <label className="block">
              <span className="text-sm font-medium text-stone-600">Weight</span>
              <select value={exercise.load} onChange={(e) => update.mutate({ id: exercise.id, patch: { load: e.target.value as Load } })}
                className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2">
                {Object.entries(LOAD_NAMES).filter(([l]) => l !== "none" || exercise.load === "none").map(([l, label]) => (
                  <option key={l} value={l}>{label}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium text-stone-600">Counted in</span>
              <select value={exercise.measure} onChange={(e) => update.mutate({ id: exercise.id, patch: { measure: e.target.value as "reps" | "seconds" } })}
                className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2">
                <option value="reps">Reps</option>
                <option value="seconds">Seconds (holds)</option>
              </select>
            </label>
          </>
        )}
        {update.error && <p className="text-sm text-red-600">{update.error.message}</p>}
        <button disabled={update.isPending} className="w-full rounded-xl bg-blue-600 py-3 font-semibold text-white">Save</button>
      </form>

      <div className="mt-6 border-t border-stone-200 pt-4">
        <h3 className="font-semibold">Duplicate?</h3>
        <p className="mt-1 text-sm text-stone-500">
          Merge it into another exercise: all its sessions and cues move there, and this one disappears from lists.
        </p>
        {into ? (
          <div className="mt-3 space-y-2">
            <p className="text-sm">
              Move everything from <b>{exercise.name}</b> into <b>{into.name}</b>?
            </p>
            {merge.error && <p className="text-sm text-red-600">{merge.error.message}</p>}
            <button
              type="button"
              disabled={merge.isPending}
              onClick={async () => {
                await merge.mutateAsync({ id: exercise.id, into: into.id });
                onClose();
                onMerged();
              }}
              className="w-full rounded-xl bg-stone-900 py-3 font-medium text-white"
            >
              Yes, merge into {into.name}
            </button>
            <button type="button" onClick={() => setInto(null)} className="w-full py-2 text-sm text-stone-500">Cancel</button>
          </div>
        ) : (
          <button type="button" onClick={() => setPicking(true)}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-stone-300 py-3 font-medium">
            <ArrowsMerge size={18} weight="fill" aria-hidden /> Merge into another exercise
          </button>
        )}
      </div>
    </BottomSheet>
  );
}
