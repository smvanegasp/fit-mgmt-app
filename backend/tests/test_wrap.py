"""The recaps: a year or a quarter of training added up, totals only (the welcome page shows them),
worked out from the log every time, so new ones appear by themselves."""

from app import db


def _workout(day: str, label: str, entries: list[dict], minutes: int = 60) -> None:
    db.put("main", f"WORKOUT#{day}#{day}-1", {
        "id": f"{day}-1", "date": day, "startedAt": f"{day}T18:00:00", "endedAt": f"{day}T{18 + minutes // 60}:{minutes % 60:02d}:00",
        "label": label, "source": "app", "notes": ["private note"], "entries": entries,
    })


def _squat(weight: float, reps: int = 5, sets: int = 5) -> dict:
    return {"exerciseId": "squat", "sets": [{"reps": reps, "weightLb": weight}] * sets}


def test_the_year_adds_up(anon):
    _workout("2025-12-20", "Legs", [_squat(95)])
    for i, weight in enumerate([135] * 3 + [145] * 8):
        _workout(f"2026-03-{i + 1:02d}", "Legs", [{"exerciseId": "warm-up", "minutes": 10}, _squat(weight)])
    _workout("2026-04-01", "Cardio", [{"exerciseId": "peloton-ride", "peloton": {"outputKj": 300, "distanceMi": 10}}], minutes=45)

    data = anon.get("/api/public/wraps?today=2026-12-14").json()
    assert len(data["days"]) == 13
    year = data["recaps"][0]
    assert (year["id"], year["end"], year["final"]) == ("2026", "2026-09-30", False)
    assert year["workouts"] == 12
    assert year["minutes"] == 11 * 60 + 45
    assert (year["sets"], year["reps"]) == (55, 275)
    assert year["lbsMoved"] == 25 * (3 * 180 + 8 * 190)  # plates plus the 45 lb bar
    assert year["busiestMonth"] == "2026-03" and year["busiestMonthDays"] == 11
    assert [x["exerciseId"] for x in year["topExercises"]] == ["squat", "peloton-ride"]  # the warm-up isn't one
    squat = year["lifts"][0]
    assert (squat["start"]["weightLb"], squat["end"]["weightLb"]) == (135, 145)
    assert (year["rides"], year["rideOutputKj"], year["rideMiles"]) == (1, 300, 10)
    assert year["compare"] is None  # nothing from Jan to Sep 2025
    assert "private" not in str(data).lower()


def test_one_circle_per_year_this_one_year_to_date(anon):
    _workout("2025-03-01", "Legs", [_squat(95)])
    _workout("2025-11-01", "Legs", [_squat(95)])
    _workout("2026-02-01", "Legs", [_squat(135)])
    _workout("2026-08-01", "Legs", [_squat(135)])
    _workout("2026-11-01", "Legs", [_squat(135)])  # after Sep 30: in next quarter's update

    data = anon.get("/api/public/wraps?today=2026-12-14").json()
    assert [r["id"] for r in data["recaps"]] == ["2026", "2025"]
    ytd, last = data["recaps"]
    assert (ytd["start"], ytd["end"], ytd["final"], ytd["workouts"]) == ("2026-01-01", "2026-09-30", False, 2)
    assert ytd["compare"] == {"label": "Jan–Sep 2025", "workouts": 1, "lbsMoved": 25 * 140}  # the same months
    assert (last["end"], last["final"], last["workouts"], last["compare"]) == ("2025-12-31", True, 2, None)


def test_this_year_updates_each_quarter(anon):
    for day in ("2026-02-01", "2026-05-01", "2026-08-01"):
        _workout(day, "Legs", [_squat(135)])
    def ytd(today: str) -> dict | None:
        return next((r for r in anon.get(f"/api/public/wraps?today={today}").json()["recaps"] if r["id"] == "2026"), None)
    assert ytd("2026-03-31") is None  # no quarter over yet
    assert (ytd("2026-04-01")["end"], ytd("2026-04-01")["workouts"]) == ("2026-03-31", 1)
    assert (ytd("2026-07-01")["end"], ytd("2026-07-01")["workouts"]) == ("2026-06-30", 2)
    assert (ytd("2026-10-01")["end"], ytd("2026-10-01")["workouts"]) == ("2026-09-30", 3)
    whole = ytd("2027-01-01")
    assert (whole["end"], whole["final"]) == ("2026-12-31", True)


def test_a_guest_gets_the_recaps_of_their_copy(guest):
    assert guest.get("/api/wraps?today=2026-12-14").status_code == 200
