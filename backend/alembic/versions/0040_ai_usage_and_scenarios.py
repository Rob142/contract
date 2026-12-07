"""Record per-draft AI model usage and estimated cost."""

import sqlalchemy as sa
from alembic import op

revision = "0040"
down_revision = "0039"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("ai_drafts", sa.Column("model_id", sa.Text(), nullable=True))
    op.add_column("ai_drafts", sa.Column("input_tokens", sa.Integer(), nullable=True))
    op.add_column("ai_drafts", sa.Column("output_tokens", sa.Integer(), nullable=True))
    op.add_column("ai_drafts", sa.Column("estimated_cost_krw", sa.Numeric(14, 0), nullable=True))


def downgrade() -> None:
    op.drop_column("ai_drafts", "estimated_cost_krw")
    op.drop_column("ai_drafts", "output_tokens")
    op.drop_column("ai_drafts", "input_tokens")
    op.drop_column("ai_drafts", "model_id")
