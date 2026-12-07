"""Link calendar events to the obligations whose deadlines they change."""

import sqlalchemy as sa
from alembic import op

revision = "0039"
down_revision = "0038"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "project_calendar_events",
        sa.Column(
            "source_obligation_id",
            sa.Uuid(),
            sa.ForeignKey("project_obligations.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )


def downgrade() -> None:
    op.drop_column("project_calendar_events", "source_obligation_id")
