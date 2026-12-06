"""Link a project schedule to its source task without changing agreed dates."""

from alembic import op

revision = "0032"
down_revision = "0031"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE project_calendar_events
          ADD COLUMN source_task_id uuid REFERENCES tasks(id) ON DELETE SET NULL;
        CREATE INDEX project_calendar_events_source_task_idx
          ON project_calendar_events(source_task_id)
          WHERE source_task_id IS NOT NULL;
    """)


def downgrade() -> None:
    raise RuntimeError("Project schedule source links must be preserved")
