"""Add collaboration type and optional PPL exposure duration."""

import sqlalchemy as sa
from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("projects", sa.Column("collaboration_type", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("ppl_exposure_minutes", sa.Integer(), nullable=True))
    op.create_check_constraint(
        "projects_collaboration_type_check", "projects",
        "collaboration_type IS NULL OR collaboration_type IN ('branded', 'ppl')",
    )
    op.create_check_constraint(
        "projects_ppl_exposure_minutes_check", "projects",
        "ppl_exposure_minutes IS NULL OR (collaboration_type IS NOT NULL "
        "AND collaboration_type = 'ppl' AND ppl_exposure_minutes > 0)",
    )


def downgrade() -> None:
    op.drop_constraint("projects_ppl_exposure_minutes_check", "projects", type_="check")
    op.drop_constraint("projects_collaboration_type_check", "projects", type_="check")
    op.drop_column("projects", "ppl_exposure_minutes")
    op.drop_column("projects", "collaboration_type")
