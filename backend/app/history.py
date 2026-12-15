"""What the log says about an exercise: when it was done, the last session, photos, and
Sergio's target game.

The target game (his rules): the target is a set scheme ("4x4 @ 115"). A session that reaches it
adds one; a session that misses takes one away (2 in a row, then a miss, leaves 1). At 3 it's
time to go up. Replaying the whole history with these rules gives the current target and count,
for imported sessions and app ones alike.
"""

import re
from collections import defaultdict
from collections.abc import Iterator
from dataclasses import dataclass
from datetime import date, datetime, timedelta
from statistics import median
from typing import Any, Literal

from app import db
from app.labels import day_type
from app.models import (BestSet, DatedPhoto, DatedSets, Entry, Exercise, ExerciseHistory, ExerciseSession, LastTime,
                        Progression, Scheme, SessionType, Streak)

GOAL = 3


Track = Literal["main", "second"]
Role = Literal["first", "later"]


@dataclass
class GameStep:
    """One session in the target game: "new" (first session, more weight, a deload, or more than
    the target; `up` when it was more weight or a higher rung), "reached" (+1), "missed" (-1) or
    "held" (a miss on a day the first lift went up: no change); the track it was played on ("main", or "second"
    for a session much lighter than the main target: the same lift done second and lighter, like
    squat after deadlift); and that track's target and count after it."""

    date: str
    result: Literal["new", "reached", "missed", "held"]
    target: Scheme
    times: int
    track: Track = "main"
    up: bool = False


Result = Literal["new", "reached", "missed", "held"]


def workouts(space: str) -> list[dict[str, Any]]:
    """Every saved workout, oldest first (the sort key starts with the date)."""
    return db.query(space, "WORKOUT#")


def merged_entry(workout: dict[str, Any], exercise_id: str) -> Entry | None:
    """All of a workout's entries for one exercise as one (it can appear twice in a session)."""
    found = [Entry(**e) for e in workout.get("entries", []) if e.get("exerciseId") == exercise_id]
    if not found:
        return None
    merged = found[0].model_copy(deep=True)
    for extra in found[1:]:
        merged.sets += extra.sets
        merged.notes += extra.notes
        merged.photos += extra.photos
        merged.problems += extra.problems
        merged.segments += extra.segments
    return merged


def scheme(entry: Entry) -> Scheme | None:
    """The working sets at the session's top weight (drop sets and complexes aside)."""
    work = [s for s in entry.sets if not s.drop and not s.detail and (s.reps is not None or s.seconds is not None)]
    if not work:
        return None
    top = max(s.weightLb or 0 for s in work)
    at_top = [s for s in work if (s.weightLb or 0) == top]
    timed = all(s.reps is None for s in at_top)
    return Scheme(
        sets=[(s.seconds if timed else s.reps) or 0 for s in at_top],
        weightLb=at_top[0].weightLb,
        each=bool(at_top[0].each),
        seconds=timed,
    )


def reached(entry: Entry, target: Scheme) -> bool:
    """As many total reps (or seconds) as the target, at the target weight or more."""
    done = sum(
        ((s.seconds if target.seconds else s.reps) or 0)
        for s in entry.sets
        if not s.drop and not s.detail and (s.weightLb or 0) >= (target.weightLb or 0)
    )
    return done >= target.total


# A session more than this much lighter than the target is a light or comeback day: it neither
# adds nor takes away (for up to STALE days; after that the lighter work becomes the target). A
# smaller drop is a deload, which starts a new target.
LIGHT_DAY = 0.9
STALE = timedelta(days=60)

_SETS = re.compile(r"(\d+)\s*[xX]\s*(\d+(?:\.\d+)?)")
_WEIGHT = re.compile(r"(\d+(?:\.\d+)?)\s*(lbs?|kg)\b", re.I)
_WEIGHT_FIRST = re.compile(r"antes\s+(\d+(?:\.\d+)?)\s+\d+\s*[xX]", re.I)
_TIMES = re.compile(r"(?<![xX\d])(?<![xX]\s)(\d+)\s*ve(?:z|ces)\b", re.I)


def written_target(text: str) -> tuple[Scheme, int, float | None] | None:
    """Sergio's own target notes from the WhatsApp log: "4x4 115 lbs 0 vez", "antes 180 5x4 1 vez",
    "1 vez 3x4 1x3 90 lbs" -> (scheme, times so far, weight or None when not written)."""
    times = _TIMES.search(text)
    groups = _SETS.findall(text)
    if not times or not groups:
        return None
    reps = [float(r) for n, r in groups for _ in range(int(n))]
    weight_match = _WEIGHT.search(text) or _WEIGHT_FIRST.search(text)
    weight = float(weight_match.group(1)) if weight_match else None
    if weight_match and weight_match.re is _WEIGHT and weight_match.group(2).lower() == "kg":
        weight = round(weight * 2.20462 * 2) / 2
    return Scheme(sets=reps, weightLb=weight), int(times.group(1)), weight


def role(workout: dict[str, Any], exercise_id: str) -> Role:
    """Whether the exercise was the workout's first lift (the first entry with sets logged; a
    warm-up, a run or climbing before it don't count) or came later."""
    entries = workout.get("entries", [])
    first = next((e for e in entries if e.get("sets")), entries[0] if entries else None)
    return "first" if first and first.get("exerciseId") == exercise_id else "later"


def progression(sessions: list[tuple[str, Entry]], roles: list[Role] | None = None, want: Role | None = None,
                style: Progression = "heavy", excused: frozenset[str] = frozenset()) -> Streak | None:
    """The target game after the last session (see replay). With `want`, the target of the track
    last played in that role: done second and lighter, the lift shows its lighter target."""
    steps = list(replay(sessions, style, excused))
    if not steps:
        return None
    track: Track = steps[-1].track
    if want and roles:
        played = [s.track for s, r in zip(steps, _played_roles(sessions, roles)) if r == want]
        track = played[-1] if played else "main"
    last = next(s for s in reversed(steps) if s.track == track)
    return Streak(scheme=last.target, times=last.times, goal=GOAL, style=style)


def _played_roles(sessions: list[tuple[str, Entry]], roles: list[Role]) -> list[Role]:
    """The roles of the sessions replay() yields a step for (it skips ones with no working sets)."""
    return [r for (_, entry), r in zip(sessions, roles) if scheme(entry) is not None]


def rung(reps: list[float], min_sets: int) -> tuple[float, int]:
    """Where sets sit on Sergio's ladder (3x2, 4x2, 5x2, 3x3, 4x3, 5x3, ... 4x5, 5x5): the most reps
    reached by at least `min_sets` sets, then how many sets reach it (5,5,5,4 is 3x5)."""
    best: tuple[float, int] = (0, 0)
    for r in set(reps):
        n = sum(1 for x in reps if x >= r)
        if n >= min_sets:
            best = max(best, (r, n))
    return best


def goes_up(done: list[float], target: list[float], style: Progression = "heavy") -> bool:
    """Whether sets at the target's weight are a higher rung than the target. Heavy: more sets of its
    reps, or more reps per set (5x4 -> 3x5). Reps (accessories, 3x6 ... 3x10): only more reps per set
    counts; an extra set at the same reps isn't a step. A rung needs as many sets as the ladder's
    first (3), or as the target when it has fewer."""
    if not target:
        return False
    floor = min(3, len(target))
    if style == "reps":
        # The reps ladder is 3 sets: below that, reaching 3 sets (or more reps per set) is the step.
        done3, target3 = rung(done, 3)[0], rung(target, 3)[0]
        if target3 == 0:
            return done3 > 0 or rung(done, floor)[0] > rung(target, floor)[0]
        return done3 > target3
    return rung(done, floor) > rung(target, floor)


HEAVY_MAX_REPS = 5  # the heavy ladder tops out at 5x5; above that, sets of 6+ are accessory work


def infer_style(sessions: list[tuple[str, Entry]], exercise: Exercise | None = None) -> Progression:
    """The exercise's ladder: Sergio's choice when set; else from its last 6 sessions' working
    sets: a typical set of 5 reps or fewer is heavy, more is reps. Holds, runs and climbs (and
    exercises never done) stay heavy, the ladder they always had."""
    if exercise and exercise.progression:
        return exercise.progression
    if exercise and exercise.measure != "reps":
        return "heavy"
    reps = sorted(r for _, entry in sessions[-6:] if (s := scheme(entry)) and not s.seconds for r in s.sets)
    if not reps:
        return "heavy"
    return "heavy" if reps[len(reps) // 2] <= HEAVY_MAX_REPS else "reps"


@dataclass
class _Game:
    target: Scheme | None = None
    times: int = 0
    since: str = ""  # the date the target was set or last reached

    def sync(self, written: Scheme, times: int, day: str) -> None:
        self.target, self.times, self.since = written, times, day

    def play(self, day: str, entry: Entry, main: Scheme, style: Progression = "heavy",
             excused: bool = False) -> tuple[Result, bool]:
        """A session at or above the target's weight (or the first, or a deload): its result, and
        whether it went up (more weight or a higher rung). An excused miss keeps the count."""
        weight = main.weightLb or 0
        if self.target is None or weight != (self.target.weightLb or 0):
            up = self.target is not None and weight > (self.target.weightLb or 0)
            self.target, self.times, self.since = main, 1, day  # first session, more weight, or a deload
            return "new", up
        if goes_up(main.sets, self.target.sets, style):
            # A step up the ladder (Sergio 2026-11-20: 5x4 then 3x5 is up): the new target.
            self.target, self.times, self.since = main, 1, day
            return "new", True
        if not reached(entry, self.target):
            if date.fromisoformat(day) - date.fromisoformat(self.since) > STALE:
                # Not reached in two months (an old drop set read as straight sets held wide
                # pull-ups for a year): what's done now is the target.
                self.target, self.times, self.since = main, 1, day
                return "new", False
            if excused:
                return "held", False
            self.times = max(0, self.times - 1)
            return "missed", False
        self.since = day
        self.times += 1
        return "reached", False


def replay(sessions: list[tuple[str, Entry]], style: Progression = "heavy",
           excused: frozenset[str] = frozenset()) -> Iterator[GameStep]:
    """Replay the target game over an exercise's (date, entry) sessions, oldest first, yielding
    each session's result. A session more than 10% lighter than the main target plays a second
    track (the lift done second and lighter that day, or a light day), unless the main target is
    stale. Where the log has Sergio's own written target for the session's top weight, it's the
    truth: the count syncs to it before the session's result is applied. On an `excused` date (the
    day's first lift went up, Sergio 2026-12-08), a miss keeps the count."""
    games: dict[Track, _Game] = {"main": _Game(), "second": _Game()}
    for day, entry in sessions:
        main = scheme(entry)
        if main is None:
            continue
        weight = main.weightLb or 0
        first = games["main"]
        first_weight = (first.target.weightLb or 0) if first.target else 0
        stale = first.target is not None and date.fromisoformat(day) - date.fromisoformat(first.since) > STALE
        track: Track = "second" if first.target and weight < first_weight * LIGHT_DAY and not stale else "main"
        game = games[track]
        for written in entry.targets:
            parsed = written_target(written.text) if written.kind != "dropset" else None
            if parsed and (parsed[2] is None or parsed[2] == weight):
                game.sync(parsed[0].model_copy(update={"weightLb": main.weightLb, "each": main.each}), parsed[1], day)
                break
        if track == "second" and game.since and date.fromisoformat(day) - date.fromisoformat(game.since) > STALE:
            game.target = None  # the lighter work from months ago doesn't count
        result, up = game.play(day, entry, main, style, day in excused)
        yield GameStep(date=day, result=result, target=game.target, times=game.times, track=track, up=up)


def counted(done: list[tuple[dict[str, Any], Entry]]) -> list[tuple[dict[str, Any], Entry]]:
    """The sessions that count for progress: not marked as done lighter for a reason."""
    return [(w, e) for w, e in done if not e.uncounted]


def excused_days(every: list[dict[str, Any]], exercises: dict[str, Exercise] | None = None) -> frozenset[str]:
    """The dates the workout's first lift went up (more weight or a higher rung). Going up is hard
    enough: the later exercises that day don't lose their count for a miss (Sergio, 2026-12-08)."""
    firsts: dict[str, set[str]] = defaultdict(set)  # exercise -> dates it was the first lift
    for w in every:
        entries = w.get("entries", [])
        first = next((e for e in entries if e.get("sets")), None)
        if first:
            firsts[first["exerciseId"]].add(w["date"])
    days: set[str] = set()
    for exercise_id, dates in firsts.items():
        done = counted([(w, e) for w in every if (e := merged_entry(w, exercise_id)) is not None])
        sessions = [(w["date"], e) for w, e in done]
        style = infer_style(sessions, (exercises or {}).get(exercise_id))
        days.update(step.date for step in replay(sessions, style) if step.up and step.date in dates)
    return frozenset(days)


_SET_LAP = re.compile(r"^(?:Set (\d+)|Drop set) · (.+)$")
REST_WORKOUTS = 3  # the last workouts with laps for it
REST_MAX = timedelta(minutes=15)  # a longer gap is a break, not a rest


def rest_seconds(done: list[dict[str, Any]], names: set[str]) -> int | None:
    """The usual time between two sets of an exercise (the rest plus the set), from the stopwatch
    laps of its last 3 workouts: logging a set ends a lap labeled "Set 2 · Weighted dips". Only
    laps between two of its sets count; the median, to 5 seconds."""
    gaps: list[float] = []
    used = 0
    for w in reversed(done):
        found = []
        laps = w.get("laps") or []
        for before, lap in zip(laps, laps[1:]):
            prev, this = _SET_LAP.match(before.get("label") or ""), _SET_LAP.match(lap.get("label") or "")
            if not (prev and this and this.group(1) and int(this.group(1)) >= 2):
                continue
            if prev.group(2) not in names or this.group(2) not in names:
                continue
            gap = datetime.fromisoformat(lap["at"]) - datetime.fromisoformat(before["at"])
            if timedelta(0) < gap <= REST_MAX:
                found.append(gap.total_seconds())
        if found:
            gaps += found
            used += 1
            if used == REST_WORKOUTS:
                break
    return int(round(median(gaps) / 5) * 5) if gaps else None


def best_drop(sessions: list[tuple[str, Entry]]) -> DatedSets | None:
    """The drop-set ladder with the most total reps (ties go to the most recent)."""
    best: DatedSets | None = None
    best_reps = 0.0
    for day, entry in sessions:
        ladder = [s for s in entry.sets if s.drop]
        reps = sum(s.reps or 0 for s in ladder)
        if ladder and reps >= best_reps:
            best, best_reps = DatedSets(date=day, sets=ladder), reps
    return best


def summary(space: str, exercise_id: str, exclude: str | None = None, want: Role | None = None,
            exercise: Exercise | None = None, exercises: dict[str, Exercise] | None = None) -> tuple[LastTime | None, Streak | None, list[DatedPhoto], DatedSets | None,
                                                       int | None]:
    """Last session, target game, photos and best drop set for an exercise, ignoring the workout
    being edited, plus the usual rest between its sets. With `want` (its role in today's workout),
    "last time" and the target come from the sessions where it had that role, when there are any.
    Sessions marked uncounted are left out of all but the photos and the rest."""
    every = workouts(space)
    edited = next((w for w in every if w.get("id") == exclude), None)
    # Editing a past workout: only what came before it counts (its "last time" and its target then).
    before = (edited["date"], edited.get("startedAt", "")) if edited else None
    done = [
        (w, e) for w in every
        if w.get("id") != exclude and (before is None or (w["date"], w.get("startedAt", "")) < before)
        and (e := merged_entry(w, exercise_id)) is not None
    ]
    if not done:
        return None, None, [], None, None
    names = {exercise.name, *exercise.aliases} if exercise else set()
    rest = rest_seconds([w for w, _ in done], names) if names else None
    # Setup photos only: a Peloton summary screenshot is a record of that ride, not how to set up.
    photos = [DatedPhoto(**p.model_dump(), date=w["date"]) for w, e in reversed(done) for p in e.photos
              if p.kind != "screenshot"][:12]
    done = counted(done)
    if not done:
        return None, None, photos, None, rest
    roles = [role(w, exercise_id) for w, _ in done]
    same = [d for d, r in zip(done, roles) if r == want]
    workout, entry = (same or done)[-1]
    last = LastTime(workoutId=workout["id"], date=workout["date"], entry=entry)
    sessions = [(w["date"], e) for w, e in done]
    style = infer_style(sessions, exercise)
    excused = excused_days([w for w in every if w.get("id") != exclude], exercises)
    return last, progression(sessions, roles, want, style, excused), photos, best_drop(sessions), rest


def usage(space: str) -> dict[str, tuple[str, int]]:
    """exerciseId -> (last date done, number of sessions)."""
    out: dict[str, tuple[str, int]] = {}
    for w in workouts(space):
        for exercise_id in {e.get("exerciseId") for e in w.get("entries", [])}:
            _, count = out.get(exercise_id, ("", 0))
            out[exercise_id] = (w["date"], count + 1)
    return out


def session_types(space: str, recent: int = 40) -> list[SessionType]:
    """Each kind of day from the last `recent` sessions of that kind, with the exercises done in at
    least a quarter of them, in their usual order (old day names map to today's types)."""
    by_type: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for w in workouts(space):
        main = day_type(w.get("label") or "Workout")
        by_type[main].append(w)
    types = []
    for label, sessions in by_type.items():
        sessions = sessions[-recent:]
        seen: dict[str, list[float]] = defaultdict(list)
        for w in sessions:
            ids = list(dict.fromkeys(e.get("exerciseId") for e in w.get("entries", [])))
            for i, exercise_id in enumerate(ids):
                seen[exercise_id].append(i / max(1, len(ids) - 1))
        usual = [x for x, positions in seen.items() if len(positions) >= max(1, len(sessions) / 4)]
        usual.sort(key=lambda x: sum(seen[x]) / len(seen[x]))
        if label == "Cardio":
            # Weekly cardio: the Peloton ride or the treadmill, nothing else (Sergio, 2026-11-23).
            first = ["peloton-ride", "treadmill"]
            usual = [*first, *[x for x in usual if x not in first and x not in ("peloton-run", "walk")]]
        types.append(SessionType(label=label, exercises=usual, lastDate=sessions[-1]["date"], sessions=len(sessions)))
    return sorted(types, key=lambda t: -t.sessions)


def best_set(sessions: list[tuple[str, Entry]]) -> BestSet | None:
    """The heaviest working set, most reps breaking ties (body-weight work: just the most reps);
    the earliest date wins a full tie, as that's when it was first done."""
    best: tuple[float, float] | None = None
    found: BestSet | None = None
    for day, entry in sessions:
        for s in entry.sets:
            if s.drop or s.detail or (s.reps is None and s.seconds is None):
                continue
            key = (s.weightLb or 0, s.reps or s.seconds or 0)
            if best is None or key > best:
                best, found = key, BestSet(date=day, set=s)
    return found


def exercise_history(space: str, exercise_id: str) -> ExerciseHistory:
    done = [(w, e) for w in workouts(space) if (e := merged_entry(w, exercise_id)) is not None]
    sessions = [
        ExerciseSession(workoutId=w["id"], date=w["date"], label=w.get("label") or "Workout", entry=e,
                        role=role(w, exercise_id))
        for w, e in reversed(done)
    ]
    photos = [DatedPhoto(**p.model_dump(), date=w["date"]) for w, e in reversed(done) for p in e.photos]
    return ExerciseHistory(sessions=sessions, photos=photos, best=best_set([(w["date"], e) for w, e in counted(done)]))
