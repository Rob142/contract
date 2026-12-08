"""Persist project colors so they do not shift when other projects are added."""

import sqlalchemy as sa
from alembic import op

revision = "0026"
down_revision = "0025"
branch_labels = None
depends_on = None

COLORS = ("#116e64", "#7252a0", "#a14d39", "#315c9c", "#875d13", "#a13c6a", "#416c36")


def upgrade() -> None:
    op.add_column("projects", sa.Column("calendar_color", sa.Text(), nullable=True))
    db = op.get_bind()
    rows = db.execute(sa.text("SELECT id, owner_id FROM projects ORDER BY owner_id, id")).all()
    used: dict[str, set[int]] = {}
    for project_id, owner_id in rows:
        key = str(owner_id)
        assigned = used.setdefault(key, set())
        hash_value = 0
        for char in str(project_id):
            hash_value = (hash_value * 31 + ord(char)) & 0xffffffff
        index = hash_value % len(COLORS)
        if len(assigned) < len(COLORS):
            while index in assigned:
                index = (index + 1) % len(COLORS)
            assigned.add(index)
        db.execute(sa.text("UPDATE projects SET calendar_color = :color WHERE id = :id"),
                   {"color": COLORS[index], "id": project_id})
    op.alter_column("projects", "calendar_color", nullable=False)


def downgrade() -> None:
    op.drop_column("projects", "calendar_color")
