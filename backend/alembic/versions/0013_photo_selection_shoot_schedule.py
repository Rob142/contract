"""사진가 기능: 파일 번호 셀렉, 촬영일 기준 일정.

- projects.shoot_date: 촬영일. 바뀌면 촬영일 기준 작업의 마감일을 다시 계산한다
- projects.included_shots: 계약에 포함된 보정(셀렉) 컷 수. NULL이면 초과 계산을 하지 않는다
- tasks.shoot_offset_days: 촬영일로부터 며칠 뒤(음수는 며칠 전)가 마감인지. NULL이면 직접 정한 마감일
- photo_selections: 고객이 공유 페이지에서 보낸 셀렉 번호. 추가만 하고, 가장 최근 것이 현재 셀렉이다
"""

from alembic import op

revision: str = "0013"
down_revision: str | None = "0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TABLE projects ADD COLUMN IF NOT EXISTS shoot_date date")
    op.execute(
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS included_shots integer "
        "CHECK (included_shots IS NULL OR included_shots BETWEEN 0 AND 9999)"
    )
    op.execute(
        "ALTER TABLE tasks ADD COLUMN IF NOT EXISTS shoot_offset_days integer "
        "CHECK (shoot_offset_days IS NULL OR shoot_offset_days BETWEEN -365 AND 365)"
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS photo_selections (
          id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
          project_id      uuid NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
          requester_name  text NOT NULL,
          numbers         integer[] NOT NULL CHECK (cardinality(numbers) BETWEEN 1 AND 2000),
          note            text CHECK (note IS NULL OR length(note) <= 500),
          created_at      timestamptz NOT NULL DEFAULT now()
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS photo_selections_project_idx "
        "ON photo_selections (project_id, created_at DESC)"
    )
    # 셀렉 기록은 고치지 않는다 (다시 보내면 새 기록이 생긴다)
    op.execute(
        "CREATE TRIGGER photo_selections_append_only BEFORE UPDATE ON photo_selections "
        "FOR EACH ROW EXECUTE FUNCTION forbid_update()"
    )


def downgrade() -> None:
    op.execute("DROP TABLE IF EXISTS photo_selections")
    op.execute("ALTER TABLE tasks DROP COLUMN IF EXISTS shoot_offset_days")
    op.execute("ALTER TABLE projects DROP COLUMN IF EXISTS included_shots")
    op.execute("ALTER TABLE projects DROP COLUMN IF EXISTS shoot_date")
