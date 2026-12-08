"""Store document contact email and phone separately."""

import sqlalchemy as sa
from alembic import op

revision = "0016"
down_revision = "0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("issuer_email", sa.Text(), nullable=True))
    op.add_column("users", sa.Column("issuer_phone", sa.Text(), nullable=True))
    op.execute("UPDATE users SET issuer_email = issuer_contact WHERE issuer_contact LIKE '%@%'")
    op.execute("UPDATE users SET issuer_phone = issuer_contact WHERE issuer_contact NOT LIKE '%@%'")


def downgrade() -> None:
    op.drop_column("users", "issuer_phone")
    op.drop_column("users", "issuer_email")
