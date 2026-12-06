"""Add extra_quote_id to invoice_items for extra quote billing tracking."""

from alembic import op

revision: str = "0012"
down_revision: str | None = "0011"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE invoice_items ADD COLUMN IF NOT EXISTS extra_quote_id uuid "
        "REFERENCES extra_quotes (id) ON DELETE SET NULL"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS invoice_items_extra_quote_idx "
        "ON invoice_items (extra_quote_id) WHERE extra_quote_id IS NOT NULL"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS invoice_items_extra_quote_idx")
    op.execute("ALTER TABLE invoice_items DROP COLUMN IF EXISTS extra_quote_id")
