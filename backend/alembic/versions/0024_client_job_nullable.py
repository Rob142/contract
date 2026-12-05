"""Client-only accounts do not need a freelancer occupation."""

from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE users ALTER COLUMN job_type DROP NOT NULL")
    op.execute("ALTER TABLE users ALTER COLUMN job_type DROP DEFAULT")


def downgrade() -> None:
    raise RuntimeError("Client accounts without freelancer occupations must be migrated first")
