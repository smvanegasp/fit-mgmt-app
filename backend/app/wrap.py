"""The recaps (Sergio, 2026-12-14: like a music app's year-end stories, as story circles): what a
year of training adds up to, one circle per year. This year's is year to date, through the last
finished quarter, so it updates itself every quarter (Apr 1, Jul 1, Oct 1) and becomes the full
year on Dec 31. Nothing is stored: every recap is worked out from the log when it's asked for. Totals only, no notes or photos, so the welcome page can show them too.
The streak is replayed in the app from `days` (lib/progress.ts), like everywhere else."""

from collections import Counter
from datetime import date, datetime, timedelta
from typing import Any

from app import db
from app.history import excused_days, merged_entry, workouts
from app.labels import day_type, did_cardio
from app.models import Exercise, Lift, PublicDay, Recaps, WrapCompare, WrapExercise, WrapLift, YearWrap
from app.progress import MAIN_LIFTS, ladder

LONGEST_SESSION_MIN = 6 * 60  # a workout left running longer than this is a mistake, not training
QUARTER_ENDS = ("03-31", "06-30", "09-30", "12-31")
MONTH_ABBR = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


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


def ytd_end(today: str) -> str | None:
    """This year's recap runs to the last quarter that has ended (Mar 31, Jun 30, Sep 30), or None
    before the first one has."""
    year = today[:4]
    ended = [f"{year}-{end}" for end in QUARTER_ENDS if f"{year}-{end}" < today]
    return ended[-1] if ended else None


def _totals(in_range: list[dict[str, Any]], exercises: dict[str, Exercise]) -> tuple[int, int, float, Counter[str], int, float, float]:
    sets = reps = rides = 0
    moved = output = miles = 0.0
    sessions: Counter[str] = Counter()
    for w in in_range:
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
                peloton = entry.peloton
                output += peloton.outputKj if peloton and peloton.outputKj else 0
                miles += entry.distanceMi or (peloton.distanceMi if peloton and peloton.distanceMi else 0)
    return sets, reps, moved, sessions, rides, output, miles


def recap(every: list[dict[str, Any]], notes: list[dict[str, Any]], exercises: dict[str, Exercise], ladders: list[Lift],
          start: str, end: str, final: bool, compare: tuple[str, str, str] | None = None) -> YearWrap:
    """One recap over [start, end] (dates). `compare`: (label, start, end) of the period before it."""
    in_range = [w for w in every if start <= w["date"] <= end]
    sets, reps, moved, sessions, rides, output, miles = _totals(in_range, exercises)
    months = Counter(w["date"][:7] for w in in_range)
    busiest = months.most_common(1)[0] if months else None
    top = [WrapExercise(exerciseId=x, name=exercises[x].name, sessions=n) for x, n in sessions.most_common(3)]

    lifts = []
    for lift in ladders:
        steps = [s for s in lift.steps if any(start <= x.date <= end for x in s.sessions)]
        if steps:
            lifts.append(WrapLift(exerciseId=lift.exerciseId, name=lift.name, load=lift.load, barLb=lift.barLb,
                                  start=steps[0].scheme, end=steps[-1].scheme, steps=len(steps)))

    before = None
    if compare:
        earlier = [w for w in every if compare[1] <= w["date"] <= compare[2]]
        if earlier:
            before = WrapCompare(label=compare[0], workouts=len(earlier), lbsMoved=round(_totals(earlier, exercises)[2]))

    cues = sum(1 for row in notes if start <= str(row.get("date", "")) <= end and not row.get("hidden"))
    return YearWrap(
        id=start[:4], label=start[:4], start=start, end=end, final=final,
        year=int(start[:4]), workouts=len(in_range),
        minutes=round(sum(minutes(w) for w in in_range)), sets=sets, reps=reps, lbsMoved=round(moved),
        busiestMonth=busiest[0] if busiest else None, busiestMonthDays=busiest[1] if busiest else 0,
        topExercises=top, lifts=lifts, rides=rides, rideOutputKj=round(output), rideMiles=round(miles, 1), cues=cues,
        compare=before,
    )


def recaps(space: str, exercises: dict[str, Exercise], today: str) -> Recaps:
    """One recap per year with training, newest first. This year's, once a quarter has ended, is
    year to date through it (compared with the same months the year before); every past year is
    whole (compared with the whole year before)."""
    every = workouts(space)
    notes = db.query(space, "NOTE#")
    excused = excused_days(every, exercises)  # the same ladders as Progress
    ladders = [ladder(every, exercises[x], excused) for x in MAIN_LIFTS if x in exercises]
    this_year = int(today[:4])
    out: list[YearWrap] = []
    for y in sorted({int(w["date"][:4]) for w in every}, reverse=True):
        if y > this_year:
            continue
        end = f"{y}-12-31" if y < this_year else ytd_end(today)
        if end is None or not any(f"{y}-01-01" <= w["date"] <= end for w in every):
            continue
        final = end == f"{y}-12-31"
        before = (str(y - 1) if final else f"Jan–{MONTH_ABBR[int(end[5:7]) - 1]} {y - 1}",
                  f"{y - 1}-01-01", f"{y - 1}{end[4:]}")
        out.append(recap(every, notes, exercises, ladders, f"{y}-01-01", end, final, before))
    days = [PublicDay(date=w["date"], type=day_type(w.get("label") or "Workout"), cardio=did_cardio(w)) for w in every]
    return Recaps(days=days, recaps=out)
