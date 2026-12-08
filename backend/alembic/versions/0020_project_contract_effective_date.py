"""Store the contract effective date separately from the project start date."""

import sqlalchemy as sa
from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("contract_effective_date", sa.Date(), nullable=True))


def downgrade() -> None:
    op.drop_column("projects", "contract_effective_date")
