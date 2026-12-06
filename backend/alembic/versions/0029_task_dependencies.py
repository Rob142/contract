"""Keep a task's immediate prerequisite inside the same project."""

from alembic import op

revision = "0029"
down_revision = "0028"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE tasks ADD COLUMN depends_on_task_id uuid "
        "REFERENCES tasks(id) ON DELETE SET NULL"
    )
    op.execute("CREATE INDEX task_dependencies_predecessor ON tasks(depends_on_task_id)")


def downgrade() -> None:
    raise RuntimeError("Task dependencies must be preserved before downgrade")
