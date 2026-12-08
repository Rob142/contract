"""Persistent colors for projects, independent of calendar filters and date ranges."""

from collections import Counter
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.models import Project, User

COLORS = ("#116e64", "#7252a0", "#a14d39", "#315c9c", "#875d13", "#a13c6a", "#416c36")


def next_project_color(db: Session, owner_id: UUID) -> str:
    # Serialize allocations for the same account so concurrent creates do not choose the same free color.
    db.execute(select(User.id).where(User.id == owner_id).with_for_update()).one()
    counts = Counter(db.execute(select(Project.calendar_color).where(Project.owner_id == owner_id)).scalars())
    return min(COLORS, key=lambda color: counts[color])
