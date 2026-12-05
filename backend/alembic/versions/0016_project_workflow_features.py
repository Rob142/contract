"""Optional per-project workflow selection, preserving all existing records."""

from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE projects ADD COLUMN workflow_features jsonb")
    op.execute("ALTER TABLE projects ADD COLUMN workflow_revision integer NOT NULL DEFAULT 0")


def downgrade() -> None:
    raise RuntimeError("Project workflow settings must be preserved")
