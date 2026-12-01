"""Drop dangling payments_invalidate_documents trigger and function from live databases."""

from alembic import op

revision: str = "0011"
down_revision: str | None = "0010"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS payments_invalidate_documents ON payments")
    op.execute("DROP FUNCTION IF EXISTS payments_invalidate_documents()")


def downgrade() -> None:
    pass
