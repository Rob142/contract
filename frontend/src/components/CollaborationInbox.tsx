import { Link } from 'react-router'
import { useCS } from '../api/clientService'
import { LoadError } from './ui'

type Action = {
  project_id: string
  project_name: string
  event_id: string
  kind: 'conversation' | 'deliveries'
  title: string
  detail: string
}
export function CollaborationInbox() {
  const inbox = useCS<Action[]>('/inbox')
  return (
    <section className="card" aria-label="고객 요청과 협업">
      <h2 className="card-title">고객 요청과 협업</h2>
      <p className="field-hint">고객의 대화·요청사항·수정 요청을 확인하고 해당 프로젝트에서 바로 처리하세요.</p>
      {inbox.isPending && <p role="status">고객 요청을 불러오는 중…</p>}
      {inbox.error && <LoadError error={inbox.error} onRetry={() => void inbox.refetch()} />}
      <div className="cs-grid">
        {inbox.data?.map((item) => (
          <Link
            className="cs-card"
            key={`${item.event_id}-${item.title}`}
            to={`/projects/${item.project_id}?tab=${item.kind}`}
          >
            <strong>{item.title}</strong>
            <p>{item.project_name}</p>
            <p>{item.detail}</p>
            <span className="cs-link">
              {item.kind === 'conversation' ? '대화·자료에서 응답 →' : '결과물·검수에서 처리 →'}
            </span>
          </Link>
        ))}
      </div>
      {inbox.data?.length === 0 && <p className="field-hint">현재 응답할 고객 요청이 없습니다.</p>}
    </section>
  )
}
