"""Persist task notes entered from the kanban board and task dialog."""

from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE tasks ADD COLUMN memo text")


def downgrade() -> None:
    raise RuntimeError("Task memos must be preserved before downgrade")
