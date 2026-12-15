"""The year in review: a year of training added up, totals only (the welcome page shows it)."""

from app import db


def _workout(day: str, label: str, entries: list[dict], minutes: int = 60) -> None:
    db.put("main", f"WORKOUT#{day}#{day}-1", {
        "id": f"{day}-1", "date": day, "startedAt": f"{day}T18:00:00", "endedAt": f"{day}T{18 + minutes // 60}:{minutes % 60:02d}:00",
        "label": label, "source": "app", "notes": ["private note"], "entries": entries,
    })


def _squat(weight: float, reps: int = 5, sets: int = 5) -> dict:
    return {"exerciseId": "squat", "sets": [{"reps": reps, "weightLb": weight}] * sets}


def test_the_year_adds_up(anon):
    _workout("2025-12-20", "Legs", [_squat(95)])  # last year: only in the days (for the streak)
    for i, weight in enumerate([135] * 3 + [145] * 8):
        _workout(f"2026-03-{i + 1:02d}", "Legs", [{"exerciseId": "warm-up", "minutes": 10}, _squat(weight)])
    _workout("2026-04-01", "Cardio", [{"exerciseId": "peloton-ride", "peloton": {"outputKj": 300, "distanceMi": 10}}], minutes=45)

    data = anon.get("/api/public/wrap?today=2026-12-14").json()
    assert data["year"] == 2026 and not data["final"]
    assert data["workouts"] == 12
    assert len(data["days"]) == 13
    assert data["minutes"] == 11 * 60 + 45
    assert (data["sets"], data["reps"]) == (55, 275)
    assert data["lbsMoved"] == 25 * (3 * 180 + 8 * 190)  # plates plus the 45 lb bar
    assert data["busiestMonth"] == "2026-03" and data["busiestMonthDays"] == 11
    assert [x["exerciseId"] for x in data["topExercises"]] == ["squat", "peloton-ride"]  # the warm-up isn't one
    squat = data["lifts"][0]
    assert (squat["start"]["weightLb"], squat["end"]["weightLb"]) == (135, 145)
    assert (data["rides"], data["rideOutputKj"], data["rideMiles"]) == (1, 300, 10)
    assert "private" not in str(data).lower()


def test_early_january_shows_the_year_before(anon):
    _workout("2026-03-01", "Legs", [_squat(135)])
    _workout("2027-01-02", "Legs", [_squat(135)])
    data = anon.get("/api/public/wrap?today=2027-01-03").json()
    assert data["year"] == 2026 and data["final"]
    assert data["workouts"] == 1


def test_a_guest_gets_the_wrap_of_their_copy(guest):
    assert guest.get("/api/wrap?today=2026-12-14").status_code == 200
