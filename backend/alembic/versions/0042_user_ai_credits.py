"""Add per-user AI credits balance and immutable credit usage ledger."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0042"
down_revision = "0041"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "users",
        sa.Column("ai_credits_balance", sa.Integer(), nullable=False, server_default="30"),
    )
    op.create_check_constraint(
        "users_ai_credits_balance_non_negative",
        "users",
        "ai_credits_balance >= 0",
    )

    op.create_table(
        "ai_credit_ledger",
        sa.Column(
            "id",
            UUID(as_uuid=True),
            primary_key=True,
            server_default=sa.text("gen_random_uuid()"),
        ),
        sa.Column(
            "user_id",
            UUID(as_uuid=True),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("delta", sa.Integer(), nullable=False),
        sa.Column("balance_after", sa.Integer(), nullable=False),
        sa.Column("action_kind", sa.Text(), nullable=False),
        sa.Column(
            "project_id",
            UUID(as_uuid=True),
            sa.ForeignKey("projects.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("note", sa.Text(), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.text("now()"),
        ),
    )
    op.create_index(
        "ix_ai_credit_ledger_user_created",
        "ai_credit_ledger",
        ["user_id", "created_at"],
    )


def downgrade() -> None:
    op.drop_index("ix_ai_credit_ledger_user_created", table_name="ai_credit_ledger")
    op.drop_table("ai_credit_ledger")
    op.drop_constraint("users_ai_credits_balance_non_negative", "users", type_="check")
    op.drop_column("users", "ai_credits_balance")
