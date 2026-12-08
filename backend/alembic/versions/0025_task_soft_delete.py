"""Keep removed tasks available for restoration."""

from pathlib import Path

import sqlalchemy as sa
from alembic import op

revision = "0025"
down_revision = "0024"
branch_labels = None
depends_on = None


def _view(filtered: bool) -> None:
    sql = (Path(__file__).parents[1] / "sql" / "03_views.sql").read_text()
    view = sql[sql.index("CREATE VIEW v_project_summary"):sql.index("-- 계약서 목록")]
    view = view.replace("CREATE VIEW", "CREATE OR REPLACE VIEW", 1)
    if filtered:
        view = view.replace(
            "    FROM tasks\n   GROUP BY", "    FROM tasks\n   WHERE deleted_at IS NULL\n   GROUP BY",
        )
    op.execute(view)


def upgrade() -> None:
    op.add_column("tasks", sa.Column("deleted_at", sa.DateTime(timezone=True), nullable=True))
    _view(True)


def downgrade() -> None:
    _view(False)
    op.drop_column("tasks", "deleted_at")
