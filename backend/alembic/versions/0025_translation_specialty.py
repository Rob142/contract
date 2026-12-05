"""Keep translation and interpretation distinct within the same job category."""

from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("""
        ALTER TABLE projects ADD COLUMN specialty text
        CHECK (specialty IS NULL OR specialty IN ('translation', 'interpretation'))
    """)


def downgrade() -> None:
    raise RuntimeError("Project specialty must be preserved before downgrade")
