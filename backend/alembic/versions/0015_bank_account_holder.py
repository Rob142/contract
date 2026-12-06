"""Add the account holder to document issuer settings."""

import sqlalchemy as sa
from alembic import op

revision = "0015"
down_revision = "0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("bank_account_holder", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("users", "bank_account_holder")
