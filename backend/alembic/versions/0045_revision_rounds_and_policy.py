"""Distinguish revision agreements from individual feedback requests."""

import sqlalchemy as sa
from alembic import op

revision = "0045"
down_revision = "0044"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "projects",
        sa.Column("revision_policy", sa.Text(), nullable=False, server_default="unspecified"),
    )
    op.execute("UPDATE projects SET revision_policy = 'rounds' WHERE included_revisions IS NOT NULL")
    op.create_check_constraint(
        "ck_projects_revision_policy",
        "projects",
        "revision_policy IN ('unspecified', 'rounds', 'per_request') AND "
        "(revision_policy = 'rounds' OR included_revisions IS NULL)",
    )
    op.add_column("revision_requests", sa.Column("round_no", sa.Integer(), nullable=True))
    # Preserve the meaning of previously counted requests. New requests await grouping.
    op.execute("UPDATE revision_requests SET round_no = seq WHERE excluded_at IS NULL")
    op.create_check_constraint(
        "ck_revision_requests_round_no",
        "revision_requests",
        "round_no IS NULL OR round_no > 0",
    )


def downgrade() -> None:
    op.drop_constraint("ck_revision_requests_round_no", "revision_requests", type_="check")
    op.drop_column("revision_requests", "round_no")
    op.drop_constraint("ck_projects_revision_policy", "projects", type_="check")
    op.drop_column("projects", "revision_policy")
