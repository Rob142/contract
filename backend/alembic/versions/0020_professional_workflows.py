"""Versioned education and advisory project records."""

from alembic import op

revision = "0020"
down_revision = "0019"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE professional_records (
            id uuid PRIMARY KEY, project_id uuid NOT NULL REFERENCES projects(id),
            kind text NOT NULL, title text NOT NULL, payload jsonb NOT NULL,
            revision integer NOT NULL DEFAULT 1, state text NOT NULL DEFAULT 'draft',
            created_by uuid NOT NULL REFERENCES users(id),
            history jsonb NOT NULL DEFAULT '[]', created_at timestamptz NOT NULL DEFAULT now()
        )
    """)
    op.execute("CREATE INDEX professional_records_project ON professional_records(project_id)")


def downgrade() -> None:
    raise RuntimeError("Professional agreement histories must be preserved")
