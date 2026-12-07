"""Add generic project schedule/job details and user issuer/profile/resident-number fields."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0041"
down_revision = "0040"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Project common schedule & deliverable fields + job-specific JSONB details
    op.add_column("projects", sa.Column("contract_effective_date", sa.Date(), nullable=True))
    op.add_column("projects", sa.Column("draft_delivery_date", sa.Date(), nullable=True))
    op.add_column("projects", sa.Column("draft_delivery_exempt", sa.Boolean(), nullable=True))
    op.add_column("projects", sa.Column("payment_expected_date", sa.Date(), nullable=True))
    op.add_column("projects", sa.Column("deliverables_summary", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("usage_scope", sa.Text(), nullable=True))
    op.add_column("projects", sa.Column("job_details", JSONB(), nullable=True))

    # User issuer split contacts, bank account holder, profile URLs, encrypted resident number
    op.add_column("users", sa.Column("bank_account_holder", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("issuer_email", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("issuer_phone", sa.Text(), nullable=True))
    op.add_column(
        "users",
        sa.Column("profile_urls", JSONB(), nullable=False, server_default=sa.text("'[]'::jsonb")),
    )
    op.add_column("users", sa.Column("resident_number_encrypted", sa.Text(), nullable=True))

    # Backfill issuer_email / issuer_phone from legacy issuer_contact
    op.execute(
        """
        UPDATE users
           SET issuer_email = issuer_contact
         WHERE issuer_email IS NULL
           AND issuer_contact IS NOT NULL
           AND position('@' in issuer_contact) > 0
        """
    )
    op.execute(
        """
        UPDATE users
           SET issuer_phone = issuer_contact
         WHERE issuer_phone IS NULL
           AND issuer_contact IS NOT NULL
           AND btrim(issuer_contact) <> ''
           AND position('@' in issuer_contact) = 0
        """
    )


def downgrade() -> None:
    op.drop_column("users", "resident_number_encrypted")
    op.drop_column("users", "profile_urls")
    op.drop_column("users", "issuer_phone")
    op.drop_column("users", "issuer_email")
    op.drop_column("users", "bank_account_holder")

    op.drop_column("projects", "job_details")
    op.drop_column("projects", "usage_scope")
    op.drop_column("projects", "deliverables_summary")
    op.drop_column("projects", "payment_expected_date")
    op.drop_column("projects", "draft_delivery_exempt")
    op.drop_column("projects", "draft_delivery_date")
    op.drop_column("projects", "contract_effective_date")
