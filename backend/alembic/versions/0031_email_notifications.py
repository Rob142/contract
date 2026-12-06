"""Persist opt-in email preferences and one delivery per actionable request."""

from alembic import op

revision = "0031"
down_revision = "0030"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE notification_preferences (
          user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          email_enabled boolean NOT NULL DEFAULT false
        );
        CREATE TABLE notification_deliveries (
          id uuid PRIMARY KEY,
          user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          kind text NOT NULL,
          event_id uuid NOT NULL,
          project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          title text NOT NULL,
          project_name text NOT NULL,
          path text NOT NULL,
          attempts integer NOT NULL DEFAULT 0,
          next_attempt_at timestamptz NOT NULL DEFAULT now(),
          sent_at timestamptz,
          created_at timestamptz NOT NULL DEFAULT now(),
          UNIQUE (user_id, kind, event_id)
        );
        CREATE INDEX notification_deliveries_pending
          ON notification_deliveries(next_attempt_at) WHERE sent_at IS NULL;
    """)


def downgrade() -> None:
    raise RuntimeError("Notification preferences and delivery history must be preserved")
