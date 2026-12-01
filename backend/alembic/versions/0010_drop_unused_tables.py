"""Drop unused tables (revision_prompts, generated_documents) not referenced by the application."""

from alembic import op

revision: str = "0010"
down_revision: str | None = "0009"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("DROP TRIGGER IF EXISTS payments_invalidate_documents ON payments")
    op.execute("DROP FUNCTION IF EXISTS payments_invalidate_documents()")
    op.execute("DROP TABLE IF EXISTS revision_prompts")
    op.execute("DROP TABLE IF EXISTS generated_documents")


def downgrade() -> None:
    # Tables were unused legacy schema placeholders; recreate minimal structure only if needed.
    pass
