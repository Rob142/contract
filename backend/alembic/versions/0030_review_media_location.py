"""Attach delivery review comments to a PDF page or video second."""

from alembic import op

revision = "0030"
down_revision = "0029"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE client_review_events ADD COLUMN target_page integer")
    op.execute("ALTER TABLE client_review_events ADD COLUMN target_seconds integer")


def downgrade() -> None:
    raise RuntimeError("Review locations must be preserved before downgrade")
