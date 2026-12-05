"""Project owned schedules with independent client visibility and decisions."""

from alembic import op

revision = "0022"
down_revision = "0021"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        CREATE TABLE project_calendar_events (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
            project_id uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
            owner_id uuid NOT NULL REFERENCES users(id),
            title text NOT NULL CHECK (length(trim(title)) BETWEEN 1 AND 200),
            notes text NOT NULL DEFAULT '',
            starts_at timestamptz NOT NULL,
            ends_at timestamptz NOT NULL,
            visibility text NOT NULL CHECK (visibility IN ('private','shared')),
            state text NOT NULL CHECK (state IN ('accepted','pending','declined','cancelled')),
            responded_by uuid REFERENCES users(id),
            responded_at timestamptz,
            created_at timestamptz NOT NULL DEFAULT now(),
            updated_at timestamptz NOT NULL DEFAULT now(),
            CHECK (ends_at > starts_at)
        );
        CREATE INDEX project_calendar_owner_dates ON project_calendar_events(owner_id, starts_at);
        CREATE INDEX project_calendar_project_dates ON project_calendar_events(project_id, starts_at);
    """)


def downgrade() -> None:
    raise RuntimeError("Project calendar decisions must be preserved before downgrade")
