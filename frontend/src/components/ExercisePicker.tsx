import { Check, MagnifyingGlass, Plus } from "@phosphor-icons/react";
import { useMemo, useState } from "react";

import type { Exercise, Group, Load } from "../api";
import { useCreateExercise, useExercises, useSessionTypes, useWorkouts } from "../hooks";
import { STAGES, usualFor } from "../lib/plan";
import { CUSTOM } from "../lib/progress";
import { fuzzyMatch } from "../lib/search";
import { friendlyDate } from "../lib/time";
import { Screen } from "./Screen";

/** Categories as chips. Front lever and climbing are pull (Sergio, 2026-10-30). */
const CATEGORIES: { id: string; label: string; groups: Group[] }[] = [
  { id: "push", label: "Push", groups: ["push"] },
  { id: "pull", label: "Pull", groups: ["pull", "climbing"] },
  { id: "legs", label: "Legs", groups: ["legs", "posterior"] },
  { id: "core", label: "Core", groups: ["core", "skill"] },
  { id: "cardio", label: "Cardio", groups: ["cardio"] },
  // One-offs (Sergio, 2026-11-30): last, the least important.
  { id: "custom", label: "Custom", groups: ["custom"] },
];

export const GROUP_NAMES: Record<Group, string> = {
  push: "Push", pull: "Pull", legs: "Legs", posterior: "Legs", core: "Core",
  skill: "Core", cardio: "Cardio", climbing: "Pull", warmup: "Warm-up", custom: "Custom",
};

export const LOAD_NAMES: Record<Load, string> = {
  barbell: "Barbell (plates + 45 lbs bar)",
  dumbbell: "Dumbbells (per hand)",
  machine: "Machine or cable",
  added: "Body weight + added weight",
  bodyweight: "Body weight",
  none: "No weight",
};

interface Props {
  onPick: (exercise: Exercise) => void;
  onClose: () => void;
  /** Already in this workout: marked, and left out of "Usual". */
  inWorkout: string[];
  /** The day type chosen at the start ("Squat"): opens on its usual exercises. */
  plan?: string;
  title?: string;
  /** Offer "Create an exercise" (not when just choosing a filter). */
  allowCreate?: boolean;
}

export function ExercisePicker({ onPick, onClose, inWorkout, plan, title = "Add exercise", allowCreate = true }: Props) {
  const exercises = useExercises();
  const types = useSessionTypes();
  const [query, setQuery] = useState("");
  const [creating, setCreating] = useState(false);

  // Not the warm-up or cool-down: every workout starts and ends with them; they aren't exercises to add (Sergio, 2026-11-23).
  const all = useMemo(() => (exercises.data ?? []).filter((e) => !STAGES.has(e.id)), [exercises.data]);
  const byId = useMemo(() => new Map(all.map((e) => [e.id, e])), [all]);
  const workouts = useWorkouts(30);
  const usual = usualFor(plan, types.data ?? [], workouts.data ?? []);
  const usualLeft = usual.filter((id) => !inWorkout.includes(id) && byId.has(id));
  // Opens on the day's usual exercises, even when they arrive after the sheet opened.
  const [chosen, setTab] = useState<string | null>(null);
  // A Custom workout without usual exercises yet opens on the Custom one-offs.
  const tab = chosen ?? (usualLeft.length > 0 ? "usual" : plan === CUSTOM ? "custom" : "recent");

  const list = useMemo(() => {
    if (query.trim()) return all.filter((e) => fuzzyMatch(query, e.name, ...e.aliases));
    if (tab === "usual") return usualLeft.map((id) => byId.get(id)!);
    if (tab === "recent")
      return all.filter((e) => e.lastDone).sort((a, b) => (b.lastDone ?? "").localeCompare(a.lastDone ?? "")).slice(0, 12);
    const groups = CATEGORIES.find((c) => c.id === tab)?.groups ?? [];
    // Most used first within a category.
    return all.filter((e) => groups.includes(e.group)).sort((a, b) => b.timesDone - a.timesDone || a.name.localeCompare(b.name));
  }, [all, byId, query, tab, usualLeft]);

  const tabs = [
    ...(usual.length > 0 ? [{ id: "usual", label: `Usual on ${plan} days` }] : []),
    { id: "recent", label: "Recent" },
    ...CATEGORIES,
  ];

  if (creating) {
    return (
      <Screen title="New exercise" onBack={onClose}>
        <CreateExercise name={query} group={plan === CUSTOM ? "custom" : "push"} onCreated={onPick} onCancel={() => setCreating(false)} />
      </Screen>
    );
  }

  return (
    // A page of its own, not a sheet over the workout (Sergio, 2026-11-23: the overlap felt odd and moved
    // when typing). The search and categories are fixed at the top; only the list scrolls.
    <Screen title={title} onBack={onClose} fitKeyboard top={<>
      <div className="relative">
        <MagnifyingGlass size={18} className="absolute top-1/2 left-3 -translate-y-1/2 text-stone-400" aria-hidden />
        <input
          type="search"
          aria-label="Search exercises"
          placeholder="Search (bench, dips, squat...)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className="w-full rounded-xl border border-stone-200 bg-white py-2.5 pr-3 pl-9"
        />
      </div>

      {!query.trim() && (
        <div className="-mx-4 mt-2 flex gap-2 overflow-x-auto overscroll-none px-4 py-1" role="tablist" aria-label="Categories">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              // The chosen chip in sight, even when it's the last one (Custom).
              ref={tab === t.id ? (el) => el?.scrollIntoView({ block: "nearest", inline: "nearest" }) : undefined}
              onClick={() => setTab(t.id)}
              className={`shrink-0 rounded-full px-3.5 py-2 text-sm font-medium whitespace-nowrap ${
                tab === t.id ? "bg-blue-600 text-white" : "bg-stone-100 text-stone-700"
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
    </>}>
      {exercises.isLoading && <p className="py-6 text-center text-stone-500">Loading...</p>}
      {tab === "usual" && !query.trim() && usualLeft.length === 0 && (
        <p className="py-4 text-center text-sm text-stone-500">All your usual {plan} exercises are in. Pick from another tab.</p>
      )}
      <ul className="mt-2 divide-y divide-stone-100">
        {list.map((e) => (
          <li key={e.id}>
            <button
              type="button"
              onClick={() => onPick(e)}
              className="flex w-full items-center gap-3 px-1 py-3.5 text-left active:bg-stone-100"
            >
              <span className="flex-1">
                <span className="block font-medium">{e.name}</span>
                {query.trim() && <span className="text-xs text-stone-500">{GROUP_NAMES[e.group]}</span>}
              </span>
              {inWorkout.includes(e.id) ? (
                <span className="flex items-center gap-1 text-xs text-blue-700">
                  <Check size={14} weight="bold" aria-hidden /> Added
                </span>
              ) : (
                <span className="text-xs text-stone-500">{e.lastDone ? friendlyDate(e.lastDone) : "New"}</span>
              )}
            </button>
          </li>
        ))}
      </ul>

      {allowCreate && <button
        type="button"
        onClick={() => setCreating(true)}
        className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-stone-300 py-3 font-medium text-blue-700"
      >
        <Plus size={18} weight="bold" aria-hidden />
        {query.trim() ? `Create "${query.trim()}"` : "Create an exercise"}
      </button>}
    </Screen>
  );
}

function CreateExercise({ name: initial, group: initialGroup, onCreated, onCancel }: {
  name: string; group: Group; onCreated: (e: Exercise) => void; onCancel: () => void;
}) {
  const create = useCreateExercise();
  const [name, setName] = useState(initial.trim());
  const [group, setGroup] = useState<Group>(initialGroup);
  const [load, setLoad] = useState<Load>("machine");
  // What Sergio is aiming for (2026-11-23): heavy for barbell and weighted lifts, reps for the rest,
  // until they pick.
  const [aim, setAim] = useState<"heavy" | "reps" | null>(null);
  const progression = aim ?? (load === "barbell" || load === "added" ? "heavy" : "reps");

  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        onCreated(await create.mutateAsync({ name, group, load, measure: "reps", progression }));
      }}
      className="space-y-4"
    >
      <label className="block">
        <span className="text-sm font-medium text-stone-600">Name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} required
          className="mt-1 w-full rounded-lg border border-stone-200 px-3 py-2" />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-stone-600">Category</span>
        <select value={group} onChange={(e) => setGroup(e.target.value as Group)} className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2">
          {CATEGORIES.filter((c) => c.id !== "cardio").map((c) => (
            <option key={c.id} value={c.groups[0]}>{c.label}</option>
          ))}
        </select>
      </label>
      <label className="block">
        <span className="text-sm font-medium text-stone-600">Weight</span>
        <select value={load} onChange={(e) => setLoad(e.target.value as Load)} className="mt-1 w-full rounded-lg border border-stone-200 bg-white px-3 py-2">
          {Object.entries(LOAD_NAMES).filter(([l]) => l !== "none").map(([l, label]) => (
            <option key={l} value={l}>{label}</option>
          ))}
        </select>
      </label>
      <fieldset>
        <legend className="text-sm font-medium text-stone-600">Aiming for</legend>
        <div role="radiogroup" aria-label="Aiming for" className="mt-1 grid grid-cols-2 gap-1 rounded-xl bg-stone-100 p-1">
          {([["heavy", "Heavy", "3x2 → 5x5"], ["reps", "Reps", "3x6 → 3x10"]] as const).map(([id, label, ladder]) => (
            <button key={id} type="button" role="radio" aria-checked={progression === id} onClick={() => setAim(id)}
              className={`rounded-lg px-2 py-2 text-center ${progression === id ? "bg-blue-50 text-blue-900 ring-1 ring-blue-600" : "text-stone-600"}`}>
              <span className="block font-semibold">{label}</span>
              <span className={`block text-xs ${progression === id ? "text-blue-700" : "text-stone-500"}`}>{ladder}</span>
            </button>
          ))}
        </div>
      </fieldset>
      {create.error && <p className="text-sm text-red-600">{create.error.message}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="flex-1 rounded-xl border border-stone-300 py-3 font-medium">Back</button>
        <button disabled={!name.trim() || create.isPending} className="flex-1 rounded-xl bg-blue-600 py-3 font-medium text-white disabled:opacity-50">
          Create and add
        </button>
      </div>
    </form>
  );
}
