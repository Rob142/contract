"""Persist a project's real source filenames and selection snapshots."""

from alembic import op

revision = "0027"
down_revision = "0026"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE photo_source_catalogs (
            project_id uuid PRIMARY KEY REFERENCES projects(id) ON DELETE CASCADE,
            files jsonb NOT NULL DEFAULT '[]',
            updated_at timestamptz NOT NULL DEFAULT now()
        );
        ALTER TABLE photo_selections ADD COLUMN files jsonb NOT NULL DEFAULT '[]';
    """)


def downgrade() -> None:
    raise RuntimeError("Photo source and selection snapshots must be preserved")
