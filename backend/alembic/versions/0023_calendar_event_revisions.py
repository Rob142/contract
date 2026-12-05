"""Link a proposed calendar revision to the previously accepted event."""

from alembic import op

revision = "0023"
down_revision = "0022"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE project_calendar_events
        ADD COLUMN supersedes_event_id uuid REFERENCES project_calendar_events(id)
    """)
    op.execute("""
        CREATE UNIQUE INDEX one_pending_calendar_revision
        ON project_calendar_events(supersedes_event_id)
        WHERE state = 'pending' AND supersedes_event_id IS NOT NULL
    """)


def downgrade() -> None:
    raise RuntimeError("Calendar revision history must be preserved before downgrade")
