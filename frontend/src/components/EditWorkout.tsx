import { Trash } from "@phosphor-icons/react";
import { useState } from "react";

import type { Workout, WorkoutBody } from "../api";
import { useAutosave, useDeleteWorkout, useSaveWorkout } from "../hooks";
import { CUSTOM } from "../lib/progress";
import { friendlyDate } from "../lib/time";
import { Screen } from "./Screen";
import { WorkoutEditor } from "./WorkoutEditor";

/** Fix a saved workout: same editor as training, changes save automatically. */
export function EditWorkout({ workout, onClose, onDeleted }: { workout: Workout; onClose: () => void; onDeleted?: () => void }) {
  const [body, setBody] = useState<WorkoutBody>(workout);
  const autosave = useAutosave(useSaveWorkout(workout.id));
  const remove = useDeleteWorkout();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const change = (next: WorkoutBody) => {
    setBody(next);
    autosave(next);
  };
  const custom = body.plan === CUSTOM;

  return (
    <Screen
      title={`Edit ${workout.label}`}
      subtitle={`${friendlyDate(workout.date)} · changes save automatically`}
      onBack={onClose}
      actions={<button type="button" onClick={onClose} className="rounded-xl bg-blue-600 px-4 py-2 font-semibold text-white">Done</button>}
    >
      <WorkoutEditor
        body={body}
        workoutId={workout.id}
        onChange={change}
      />
      {/* A hotel-gym workout started from a plan day (Sergio, 2026-11-27): mark it Custom so the plan
          doesn't move on. Turned off, it's named by what it holds again (the server renames it). */}
      <label className="mt-6 flex cursor-pointer items-center gap-3 rounded-xl border border-stone-200 bg-white px-4 py-3">
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Custom workout</span>
          <span className="block text-xs text-stone-500">Away from your gym. Counts for the streak, not as a plan day.</span>
        </span>
        <input type="checkbox" role="switch" checked={custom} className="size-5 shrink-0 accent-blue-600"
          onChange={(e) => change(e.target.checked
            ? { ...body, plan: CUSTOM, planDays: [] }
            : { ...body, plan: undefined, label: undefined })} />
      </label>
      <div className="mt-6">
        {confirmDelete ? (
          <button
            type="button"
            onClick={async () => {
              await remove.mutateAsync(workout.id);
              (onDeleted ?? onClose)();
            }}
            className="w-full rounded-xl bg-stone-900 py-3 font-medium text-white"
          >
            Yes, delete this workout
          </button>
        ) : (
          <button type="button" onClick={() => setConfirmDelete(true)}
            className="flex w-full items-center justify-center gap-2 rounded-xl border border-red-200 py-3 font-medium text-red-600">
            <Trash size={18} weight="fill" aria-hidden /> Delete workout
          </button>
        )}
      </div>
    </Screen>
  );
}
