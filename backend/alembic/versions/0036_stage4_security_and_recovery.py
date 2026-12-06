"""Stage 4: E1 email verification, E2 invite preview metadata, and D1 vacant manager recovery.

Revision ID: 0036
Revises: 0035
Create Date: 2026-12-06
"""

import sqlalchemy as sa
from alembic import op

revision = "0036"
down_revision = "0035"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # E1: Email verification fields on users + single-use challenge table
    op.add_column("users", sa.Column("email_verified_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("users", sa.Column("verified_email", sa.Text(), nullable=True))

    op.create_table(
        "email_verification_challenges",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("user_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column("email", sa.Text(), nullable=False),
        sa.Column("token_hash", sa.Text(), nullable=False, unique=True),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
    )
    op.create_index("ix_email_verif_user", "email_verification_challenges", ["user_id", "created_at"])

    # E2/D1: Invite kind and acceptance provenance on client_invitations
    op.add_column(
        "client_invitations",
        sa.Column("invite_kind", sa.Text(), nullable=False, server_default="workspace_membership"),
    )
    op.add_column(
        "client_invitations",
        sa.Column(
            "accepted_user_id",
            sa.UUID(),
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.add_column(
        "client_invitations",
        sa.Column(
            "accepted_workspace_id",
            sa.UUID(),
            sa.ForeignKey("workspaces.id", ondelete="SET NULL"),
            nullable=True,
        ),
    )
    op.execute(
        """
        UPDATE client_invitations
        SET invite_kind = CASE
            WHEN project_id IS NOT NULL AND workspace_id IS NULL THEN 'project_connection'
            ELSE 'workspace_membership'
        END
        """
    )

    # D1: Content-separated vacant project manager recovery requests
    op.create_table(
        "project_manager_recovery_requests",
        sa.Column("id", sa.UUID(), primary_key=True),
        sa.Column("project_id", sa.UUID(), sa.ForeignKey("projects.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "workspace_id", sa.UUID(), sa.ForeignKey("workspaces.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("requested_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False),
        sa.Column(
            "proposed_manager_id", sa.UUID(), sa.ForeignKey("users.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("reason", sa.Text(), nullable=False, server_default=""),
        sa.Column("status", sa.Text(), nullable=False, server_default="pending"),
        sa.Column("decided_by", sa.UUID(), sa.ForeignKey("users.id", ondelete="SET NULL"), nullable=True),
        sa.Column("decided_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.func.now(), nullable=False),
        sa.CheckConstraint(
            "status IN ('pending', 'approved', 'rejected', 'cancelled')",
            name="ck_pm_recovery_status",
        ),
    )
    op.create_index(
        "ix_pm_recovery_project_ws",
        "project_manager_recovery_requests",
        ["workspace_id", "project_id", "status"],
    )


def downgrade() -> None:
    op.drop_index("ix_pm_recovery_project_ws", table_name="project_manager_recovery_requests")
    op.drop_table("project_manager_recovery_requests")
    op.drop_column("client_invitations", "accepted_workspace_id")
    op.drop_column("client_invitations", "accepted_user_id")
    op.drop_column("client_invitations", "invite_kind")
    op.drop_index("ix_email_verif_user", table_name="email_verification_challenges")
    op.drop_table("email_verification_challenges")
    op.drop_column("users", "verified_email")
    op.drop_column("users", "email_verified_at")
