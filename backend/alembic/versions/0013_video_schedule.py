"""Add video project draft delivery details.

Revision ID: 0013
Revises: 0012
"""

from alembic import op

revision = "0013"
down_revision = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Some development databases applied the original video revision numbered 0009.
    # Apply main's job-category constraints even on those databases.
    jobs = (
        "'dev', 'design', 'video', 'marketing', 'writing', 'translation', "
        "'education', 'consulting', 'photography', 'other'"
    )
    for table in ("users", "contracts", "projects", "analysis_jobs", "portfolio_items"):
        op.drop_constraint(f"{table}_job_type_check", table, type_="check")
        op.create_check_constraint(f"{table}_job_type_check", table, f"job_type IN ({jobs})")
    op.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS draft_delivery_date date")
    op.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS draft_delivery_exempt boolean")


def downgrade() -> None:
    op.drop_column("projects", "draft_delivery_exempt")
    op.drop_column("projects", "draft_delivery_date")
