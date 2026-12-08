"""Move a single existing resident number to the account."""

import sqlalchemy as sa
from alembic import op

revision = "0017"
down_revision = "0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("resident_number_encrypted", sa.Text(), nullable=True))
    op.execute("""
        UPDATE users AS u
        SET resident_number_encrypted = (
            SELECT item->>'resident_number_encrypted'
            FROM jsonb_array_elements(u.profiles) AS item
            WHERE item->>'resident_number_encrypted' IS NOT NULL
            LIMIT 1
        )
        WHERE (SELECT count(*) FROM jsonb_array_elements(u.profiles) AS item
               WHERE item->>'resident_number_encrypted' IS NOT NULL) = 1
    """)
    op.execute("""
        UPDATE users AS u
        SET profiles = (
            SELECT jsonb_agg(item - 'resident_number_encrypted' ORDER BY position)
            FROM jsonb_array_elements(u.profiles) WITH ORDINALITY AS entries(item, position)
        )
        WHERE u.resident_number_encrypted IS NOT NULL
    """)


def downgrade() -> None:
    op.execute("""
        UPDATE users AS u
        SET profiles = (
            SELECT jsonb_agg(
                CASE WHEN item->>'id' = u.primary_profile_id
                THEN jsonb_set(item, '{resident_number_encrypted}', to_jsonb(u.resident_number_encrypted))
                ELSE item END ORDER BY position
            )
            FROM jsonb_array_elements(u.profiles) WITH ORDINALITY AS entries(item, position)
        )
        WHERE u.resident_number_encrypted IS NOT NULL AND jsonb_array_length(u.profiles) > 0
    """)
    op.drop_column("users", "resident_number_encrypted")
