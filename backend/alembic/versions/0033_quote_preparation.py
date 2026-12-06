"""Add inquiry quote preparation tracking for D0-a job_type readiness and confirmation."""

from alembic import op

revision = "0033"
down_revision = "0032"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE client_quote_preparations (
            quote_id uuid PRIMARY KEY REFERENCES client_quote_versions(id) ON DELETE CASCADE,
            requested_by uuid REFERENCES users(id),
            requested_at timestamptz,
            request_message_id uuid REFERENCES client_inquiry_messages(id) ON DELETE SET NULL,
            confirmed_by uuid REFERENCES users(id),
            confirmed_at timestamptz,
            confirmed_job_type text,
            confirmation_message_id uuid REFERENCES client_inquiry_messages(id) ON DELETE SET NULL,
            accepted_job_type text
        );
    """)


def downgrade() -> None:
    raise RuntimeError("Quote preparation audit history must be preserved")
