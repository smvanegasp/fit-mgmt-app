from datetime import date

from fastapi import APIRouter, Query

from app import progress, wrap
from app.models import PublicDay, PublicLift, PublicSummary, YearWrap
from app.routers.exercises import all_exercises
from app.sandbox import OWNER_SPACE

router = APIRouter(prefix="/api/public", tags=["public"])


@router.get("/summary")
def summary() -> PublicSummary:
    """The welcome page's live stats, without a session: Sergio's training days (date and day
    type) and the main lifts' current targets."""
    exercises = all_exercises(OWNER_SPACE)
    data = progress.progress(OWNER_SPACE, exercises)
    days = [PublicDay(date=d.date, type=d.type, cardio=d.cardio) for d in data.days]
    lifts = [
        PublicLift(exerciseId=lift.exerciseId, name=lift.name, group=exercises[lift.exerciseId].group, load=lift.load,
                   scheme=lift.steps[-1].scheme, times=lift.steps[-1].times)
        for lift in data.lifts if lift.steps
    ]
    return PublicSummary(days=days, lifts=lifts)


@router.get("/wrap")
def public_wrap(today: str = Query(default_factory=lambda: date.today().isoformat(), pattern=r"^\d{4}-\d{2}-\d{2}$"),
                year: int | None = Query(None, ge=2000, le=2100)) -> YearWrap:
    """Sergio's year in review for the welcome page: totals only (no notes, photos or workouts)."""
    return wrap.year_wrap(OWNER_SPACE, all_exercises(OWNER_SPACE), today, year)
