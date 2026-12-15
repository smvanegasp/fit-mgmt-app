"""The year in review (Sergio, 2026-12-14: a recap like a music app's year-end stories): what a
year of training adds up to. Totals only, no notes or photos, so the welcome page can show it too.
The streak is replayed in the app from `days` (lib/progress.ts), like everywhere else."""

from collections import Counter
from datetime import date, datetime
from typing import Any

from app import db
from app.history import merged_entry, workouts
from app.labels import day_type, did_cardio
from app.models import Exercise, PublicDay, WrapExercise, WrapLift, YearWrap
from app.progress import MAIN_LIFTS, ladder

# In early January there's little to show: the year before is the recap until this many days.
MIN_DAYS = 10
LONGEST_SESSION_MIN = 6 * 60  # a workout left running longer than this is a mistake, not training


def pick_year(every: list[dict[str, Any]], today: str) -> int:
    """This year, or the one before while this one has fewer than MIN_DAYS training days."""
    year = int(today[:4])
    days = sum(1 for w in every if w["date"].startswith(str(year)))
    return year if days >= MIN_DAYS else year - 1


def minutes(workout: dict[str, Any]) -> float:
    """Training minutes: the day's own count when it had separate sessions, else end minus start."""
    if workout.get("durationMin"):
        return float(workout["durationMin"])
    start, end = workout.get("startedAt"), workout.get("endedAt")
    if not start or not end:
        return 0
    span = (datetime.fromisoformat(end) - datetime.fromisoformat(start)).total_seconds() / 60
    return span if 0 < span <= LONGEST_SESSION_MIN else 0


def set_load(exercise: Exercise | None, weight: float | None, each: bool | None) -> float:
    """What one rep moved, in lbs: plates plus the bar for barbell lifts, both hands for dumbbells
    held one per hand; the added weight for weighted dips and chin-ups (body weight isn't counted)."""
    w = float(weight or 0)
    if exercise and exercise.load == "barbell":
        w += exercise.barLb or 0
    return w * 2 if each else w


def year_wrap(space: str, exercises: dict[str, Exercise], today: str, year: int | None = None) -> YearWrap:
    every = workouts(space)
    year = year or pick_year(every, today)
    prefix = str(year)
    in_year = [w for w in every if w["date"].startswith(prefix)]

    sets = reps = 0
    moved = 0.0
    sessions: Counter[str] = Counter()
    rides = 0
    output = miles = 0.0
    for w in in_year:
        for exercise_id in dict.fromkeys(e.get("exerciseId") for e in w.get("entries", [])):
            exercise = exercises.get(exercise_id)
            if exercise is None or exercise.group == "warmup":
                continue
            entry = merged_entry(w, exercise_id)
            sessions[exercise_id] += 1
            for s in entry.sets:
                if s.reps is None and s.seconds is None:
                    continue
                sets += 1
                reps += int(s.reps or 0)
                moved += set_load(exercise, s.weightLb, s.each) * (s.reps or 0)
            if exercise_id == "peloton-ride":
                rides += 1
                output += (entry.peloton.outputKj if entry.peloton and entry.peloton.outputKj else 0)
                miles += entry.distanceMi or (entry.peloton.distanceMi if entry.peloton and entry.peloton.distanceMi else 0)

    months = Counter(w["date"][:7] for w in in_year)
    busiest = months.most_common(1)[0] if months else None
    top = [WrapExercise(exerciseId=x, name=exercises[x].name, sessions=n) for x, n in sessions.most_common(3)]

    lifts = []
    for exercise_id in MAIN_LIFTS:
        exercise = exercises.get(exercise_id)
        if exercise is None:
            continue
        steps = [s for s in ladder(every, exercise).steps if any(x.date.startswith(prefix) for x in s.sessions)]
        if steps:
            lifts.append(WrapLift(exerciseId=exercise_id, name=exercise.name, load=exercise.load,
                                  barLb=exercise.barLb if exercise.load == "barbell" else 0,
                                  start=steps[0].scheme, end=steps[-1].scheme, steps=len(steps)))

    cues = sum(1 for row in db.query(space, "NOTE#") if str(row.get("date", "")).startswith(prefix) and not row.get("hidden"))
    days = [PublicDay(date=w["date"], type=day_type(w.get("label") or "Workout"), cardio=did_cardio(w)) for w in every]
    return YearWrap(
        year=year, final=year < date.fromisoformat(today).year, days=days, workouts=len(in_year),
        minutes=round(sum(minutes(w) for w in in_year)), sets=sets, reps=reps, lbsMoved=round(moved),
        busiestMonth=busiest[0] if busiest else None, busiestMonthDays=busiest[1] if busiest else 0,
        topExercises=top, lifts=lifts, rides=rides, rideOutputKj=round(output), rideMiles=round(miles, 1), cues=cues,
    )
