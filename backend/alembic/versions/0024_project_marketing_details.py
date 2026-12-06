"""Add optional marketing contract details."""

import sqlalchemy as sa
from alembic import op

revision = "0024"
down_revision = "0023"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("marketing_type", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("ad_included", sa.Boolean(), nullable=True))
    op.add_column("projects", sa.Column("ad_budget", sa.Numeric(14, 0), nullable=True))
    op.add_column("projects", sa.Column("ad_cost_responsibility", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("marketing_kpi", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("performance_obligation", sa.Text(), nullable=True))


def downgrade() -> None:
    for name in (
        "performance_obligation", "marketing_kpi", "ad_cost_responsibility",
        "ad_budget", "ad_included", "marketing_type",
    ):
        op.drop_column("projects", name)
