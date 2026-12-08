"""Store captions on portfolio assets."""

import sqlalchemy as sa
from alembic import op

revision = "0046"
down_revision = "0045"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("portfolio_assets", sa.Column("caption", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("portfolio_assets", "caption")
