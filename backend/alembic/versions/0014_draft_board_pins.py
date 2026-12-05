"""디자이너 기능: 시안 선택 보드, 시안 위 핀 피드백.

- attachments.kind에 'draft'(시안)를 추가한다. 시안은 공유 페이지의 시안 보드에 나온다
- draft_choices: 고객이 "이 시안으로 진행"을 누른 기록. 가장 최근 것이 현재 선택이다
  (시안을 지우면 attachment_id만 비우고 기록은 남긴다. 그래서 수정 금지 트리거는 걸지 않는다)
- image_pins: 시안 이미지 위의 위치(가로·세로 %)와 코멘트. 묶어서 보낸 핀은 수정 요청 1회로 기록된다
"""

from alembic import op

revision: str = "0014"
down_revision: str | None = "0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_kind_check")
    op.execute(
        "ALTER TABLE attachments ADD CONSTRAINT attachments_kind_check "
        "CHECK (kind IN ('deliverable', 'evidence', 'other', 'draft'))"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS draft_choices (
          id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          attachment_id   uuid REFERENCES attachments(id) ON DELETE SET NULL,
          draft_title     text NOT NULL,
          chooser_name    text NOT NULL,
          note            text CHECK (note IS NULL OR length(note) <= 500),
          created_at      timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS draft_choices_project_idx ON draft_choices (project_id, created_at DESC)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS image_pins (
          id                   uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id           uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          attachment_id        uuid NOT NULL REFERENCES attachments(id) ON DELETE CASCADE,
          revision_request_id  uuid REFERENCES revision_requests(id) ON DELETE SET NULL,
          x                    numeric(5, 2) NOT NULL CHECK (x BETWEEN 0 AND 100),
          y                    numeric(5, 2) NOT NULL CHECK (y BETWEEN 0 AND 100),
          body                 text NOT NULL CHECK (length(body) BETWEEN 1 AND 300),
          position             smallint NOT NULL DEFAULT 0,
          author_name          text NOT NULL,
          resolved_at          timestamptz,
          created_at           timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS image_pins_attachment_idx ON image_pins (attachment_id, created_at)"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS image_pins")
    op.execute("DROP TABLE IF EXISTS draft_choices")
    # 되돌릴 때 시안 파일은 지우지 않고 결과물로 남긴다
    op.execute("UPDATE attachments SET kind = 'deliverable' WHERE kind = 'draft'")
    op.execute("ALTER TABLE attachments DROP CONSTRAINT IF EXISTS attachments_kind_check")
    op.execute(
        "ALTER TABLE attachments ADD CONSTRAINT attachments_kind_check "
        "CHECK (kind IN ('deliverable', 'evidence', 'other'))"
    )
