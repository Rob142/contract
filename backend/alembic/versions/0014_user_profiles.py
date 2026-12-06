"""Store multiple professional profiles per user."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "0014"
down_revision = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("profiles", postgresql.JSONB(), nullable=False, server_default="[]"))
    op.add_column(
        "users", sa.Column("primary_profile_id", sa.Text(), nullable=False, server_default="default")
    )


def downgrade() -> None:
    op.drop_column("users", "primary_profile_id")
    op.drop_column("users", "profiles")
