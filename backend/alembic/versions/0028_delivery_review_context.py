"""Record the screen and environment for versioned delivery feedback."""

from alembic import op

revision = "0028"
down_revision = "0027"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE client_review_events
          ADD COLUMN target_screen text,
          ADD COLUMN device text,
          ADD COLUMN browser text,
          ADD COLUMN attachment_id uuid REFERENCES attachments(id);
    """)


def downgrade() -> None:
    raise RuntimeError("Delivery review context must be preserved")
