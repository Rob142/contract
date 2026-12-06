"""Add Stage 3 per-project AI consent, call budget, and event-driven HITL AiDraft table."""

from alembic import op

revision = "0035"
down_revision = "0034"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE projects
            ADD COLUMN ai_external_enabled boolean NOT NULL DEFAULT false,
            ADD COLUMN ai_call_budget integer NOT NULL DEFAULT 20,
            ADD COLUMN ai_calls_used integer NOT NULL DEFAULT 0;

        CREATE TABLE ai_drafts (
            id uuid PRIMARY KEY,
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            event_kind text NOT NULL,
            source_scope_version_id uuid REFERENCES scope_versions(id) ON DELETE SET NULL,
            source_delivery_version_id uuid REFERENCES client_delivery_versions(id) ON DELETE SET NULL,
            status text NOT NULL DEFAULT 'suggested',
            mode text NOT NULL DEFAULT 'rule_fallback',
            summary text NOT NULL DEFAULT '',
            items jsonb NOT NULL DEFAULT '[]'::jsonb,
            citations jsonb NOT NULL DEFAULT '[]'::jsonb,
            created_by uuid NOT NULL REFERENCES users(id),
            applied_by uuid REFERENCES users(id),
            applied_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX ai_drafts_project_idx ON ai_drafts(project_id, created_at DESC);
    """)


def downgrade() -> None:
    raise RuntimeError("AI draft audit history must be preserved")
