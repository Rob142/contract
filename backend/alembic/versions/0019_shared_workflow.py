"""Link shared requests to actual tasks and exchanged project files."""

from alembic import op

revision = "0019"
down_revision = "0018"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE project_messages ADD COLUMN task_id uuid REFERENCES tasks(id) ON DELETE SET NULL")
    op.execute("ALTER TABLE project_messages ADD COLUMN attachment_id uuid REFERENCES attachments(id)")


def downgrade() -> None:
    raise RuntimeError("Shared request and file histories must be preserved")
