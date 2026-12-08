"""Store optional time for personal calendar events."""

import sqlalchemy as sa
from alembic import op

revision = "0044"
down_revision = "0043"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("personal_calendar_events", sa.Column("scheduled_time", sa.Time(), nullable=True))


def downgrade() -> None:
    op.drop_column("personal_calendar_events", "scheduled_time")
