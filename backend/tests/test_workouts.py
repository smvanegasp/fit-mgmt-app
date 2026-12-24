from fastapi.testclient import TestClient

from app import db



def squat_day(workout_id: str, date: str, sets: list[dict], source: str = "whatsapp", photos: list | None = None) -> None:
    entry = {"exerciseId": "squat", "sets": sets, **({"photos": photos} if photos else {})}
    db.put("main", f"WORKOUT#{date}#{workout_id}", {
        "id": workout_id, "date": date, "startedAt": f"{date}T19:00:00", "endedAt": f"{date}T19:40:00",
        "label": "Squat", "source": source, "entries": [entry],
    })


FIVE_BY_FIVE = [{"reps": 5, "weightLb": 170}] * 5 + [{"reps": 8, "weightLb": 150}] * 3


def test_workout_lifecycle_start_save_finish(client: TestClient) -> None:
    assert client.get("/api/active").json() is None
    started = client.post("/api/active", json={"startedAt": "2026-10-30T18:00:00"}).json()
    assert started["startedAt"] == "2026-10-30T18:00:00"
    # Starting again (another tab) keeps the running stopwatch.
    assert client.post("/api/active", json={"startedAt": "2026-10-30T18:05:00"}).json()["startedAt"] == "2026-10-30T18:00:00"

    body = {"startedAt": "2026-10-30T23:59:00", "entries": [
        {"exerciseId": "dips", "sets": [{"reps": 4, "weightLb": 115}] * 3, "notes": ["setup en 7"]},
        {"exerciseId": "bar-dips", "sets": [{"reps": 8}]},
    ]}
    saved = client.put("/api/active", json=body).json()
    assert saved["startedAt"] == "2026-10-30T18:00:00"  # the stopwatch can't be moved
    assert client.get("/api/active").json()["entries"][0]["notes"] == ["setup en 7"]

    workout = client.post("/api/active/finish", json={"endedAt": "2026-10-30T18:55:00"}).json()
    assert workout["id"].startswith("2026-10-30-") and workout["date"] == "2026-10-30"
    assert workout["label"] == "Push" and workout["source"] == "app" and workout["durationEstimated"] is False
    assert client.get("/api/active").json() is None
    assert client.get(f"/api/workouts/{workout['id']}").json()["endedAt"] == "2026-10-30T18:55:00"


def test_cannot_finish_an_empty_workout_and_can_discard(client: TestClient) -> None:
    client.post("/api/active", json={"startedAt": "2026-10-30T18:00:00"})
    assert client.post("/api/active/finish", json={"endedAt": "2026-10-30T18:01:00"}).status_code == 400
    assert client.delete("/api/active").status_code == 204
    assert client.get("/api/active").json() is None


def test_finishing_drops_the_filled_in_exercises_never_done(client: TestClient) -> None:
    client.post("/api/active", json={"startedAt": "2026-11-18T18:00:00", "plan": "Push"})
    client.put("/api/active", json={"startedAt": "2026-11-18T18:00:00", "plan": "Push", "entries": [
        {"exerciseId": "warm-up", "minutes": 12, "done": True},
        {"exerciseId": "dips", "sets": [{"reps": 4, "weightLb": 115}], "done": True},
        {"exerciseId": "bench-press"},
    ]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-11-18T19:00:00"}).json()
    assert [e["exerciseId"] for e in workout["entries"]] == ["warm-up", "dips"]
    assert "done" not in workout["entries"][1] and workout["label"] == "Push"
    # Only filled-in exercises: nothing to save.
    client.post("/api/active", json={"startedAt": "2026-11-19T18:00:00"})
    client.put("/api/active", json={"startedAt": "2026-11-19T18:00:00", "entries": [{"exerciseId": "dips"}]})
    assert client.post("/api/active/finish", json={"endedAt": "2026-11-19T18:30:00"}).status_code == 400


def test_the_cool_down_ends_with_the_workout(client: TestClient) -> None:
    """Every workout ends with a timed cool-down (Sergio, 2026-12-23): one still running when the
    workout is finished takes its minutes up to the finish; one never started is dropped."""
    client.post("/api/active", json={"startedAt": "2026-12-23T18:00:00", "plan": "Push"})
    client.put("/api/active", json={"startedAt": "2026-12-23T18:00:00", "plan": "Push", "entries": [
        {"exerciseId": "dips", "sets": [{"reps": 4, "weightLb": 115}], "done": True},
        {"exerciseId": "cool-down", "startedAt": "2026-12-23T19:00:00"},
    ]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-12-23T19:12:20"}).json()
    assert workout["entries"][1]["exerciseId"] == "cool-down" and workout["entries"][1]["minutes"] == 12
    assert workout["label"] == "Push"
    client.post("/api/active", json={"startedAt": "2026-12-24T18:00:00"})
    client.put("/api/active", json={"startedAt": "2026-12-24T18:00:00", "entries": [
        {"exerciseId": "dips", "sets": [{"reps": 4}]}, {"exerciseId": "cool-down"}]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-12-24T19:00:00"}).json()
    assert [e["exerciseId"] for e in workout["entries"]] == ["dips"]


def test_a_custom_workout_keeps_its_name(client: TestClient) -> None:
    """A hotel-gym workout (Sergio, 2026-11-27): "Custom", whatever was trained, and editing one into
    or out of Custom renames it."""
    client.post("/api/active", json={"startedAt": "2026-11-27T08:00:00", "plan": "Custom"})
    client.put("/api/active", json={"startedAt": "2026-11-27T08:00:00", "plan": "Custom", "entries": [
        {"exerciseId": "squat", "sets": [{"reps": 10, "weightLb": 0}]}]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-11-27T09:00:00"}).json()
    assert workout["label"] == "Custom" and workout["plan"] == "Custom"
    body = {"startedAt": workout["startedAt"], "endedAt": workout["endedAt"], "entries": workout["entries"]}
    assert client.put(f"/api/workouts/{workout['id']}", json={**body, "label": "Custom"}).json()["label"] == "Legs"
    assert client.put(f"/api/workouts/{workout['id']}", json={**body, "label": "Legs", "plan": "Custom"}).json()["label"] == "Custom"


def test_times_must_be_local_iso(client: TestClient) -> None:
    assert client.post("/api/active", json={"startedAt": "yesterday"}).status_code == 422


def test_edit_and_delete_a_saved_workout(client: TestClient) -> None:
    squat_day("2026-10-23-1", "2026-10-23", FIVE_BY_FIVE)
    edited = client.put("/api/workouts/2026-10-23-1", json={
        "startedAt": "2026-10-23T19:00:00", "endedAt": "2026-10-23T19:40:00",
        "entries": [{"exerciseId": "squat", "sets": [{"reps": 5, "weightLb": 175}]},
                    {"exerciseId": "bouldering", "problems": [{"grade": "V3", "color": "blue", "result": "sent", "count": 1}]}],
    }).json()
    # Id, date and origin stay; the label follows the new content.
    assert edited["id"] == "2026-10-23-1" and edited["source"] == "whatsapp" and edited["label"] == "Squat + Climb"
    assert client.get("/api/workouts?limit=5").json()[0]["entries"][0]["sets"] == [{"reps": 5, "weightLb": 175}]
    assert client.delete("/api/workouts/2026-10-23-1").status_code == 204
    assert client.get("/api/workouts/2026-10-23-1").status_code == 404


def test_workouts_list_most_recent_first(client: TestClient) -> None:
    for day in ("2026-10-01", "2026-10-20", "2026-10-10"):
        squat_day(f"{day}-1", day, FIVE_BY_FIVE)
    assert [w["date"] for w in client.get("/api/workouts?limit=2").json()] == ["2026-10-20", "2026-10-10"]


def test_summary_shows_last_time_and_streak(client: TestClient) -> None:
    squat_day("2026-10-06-1", "2026-10-06", [{"reps": 4, "weightLb": 180}] * 5)  # then a deload to 170
    squat_day("2026-10-12-1", "2026-10-12", FIVE_BY_FIVE, photos=[{"key": "main/wa-1", "caption": "Rack at 7"}])
    squat_day("2026-10-16-1", "2026-10-16", [{"reps": 5, "weightLb": 170}] * 4 + [{"reps": 4, "weightLb": 170}])
    squat_day("2026-10-20-1", "2026-10-20", FIVE_BY_FIVE)
    squat_day("2026-10-23-1", "2026-10-23", FIVE_BY_FIVE)
    db.put("main", "NOTE#squat#2026-02-03#n1", {"id": "n1", "exerciseId": "squat", "text": "Concentración total",
                                                 "date": "2026-02-03", "sessions": 23, "source": "whatsapp"})

    summary = client.get("/api/exercises/squat/summary").json()
    assert summary["exercise"]["name"] == "Back squat" and summary["exercise"]["barLb"] == 45
    assert summary["last"]["date"] == "2026-10-23"
    # 10-12 reached it (1), 10-16 missed a rep (back to 0), 10-20 and 10-23 reached it (2).
    assert summary["streak"] == {"scheme": {"sets": [5, 5, 5, 5, 5], "weightLb": 170, "each": False, "seconds": False},
                                 "times": 2, "goal": 3, "style": "heavy"}
    assert [c["text"] for c in summary["cues"]] == ["Concentración total"]
    assert summary["photos"] == [{"key": "main/wa-1", "caption": "Rack at 7", "date": "2026-10-12"}]
    # While editing the 10-23 workout, "last time" is the one before it.
    assert client.get("/api/exercises/squat/summary?exclude=2026-10-23-1").json()["last"]["date"] == "2026-10-20"
    # Editing an older workout ignores everything after it too: on 10-16 the target was 1 of 3.
    older = client.get("/api/exercises/squat/summary?exclude=2026-10-16-1").json()
    assert older["last"]["date"] == "2026-10-12" and older["streak"]["times"] == 1


def test_summary_for_an_exercise_never_done(client: TestClient) -> None:
    summary = client.get("/api/exercises/deadlift/summary").json()
    assert "last" not in summary and "streak" not in summary
    assert client.get("/api/exercises/nope/summary").status_code == 404


def test_cues_add_edit_hide_delete(client: TestClient) -> None:
    note = client.post("/api/exercises/dips/notes", json={"text": " Asegurar bien las manos ", "date": "2026-10-30"}).json()
    assert note["text"] == "Asegurar bien las manos" and note["source"] == "app"
    path = f"/api/exercises/dips/notes/{note['id']}"
    assert client.patch(path, json={"text": "Manos firmes en el agarre"}).json()["text"] == "Manos firmes en el agarre"
    assert client.patch(path, json={"hidden": True}).json()["hidden"] is True
    assert client.get("/api/exercises/dips/summary").json()["cues"][0]["hidden"] is True
    assert client.delete(path).status_code == 204
    assert client.get("/api/exercises/dips/summary").json()["cues"] == []


def test_exercises_list_usage_and_custom_exercises(client: TestClient) -> None:
    squat_day("2026-10-12-1", "2026-10-12", FIVE_BY_FIVE)
    squat_day("2026-10-20-1", "2026-10-20", FIVE_BY_FIVE)
    exercises = {e["id"]: e for e in client.get("/api/exercises").json()}
    assert exercises["squat"]["lastDone"] == "2026-10-20" and exercises["squat"]["timesDone"] == 2
    assert exercises["deadlift"]["timesDone"] == 0

    created = client.post("/api/exercises", json={"name": "Hip  thrust", "group": "posterior", "load": "barbell"}).json()
    assert created["name"] == "Hip thrust" and created["barLb"] == 45 and created["source"] == "app"
    assert created["id"] in {e["id"] for e in client.get("/api/exercises").json()}
    assert client.post("/api/exercises", json={"name": "hip thrust"}).status_code == 409


def test_photos_upload_and_read(client: TestClient) -> None:
    jpeg = b"\xff\xd8\xff" + b"0" * 100
    key = client.post("/api/photos", files={"photo": ("p.jpg", jpeg), "thumb": ("t.jpg", jpeg)}).json()["key"]
    assert key.startswith("main/")
    assert client.get(f"/api/photos/{key}?size=thumb").content == jpeg
    assert client.post("/api/photos", files={"photo": ("p.txt", b"hello"), "thumb": ("t.jpg", jpeg)}).status_code == 415


def test_laps_and_plan_are_saved_with_the_workout(client: TestClient) -> None:
    client.post("/api/active", json={"startedAt": "2026-10-30T18:00:00", "plan": "Push"})
    client.put("/api/active", json={"startedAt": "2026-10-30T18:00:00", "plan": "Push",
                                    "laps": [{"at": "2026-10-30T18:04:10", "label": "Set 1 · Weighted dips"}],
                                    "entries": [{"exerciseId": "dips", "sets": [{"reps": 4, "weightLb": 115}]}]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-10-30T18:30:00"}).json()
    assert workout["plan"] == "Push" and workout["laps"] == [{"at": "2026-10-30T18:04:10", "label": "Set 1 · Weighted dips"}]
    assert client.put("/api/active", json={"startedAt": "2026-10-30T18:00:00", "laps": [{"at": "soon"}]}).status_code == 422


def test_session_types_list_usual_exercises_in_order(client: TestClient) -> None:
    for day in ("2026-10-01", "2026-10-08", "2026-10-15"):
        db.put("main", f"WORKOUT#{day}#{day}-1", {
            "id": f"{day}-1", "date": day, "startedAt": f"{day}T19:00:00", "label": "Legs", "source": "app",
            "entries": [{"exerciseId": "squat", "sets": [{"reps": 5, "weightLb": 170}]},
                        {"exerciseId": "calf-raises", "sets": [{"reps": 10}]}],
        })
    types = {t["label"]: t for t in client.get("/api/session-types").json()}
    assert types["Legs"]["exercises"] == ["squat", "calf-raises"]
    assert types["Legs"]["lastDate"] == "2026-10-15" and types["Legs"]["sessions"] == 3


def test_squat_and_deadlift_days_are_one_legs_day(client: TestClient) -> None:
    squat_day("2026-10-23-1", "2026-10-23", FIVE_BY_FIVE)
    db.put("main", "WORKOUT#2026-10-28#2026-10-28-1", {
        "id": "2026-10-28-1", "date": "2026-10-28", "startedAt": "2026-10-28T16:00:00", "label": "Deadlift",
        "source": "whatsapp", "entries": [{"exerciseId": "deadlift", "sets": [{"reps": 3, "weightLb": 190}] * 4},
                                          {"exerciseId": "squat", "sets": [{"reps": 6, "weightLb": 155}] * 3}],
    })
    types = {t["label"]: t for t in client.get("/api/session-types").json()}
    assert "Squat" not in types and "Deadlift" not in types
    assert types["Legs"]["sessions"] == 2 and set(types["Legs"]["exercises"]) == {"squat", "deadlift"}

    client.post("/api/active", json={"startedAt": "2026-10-30T18:00:00", "plan": "Legs"})
    client.put("/api/active", json={"startedAt": "2026-10-30T18:00:00", "entries": [
        {"exerciseId": "squat", "sets": [{"reps": 4, "weightLb": 180}] * 5},
        {"exerciseId": "deadlift", "sets": [{"reps": 5, "weightLb": 155}] * 3}]})
    assert client.post("/api/active/finish", json={"endedAt": "2026-10-30T19:00:00"}).json()["label"] == "Legs"


def test_a_second_session_on_the_same_day_joins_the_first(client: TestClient) -> None:
    client.post("/api/active", json={"startedAt": "2026-10-31T09:00:00"})
    client.put("/api/active", json={"startedAt": "2026-10-31T09:00:00", "entries": [
        {"exerciseId": "chin-ups", "sets": [{"reps": 4, "weightLb": 90}] * 4}]})
    first = client.post("/api/active/finish", json={"endedAt": "2026-10-31T10:00:00"}).json()

    client.post("/api/active", json={"startedAt": "2026-10-31T18:00:00"})
    client.put("/api/active", json={"startedAt": "2026-10-31T18:00:00", "entries": [
        {"exerciseId": "back-pull", "sets": [{"reps": 10, "weightLb": 32.5}] * 3}]})
    second = client.post("/api/active/finish", json={"endedAt": "2026-10-31T18:20:00"}).json()

    assert second["id"] == first["id"]
    assert [e["exerciseId"] for e in second["entries"]] == ["chin-ups", "back-pull"]
    assert second["startedAt"] == "2026-10-31T09:00:00" and second["endedAt"] == "2026-10-31T18:20:00"
    assert second["durationMin"] == 80  # 60 + 20, not the 9 hours in between
    assert len([w for w in client.get("/api/workouts").json() if w["date"] == "2026-10-31"]) == 1


def test_the_plan_days_a_workout_was_started_from_are_kept_and_joined(client: TestClient) -> None:
    lift = {"exerciseId": "chin-ups", "sets": [{"reps": 4, "weightLb": 90}] * 4}
    client.post("/api/active", json={"startedAt": "2026-11-24T09:00:00", "planDays": ["heavy-pull"]})
    client.put("/api/active", json={"startedAt": "2026-11-24T09:00:00", "planDays": ["heavy-pull"], "entries": [lift]})
    first = client.post("/api/active/finish", json={"endedAt": "2026-11-24T10:00:00"}).json()
    assert first["planDays"] == ["heavy-pull"]

    ride = {"exerciseId": "peloton-ride", "minutes": 20}
    client.post("/api/active", json={"startedAt": "2026-11-24T18:00:00", "planDays": ["ride-b"]})
    client.put("/api/active", json={"startedAt": "2026-11-24T18:00:00", "planDays": ["ride-b"], "entries": [ride]})
    second = client.post("/api/active/finish", json={"endedAt": "2026-11-24T18:20:00"}).json()
    assert second["planDays"] == ["heavy-pull", "ride-b"]


def test_a_peloton_ride_logged_afterwards_lasts_its_class(client: TestClient) -> None:
    ride = {"exerciseId": "peloton-ride", "minutes": 30, "peloton": {"minutes": 30, "outputKj": 161}}
    client.post("/api/active", json={"startedAt": "2026-11-22T20:45:37", "plan": "Cardio"})
    client.put("/api/active", json={"startedAt": "2026-11-22T20:45:37", "plan": "Cardio", "entries": [ride]})
    workout = client.post("/api/active/finish", json={"endedAt": "2026-11-22T20:45:59"}).json()
    assert workout["startedAt"] == "2026-11-22T20:15:59"
    # Saving it again leaves it; a stopwatch that ran past the class stays as it was.
    again = client.put(f"/api/workouts/{workout['id']}", json={**workout, "startedAt": "2026-11-22T19:00:00"}).json()
    assert again["startedAt"] == "2026-11-22T19:00:00"
    # An old one saved again from the editor gets fixed.
    fixed = client.put(f"/api/workouts/{workout['id']}", json={**workout, "startedAt": "2026-11-22T20:45:37"}).json()
    assert fixed["startedAt"] == "2026-11-22T20:15:59"
