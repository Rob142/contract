"""Add invitations scoped to review on a single connected project."""

import sqlalchemy as sa
from alembic import op

revision = "0037"
down_revision = "0036"
branch_labels = None
depends_on = None

_TABLE = "client_invitations"
_KIND_CHECK = "client_invitations_kind_target_check"
_XOR = "(workspace_id IS NULL) <> (project_id IS NULL)"


def upgrade() -> None:
    # The original inline check has a PostgreSQL-generated name.
    op.execute(
        """
        DO $$
        DECLARE
            constraint_name text;
        BEGIN
            SELECT conname INTO STRICT constraint_name
            FROM pg_constraint
            WHERE conrelid = 'client_invitations'::regclass
              AND contype = 'c'
              AND pg_get_expr(conbin, conrelid) =
                  '((workspace_id IS NULL) <> (project_id IS NULL))';
            EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I',
                           'client_invitations'::regclass, constraint_name);
        END
        $$;
        """
    )
    op.add_column(
        _TABLE, sa.Column("grant_can_review", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.create_check_constraint(
        _KIND_CHECK,
        _TABLE,
        """
        (invite_kind = 'workspace_membership' AND workspace_id IS NOT NULL AND project_id IS NULL)
        OR (invite_kind = 'project_connection' AND workspace_id IS NULL AND project_id IS NOT NULL)
        OR (invite_kind = 'project_review' AND workspace_id IS NOT NULL AND project_id IS NOT NULL
            AND role = 'member')
        """,
    )


def downgrade() -> None:
    # 0036 cannot represent these tokens. Memberships and grants already accepted remain valid.
    op.execute("DELETE FROM client_invitations WHERE invite_kind = 'project_review'")
    op.drop_constraint(_KIND_CHECK, _TABLE, type_="check")
    op.create_check_constraint("client_invitations_check", _TABLE, _XOR)
    op.drop_column(_TABLE, "grant_can_review")
