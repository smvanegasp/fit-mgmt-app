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
    assert (year["id"], year["label"], year["kind"], year["final"]) == ("2026", "2026", "year", False)
    assert year["workouts"] == 12
    assert year["minutes"] == 11 * 60 + 45
    assert (year["sets"], year["reps"]) == (55, 275)
    assert year["lbsMoved"] == 25 * (3 * 180 + 8 * 190)  # plates plus the 45 lb bar
    assert year["busiestMonth"] == "2026-03" and year["busiestMonthDays"] == 11
    assert [x["exerciseId"] for x in year["topExercises"]] == ["squat", "peloton-ride"]  # the warm-up isn't one
    squat = year["lifts"][0]
    assert (squat["start"]["weightLb"], squat["end"]["weightLb"]) == (135, 145)
    assert (year["rides"], year["rideOutputKj"], year["rideMiles"]) == (1, 300, 10)
    assert year["compare"] == {"label": "2025", "workouts": 1, "lbsMoved": 25 * 140}
    assert "private" not in str(data).lower()


def test_the_circles_this_year_its_finished_quarters_then_past_years(anon):
    _workout("2025-10-01", "Legs", [_squat(95)])
    for i in range(10):
        _workout(f"2026-02-{i + 1:02d}", "Legs", [_squat(135)])
    _workout("2026-05-01", "Legs", [_squat(135)])
    _workout("2026-11-01", "Legs", [_squat(135)])  # Q4: the year's own recap

    data = anon.get("/api/public/wraps?today=2026-12-14").json()
    assert [r["id"] for r in data["recaps"]] == ["2026", "2026-Q2", "2026-Q1", "2025"]  # Q3 had nothing
    q1 = data["recaps"][2]
    assert (q1["label"], q1["start"], q1["end"], q1["workouts"], q1["final"]) == ("Q1 2026", "2026-01-01", "2026-03-31", 10, True)
    assert q1["compare"]["label"] == "Q4 2025" and q1["compare"]["workouts"] == 1
    assert data["recaps"][1]["compare"]["label"] == "Q1"
    assert data["recaps"][3]["final"]


def test_a_quarter_appears_the_day_after_it_ends(anon):
    for i in range(10):
        _workout(f"2026-04-{i + 1:02d}", "Legs", [_squat(135)])
    assert "2026-Q2" not in [r["id"] for r in anon.get("/api/public/wraps?today=2026-06-30").json()["recaps"]]
    assert "2026-Q2" in [r["id"] for r in anon.get("/api/public/wraps?today=2026-07-01").json()["recaps"]]


def test_on_new_year_last_year_folds_into_its_circle(anon):
    for i in range(10):
        _workout(f"2026-03-{i + 1:02d}", "Legs", [_squat(135)])
    _workout("2027-01-02", "Legs", [_squat(135)])
    data = anon.get("/api/public/wraps?today=2027-01-03").json()
    assert [r["id"] for r in data["recaps"]] == ["2026"]  # 2027 has too few days yet; no 2026 quarters
    assert data["recaps"][0]["final"]


def test_a_guest_gets_the_recaps_of_their_copy(guest):
    assert guest.get("/api/wraps?today=2026-12-14").status_code == 200
