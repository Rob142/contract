"""Store reference files attached to client inquiries."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "0043"
down_revision = "0042"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "client_inquiry_files",
        sa.Column("id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "inquiry_id",
            UUID(as_uuid=True),
            sa.ForeignKey("client_inquiries.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "file_id",
            UUID(as_uuid=True),
            sa.ForeignKey("files.id", ondelete="CASCADE"),
            nullable=False,
            unique=True,
        ),
        sa.Column("created_at", sa.DateTime(timezone=True), server_default=sa.text("now()"), nullable=False),
    )
    op.create_index("ix_client_inquiry_files_inquiry", "client_inquiry_files", ["inquiry_id"])


def downgrade() -> None:
    op.drop_index("ix_client_inquiry_files_inquiry", table_name="client_inquiry_files")
    op.drop_table("client_inquiry_files")
