import { useState } from 'react'

import { CustomSelect } from '@/components/ui/custom-select'
import { useDealEngine } from '../api/dealEngine'
import type { EventIn, EventOut } from '../api/projectCalendar'
import { ErrorNotice, str } from './ClientServiceUI'

const USE_TASK_OBLIGATION = 'task'

export function calendarLinks(data: FormData): Pick<EventIn, 'visibility' | 'source_obligation_id'> {
  const visibility = str(data, 'visibility') === 'shared' ? 'shared' : 'private'
  const obligation = str(data, 'source_obligation_id')
  return {
    visibility,
    ...(obligation && obligation !== USE_TASK_OBLIGATION
      ? { source_obligation_id: obligation === 'none' ? null : obligation }
      : {}),
  }
}

export function ProjectCalendarFields({ projectId, revision, clientName, taskOptions }: {
  projectId: string
  revision?: EventOut | null
  clientName?: string
  taskOptions?: [string, string][]
}) {
  const [shared, setShared] = useState(Boolean(revision))
  const previousTaskId = revision?.source_task_id ?? ''
  const [taskId, setTaskId] = useState(previousTaskId)
  const [pickedObligation, setPickedObligation] = useState<string>()
  const engine = useDealEngine(projectId, shared)
  const obligations = engine.data?.obligations ?? []
  const linkedId = revision?.source_obligation_id
  const defaultObligation = revision && taskId === previousTaskId
    ? linkedId ?? 'none'
    : taskOptions ? USE_TASK_OBLIGATION : 'none'
  const obligationChoice = pickedObligation ?? defaultObligation

  return (
    <>
      {revision ? (
        <>
          <input type="hidden" name="visibility" value="shared" />
          <p>고객 공유 · 다시 확인 필요</p>
        </>
      ) : (
        <label className="cs-field">
          <span>공개 범위</span>
          <CustomSelect name="visibility" value={shared ? 'shared' : 'private'} onChange={(e) => setShared(e.target.value === 'shared')}>
            <option value="private">나만 보기</option>
            <option value="shared">고객 공유 · {clientName ?? '확인 요청'}</option>
          </CustomSelect>
        </label>
      )}
      {taskOptions && (
        <label className="cs-field">
          <span>연결할 원본 작업 (선택)</span>
          <CustomSelect name="source_task_id" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
            <option value="">연결하지 않음</option>
            {taskOptions.map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </CustomSelect>
        </label>
      )}
      {shared && (
        <>
          <p className="field-hint">고객이 이 일정을 수락하면 연결된 작업·계약 항목의 기한도 예정 날짜로 함께 반영됩니다. 비용 변경은 별도 변경 합의를 사용해 주세요.</p>
          {engine.isPending && <p role="status">연결할 계약 항목을 불러오는 중…</p>}
          {engine.isError && <div className="stack-xs">
            <ErrorNotice error={engine.error} />
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void engine.refetch()}>계약 항목 다시 불러오기</button>
          </div>}
          <label className="cs-field">
            <span>연결 계약 항목 (선택)</span>
            <CustomSelect
              name="source_obligation_id"
              value={obligationChoice}
              onChange={(e) => setPickedObligation(e.target.value)}
            >
              {taskOptions && <option value={USE_TASK_OBLIGATION}>작업에 연결된 항목 사용</option>}
              <option value="none">연결하지 않음</option>
              {linkedId && !obligations.some((item) => item.id === linkedId) && (
                <option value={linkedId}>{revision?.source_obligation_title ?? '기존 연결 항목'}</option>
              )}
              {obligations.map(({ id, title, due_date }) => (
                <option key={id} value={id}>{due_date ? `${title} · 기한 ${due_date}` : title}</option>
              ))}
            </CustomSelect>
          </label>
          {revision && obligationChoice === USE_TASK_OBLIGATION && taskId === previousTaskId && (
            <p className="field-hint">원본 작업을 그대로 두면 기존 연결 항목도 유지돼요.</p>
          )}
        </>
      )}
    </>
  )
}
