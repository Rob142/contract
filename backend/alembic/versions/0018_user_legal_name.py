"""Add an account-level legal name."""

import sqlalchemy as sa
from alembic import op

revision = "0018"
down_revision = "0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("legal_name", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "legal_name")
