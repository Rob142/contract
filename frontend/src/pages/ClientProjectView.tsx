import { CustomSelect } from '@/components/ui/custom-select'
import { ProfessionalWorkflows } from '../components/ProfessionalWorkflows'
import { ProjectConversation } from '../components/ProjectConversation'
import { ClientDraftBoard } from '../components/ClientDraftBoard'
import { ConfirmDialog } from '../components/Dialog'
import { AttachmentPhotoLink } from '../components/ImageLightbox'
import { ChangeProposalsCard } from '../components/ProjectAiManager'
import { copyTextToClipboard } from '../lib/clipboard'
import { showToast } from '../lib/toast'
import { useId, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { ApiError, api } from '../api/client'
import { cs, useCS, type ClientProject, type Grant, type Invitation, type Member } from '../api/clientService'
import { useClassifyReview, useDealEngine } from '../api/dealEngine'
import { messageOf } from '../api/messages'
import { useAttachmentActions, useAttachments, type Attachment } from '../api/sharing'
import { projectCalendarKey, saveProjectEvent, useDecideProjectEvent, type EventOut as ProjectEvent } from '../api/projectCalendar'
import {
  ActionForm,
  Area,
  Check,
  ErrorNotice,
  Input,
  Select,
  State,
  money,
  roles,
  str,
} from '../components/ClientServiceUI'
import { TaskCalendar } from '../components/TaskCalendar'
import { Dialog } from '../components/Dialog'
import { SelectField } from '../components/Field'
import { calendarLinks, ProjectCalendarFields } from '../components/ProjectCalendarFields'
import { QuoteDetails } from './InquiriesView'
import { projectCalendarDays } from '../lib/calendar'

const todayKey = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())

const OBLIGATION_STATUS: Record<string, string> = {
  pending: '대기',
  submitted: '제출됨',
  approved: '승인됨',
  changes_requested: '수정 요청',
  fulfilled: '완료',
  waived: '면제',
  blocked: '보류',
}

function ReviewClassifyControls({
  projectId,
  eventId,
  defaultTitle,
}: {
  projectId: string
  eventId: string
  defaultTitle: string
}) {
  const classify = useClassifyReview(projectId)
  const [openChange, setOpenChange] = useState(false)
  const [title, setTitle] = useState(defaultTitle)
  const [amountDelta, setAmountDelta] = useState('0')
  const [dueDays, setDueDays] = useState('0')
  const [doneLabel, setDoneLabel] = useState('')

  if (doneLabel) {
    return (
      <p className="field-hint" role="status">
        {doneLabel}
      </p>
    )
  }

  return (
    <div className="stack-xs" style={{ marginTop: 6 }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={classify.isPending}
          onClick={() =>
            classify.mutate(
              {
                eventId,
                classification: 'in_scope_bug',
                title: (title.trim() || defaultTitle).slice(0, 180),
              },
              { onSuccess: () => setDoneLabel('범위 내 버그 수정 작업으로 등록했습니다.') },
            )
          }
        >
          범위 내 버그 작업 등록
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          disabled={classify.isPending}
          onClick={() => setOpenChange((prev) => !prev)}
        >
          {openChange ? '변경안 입력 닫기' : '추가 변경 합의 제안'}
        </button>
      </div>
      {openChange && (
        <form
          className="inline-add"
          onSubmit={(ev) => {
            ev.preventDefault()
            if (!title.trim() || classify.isPending) return
            classify.mutate(
              {
                eventId,
                classification: 'out_of_scope_change',
                title: title.trim().slice(0, 180),
                amount_delta: amountDelta.replace(/\D/g, '') || '0',
                due_date_delta_days: Number(dueDays) || 0,
              },
              {
                onSuccess: () => {
                  setOpenChange(false)
                  setDoneLabel('추가 변경 합의안을 제안했습니다. 상단 변경 합의 탭에서 확인하세요.')
                },
              },
            )
          }}
        >
          <input
            className="input"
            value={title}
            onChange={(ev) => setTitle(ev.target.value)}
            placeholder="변경 제목"
            aria-label="변경 제목"
            maxLength={180}
          />
          <input
            className="input input-sm"
            inputMode="numeric"
            value={amountDelta}
            onChange={(ev) => setAmountDelta(ev.target.value.replace(/\D/g, ''))}
            placeholder="추가 금액(원)"
            aria-label="추가 금액"
          />
          <input
            className="input input-sm"
            type="number"
            value={dueDays}
            onChange={(ev) => setDueDays(ev.target.value)}
            placeholder="납기(+일)"
            aria-label="납기 변동 일수"
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={classify.isPending || !title.trim()}>
            변경안 제안
          </button>
        </form>
      )}
      {classify.isError && (
        <p className="field-error" role="alert">
          {messageOf(classify.error)}
        </p>
      )}
    </div>
  )
}
const eventTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul',
  dateStyle: 'medium',
  timeStyle: 'short',
  hourCycle: 'h23',
})

function eventRange(startsAt: string, endsAt: string) {
  return `${eventTime.format(new Date(startsAt))} ~ ${eventTime.format(new Date(endsAt))}`
}

function EventProposalDetails({ event }: { event: ProjectEvent }) {
  return (
    <div className="stack-xs">
      {event.previous_starts_at && event.previous_ends_at && (
        <p><strong>기존 확정 시간</strong> {eventRange(event.previous_starts_at, event.previous_ends_at)}</p>
      )}
      <p><strong>제안 시간</strong> {eventRange(event.starts_at, event.ends_at)} (한국 시간)</p>
      {event.source_task_title && <p>연결 작업 · {event.source_task_title} · 현재 기한 {event.source_task_due_date ?? '미정'}</p>}
      {event.source_obligation_title && <p>연결 계약 항목 · {event.source_obligation_title} · 현재 기한 {event.source_obligation_due_date ?? '미정'}</p>}
      {(event.source_task_title || event.source_obligation_title) && (
        <p><strong>수락 시 반영 예정 기한</strong> {event.proposed_due_date}</p>
      )}
    </div>
  )
}

export function ClientProjectView({
  id,
  section,
  embedded = false,
  onTaskOpen,
}: {
  id: string
  section?: 'schedule' | 'deliveries' | 'conversation' | 'finance' | 'members' | 'professional'
  embedded?: boolean
  onTaskOpen?: (id: string) => void
}) {
  const result = useCS<ClientProject>(`/projects/${id}`)
  const professional = useCS<{
    enabled_features: string[]
    records: { id: string; kind: string; title: string; state: string; payload: Record<string, string> }[]
  }>(`/projects/${id}/professional-records`)
  const [params, setParams] = useSearchParams()
  const [confirmQuote, setConfirmQuote] = useState<{ id: string; title: string; amount: string } | null>(null)
  const [acceptingQuote, setAcceptingQuote] = useState(false)
  const acceptingQuoteRef = useRef(false)
  const [quoteError, setQuoteError] = useState<unknown>(null)
  const requestedTab = section ?? params.get('tab') ?? 'overview'
  const tab = [
    'overview',
    'schedule',
    'deliveries',
    'conversation',
    'finance',
    'members',
    'professional',
  ].includes(requestedTab)
    ? requestedTab
    : 'overview'
  const reviewFiles = useCS<{ messages: { attachment: { id: string; title: string } | null }[] }>(
    `/projects/${id}/conversation`,
    tab === 'deliveries',
  )
  const reviewAttachments = reviewFiles.data?.messages.flatMap((message) => message.attachment ? [message.attachment] : []) ?? []
  const setTab = (value: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        next.set('tab', value)
        return next
      },
      { replace: true },
    )
  const [month, setMonth] = useState(todayKey().slice(0, 7))
  const [addingDate, setAddingDate] = useState<string | null>(null)
  const [revisionOf, setRevisionOf] = useState<ProjectEvent | null>(null)
  const [selectedEvent, setSelectedEvent] = useState<ProjectEvent | null>(null)
  const [decisionError, setDecisionError] = useState<unknown>(null)
  const qc = useQueryClient()
  const decision = useDecideProjectEvent(id)
  const openEvent = (event: ProjectEvent) => {
    decision.reset()
    setDecisionError(null)
    setSelectedEvent(event)
  }
  const eventMonth = params.get('task')
    ? (result.data?.tasks.find((t) => t.id === params.get('task'))?.due_date?.slice(0, 7) ?? month)
    : month
  const events = useQuery({
    queryKey: [...projectCalendarKey, id, eventMonth],
    queryFn: () => api<ProjectEvent[]>('GET', `/project-calendar?month=${eventMonth}&project_id=${id}`),
    enabled: tab === 'schedule',
  })
  const p = result.data
  if (result.isPending) return <p role="status">프로젝트를 불러오는 중…</p>
  const accessLost = result.error instanceof ApiError && [401, 403, 404].includes(result.error.status)
  if (!p || accessLost || (result.error && !confirmQuote)) return <ErrorNotice error={result.error ?? new Error()} />
  const canConfirmQuote = Boolean(confirmQuote && !result.isError && p.can_finance && (p.can_terms ?? p.can_approve) &&
    p.extra_quotes.some((quote) => quote.id === confirmQuote.id && !quote.accepted && quote.amount === confirmQuote.amount))

  const current = p.deliveries.filter((d) => d.current)
  return (
    <div className="cs-project">
      {!embedded && (
        <>
          <div className="cs-section-head">
            <div>
              <State value={p.status} />
              <h2>{p.name}</h2>
              <p>
                {p.freelancer_name} · {p.due_date ?? '마감일 미정'}
              </p>
            </div>
            {p.owner && (
              <Link className="btn btn-secondary" to={`/projects/${id}`}>
                프리랜서 작업 관리
              </Link>
            )}
          </div>
          <nav className="cs-tabs" aria-label="프로젝트 메뉴">
            {[
              ['overview', '개요'],
              ['schedule', '일정·작업'],
              ['deliveries', '결과물·검수'],
              ['conversation', '대화·자료'],
              ['finance', '계약·정산'],
              ['members', '참여자'],
              ['professional', '업무 도구'],
            ].map(([v, l]) => (
              <button
                className={tab === v ? 'active' : ''}
                key={v}
                type="button"
                aria-pressed={tab === v}
                onClick={() => setTab(v!)}
              >
                {l}
              </button>
            ))}
          </nav>
        </>
      )}
      {!embedded && <SharedProjectStatus id={id} onOpen={setTab} />}
      {tab === 'professional' && <ProfessionalWorkflows id={id} />}
      {tab === 'overview' && (
        <>
          <div className="cs-kpis">
            <div>
              <strong>
                {p.tasks.filter((t) => t.status === 'done').length}/{p.tasks.length}
              </strong>
              <span>{p.owner ? '전체 작업 완료' : '공개 작업 완료'}</span>
            </div>
            <div>
              <strong>{current.filter((d) => d.state === 'pending').length}</strong>
              <span>검수 대기 결과물</span>
            </div>
            <div>
              <strong>
                {p.revisions.used}
                {p.revisions.included == null ? '' : `/${p.revisions.included}`}
              </strong>
              <span>공식 수정 요청</span>
            </div>
          </div>
          <div className="cs-card">
            <h3>지금 필요한 행동</h3>
            {current.some((d) => d.state === 'pending') ? (
              <>
                <p>
                  제출된 결과물의 최신 버전을 확인하세요.{' '}
                  {p.can_approve
                    ? '최종 승인자로 지정되어 있습니다.'
                    : '의견을 남기고 지정된 승인자에게 결정을 요청하세요.'}
                </p>
                <button className="btn btn-primary" type="button" onClick={() => setTab('deliveries')}>
                  결과물 확인
                </button>
              </>
            ) : (
              <p>현재 검수 대기 중인 결과물이 없습니다.</p>
            )}
            {!p.approver_id && (
              <p className="alert">최종 승인자가 지정되지 않았습니다. 참여자 화면에서 지정해 주세요.</p>
            )}
          </div>
        </>
      )}
      {tab === 'schedule' && (
        <section className="cs-card">
          <h3>프로젝트 공유 일정</h3>
          <ErrorNotice error={events.error} />
          <TaskCalendar
            month={eventMonth}
            loading={events.isPending}
            onMonthChange={setMonth}
            today={todayKey()}
            onAdd={p.owner && p.status !== 'archived' ? () => { setRevisionOf(null); setAddingDate(todayKey().startsWith(eventMonth) ? todayKey() : `${eventMonth}-01`) } : undefined}
            onDateSelect={p.owner && p.status !== 'archived' ? (date) => { setRevisionOf(null); setAddingDate(date) } : undefined}
            entries={[
              ...(events.data ?? []).filter((e) => e.state === 'accepted' || (p.owner && e.state === 'pending')).map((e) => ({
                id: e.id,
                title: e.title,
                ...projectCalendarDays(e.starts_at, e.ends_at),
                subtitle: `${e.visibility === 'private' ? '나만 보기' : '고객 공유'} · ${e.state === 'pending' ? '확인 대기' : e.state === 'accepted' ? '확정' : '거절'}${e.source_task_title ? ` · ${e.source_task_title} 연결` : ''}`,
              })),
              ...(professional.data?.records ?? [])
                .filter((r) => professional.data?.enabled_features.includes(r.kind))
                .flatMap((r) => {
                  if (r.kind === 'lesson')
                    return [
                      {
                        id: r.id,
                        title: '강의 · ' + r.title,
                        dueDate: r.payload.starts_at!.slice(0, 10),
                        subtitle: r.payload.location,
                      },
                    ]
                  if (r.kind === 'data_request' && r.state !== 'received')
                    return [
                      {
                        id: r.id,
                        title: '고객 자료 · ' + r.title,
                        dueDate: r.payload.due_date!,
                        subtitle: r.payload.responsible,
                      },
                    ]
                  if (r.kind === 'materials')
                    return [
                      {
                        id: r.id,
                        title: '교안 제출 · ' + r.title,
                        dueDate: r.payload.submission_due!,
                        subtitle: '',
                      },
                      {
                        id: r.id + '-review',
                        title: '교안 검수 · ' + r.title,
                        dueDate: r.payload.review_due!,
                        subtitle: '',
                      },
                    ]
                  return []
                })
                .map((entry) => ({
                  ...entry,
                  href: `${p.owner ? '/projects/' : '/client/projects/'}${id}?tab=professional&workflow=${professional.data?.records.find((r) => entry.id === r.id || entry.id === r.id + '-review')?.kind ?? 'lesson'}`,
                })),
              ...p.tasks
                .filter((t) => t.due_date)
                .map((t) => ({
                  id: t.id,
                  title: t.title,
                  dueDate: t.due_date!,
                  status: t.status,
                })),
              ...current
                .filter((d) => d.state === 'pending' && d.due_date)
                .map((d) => ({
                  id: d.id,
                  title: `검수 · ${d.title}`,
                  dueDate: d.due_date!,
                })),
            ]}
            onOpen={(entryId) => {
              const calendarEvent = events.data?.find((e) => e.id === entryId)
              if (calendarEvent) openEvent(calendarEvent)
              else if (professional.data?.records.some((r) => entryId === r.id || entryId === r.id + '-review'))
                setTab('professional')
              else if (p.deliveries.some((d) => d.id === entryId)) setTab('deliveries')
              else if (p.owner) onTaskOpen?.(entryId)
            }}
          />
          {(events.data ?? []).filter((e) => !p.owner && e.visibility === 'shared' && e.state === 'pending').map((e) => (
            <article key={e.id} className="cs-note stack-xs">
              <strong>{e.supersedes_event_id ? '일정 변경 제안' : '고객 확인 대기'} · {e.title}</strong>
              <EventProposalDetails event={e} />
              <div><button type="button" className="btn btn-secondary" onClick={() => openEvent(e)}>제안 확인</button></div>
            </article>
          ))}
          {p.owner && (events.data ?? []).some((e) => e.state === 'declined' || e.state === 'cancelled') && (
            <details><summary>거절·취소된 일정 이력</summary>{events.data?.filter((e) => e.state === 'declined' || e.state === 'cancelled').map((e) => <p key={e.id}>{e.title} · {new Date(e.starts_at).toLocaleString('ko-KR')} · {e.state === 'declined' ? '거절' : '취소'}</p>)}</details>
          )}
          {addingDate && p.owner && (
            <Dialog open guardUnsaved title={revisionOf ? '프로젝트 일정 변경 제안' : '프로젝트 일정 추가'} onClose={() => { setAddingDate(null); setRevisionOf(null) }}>
              <ActionForm title={revisionOf ? '고객에게 새 일정 확인 요청' : '프로젝트에 연결할 일정'} label={revisionOf ? '변경 제안 보내기' : '일정 저장'} onSubmit={async (d) => {
                const date = str(d, 'date')
                const startsAt = new Date(`${date}T${str(d, 'start_time')}:00+09:00`)
                const endsAt = new Date(`${date}T${str(d, 'end_time')}:00+09:00`)
                await saveProjectEvent(id, {
                  title: str(d, 'title'),
                  notes: str(d, 'notes'),
                  starts_at: startsAt.toISOString(),
                  ends_at: endsAt.toISOString(),
                  source_task_id: str(d, 'source_task_id') || null,
                  ...calendarLinks(d),
                }, revisionOf?.id)
                await qc.invalidateQueries({ queryKey: projectCalendarKey })
                setMonth(date.slice(0, 7))
                setAddingDate(null)
                setRevisionOf(null)
              }}>
                <p className="field-hint">{revisionOf ? `기존 확정 일정 ${new Date(revisionOf.starts_at).toLocaleString('ko-KR')}은 고객이 새 제안을 수락할 때까지 유지됩니다.` : `${p.name} 프로젝트에 저장됩니다. 고객 공유는 고객의 확인을 거쳐 확정됩니다.`}</p>
                <Input label="일정 제목" name="title" value={revisionOf?.title} required />
                <Input label="날짜" name="date" type="date" value={addingDate} required />
                <Input label="시작" name="start_time" type="time" value={revisionOf ? new Date(revisionOf.starts_at).toLocaleTimeString('sv-SE', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }) : '10:00'} required />
                <Input label="종료" name="end_time" type="time" value={revisionOf ? new Date(revisionOf.ends_at).toLocaleTimeString('sv-SE', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }) : '11:00'} required />
                <ProjectCalendarFields
                  projectId={id}
                  revision={revisionOf}
                  clientName={events.data?.[0]?.client_name ?? '연결된 고객'}
                  taskOptions={p.tasks.map((task) => [
                    task.id,
                    `${task.title}${task.due_date ? ` · 마감 ${task.due_date}` : ''}${task.client_visible || task.due_date ? '' : ' · 내부 작업'}`,
                  ])}
                />
                <p className="field-hint">내부 작업은 공유 일정에 연결할 수 없습니다.</p>
                <Area label="메모" name="notes" value={revisionOf?.notes} />
              </ActionForm>
            </Dialog>
          )}
          {selectedEvent && (
            <Dialog open title="프로젝트 일정" onClose={() => { if (!decision.isPending) setSelectedEvent(null) }}>
              <h3>{selectedEvent.title}</h3>
              {selectedEvent.state === 'pending' && selectedEvent.visibility === 'shared'
                ? <EventProposalDetails event={selectedEvent} />
                : <>
                  <p>{eventRange(selectedEvent.starts_at, selectedEvent.ends_at)} (한국 시간)</p>
                  {selectedEvent.source_task_title && <p>연결 작업 · {selectedEvent.source_task_title} · 현재 기한 {selectedEvent.source_task_due_date ?? '미정'}</p>}
                  {selectedEvent.source_obligation_title && <p>연결 계약 항목 · {selectedEvent.source_obligation_title} · 현재 기한 {selectedEvent.source_obligation_due_date ?? '미정'}</p>}
                </>}
              <p>{selectedEvent.notes || '메모 없음'}</p>
              <p>{selectedEvent.visibility === 'private' ? '나만 보기' : `고객 공유 · ${selectedEvent.state === 'pending' ? '확인 대기' : selectedEvent.state === 'accepted' ? '확정' : selectedEvent.state === 'cancelled' ? '취소' : '거절'}`}</p>
              {selectedEvent.state === 'pending' && selectedEvent.supersedes_event_id && (
                <p>기존 확정 일정을 바꾸는 제안입니다. 수락 전까지 기존 일정이 유지됩니다.</p>
              )}
              {p.owner && p.status !== 'archived' && selectedEvent.state === 'accepted' && selectedEvent.visibility === 'shared' && <button type="button" className="btn btn-secondary" onClick={() => { setRevisionOf(selectedEvent); setAddingDate(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date(selectedEvent.starts_at))); setSelectedEvent(null) }}>변경 제안</button>}
              {p.owner && selectedEvent.state === 'pending' && <button type="button" className="btn btn-secondary" onClick={async () => { try { await api('POST', `/projects/${id}/calendar-events/${selectedEvent.id}/cancel`); await qc.invalidateQueries({ queryKey: projectCalendarKey }); setSelectedEvent(null) } catch (error) { setDecisionError(error) } }}>제안 취소</button>}
              <ErrorNotice error={decision.error ?? decisionError} />
              {!p.owner && selectedEvent.visibility === 'shared' && selectedEvent.state === 'pending' && p.status !== 'archived' && p.can_approve && (
                <div className="cs-actions" aria-busy={decision.isPending}>
                  <button type="button" className="btn btn-primary" disabled={decision.isPending} onClick={() => {
                    decision.mutate({ eventId: selectedEvent.id, decision: 'accepted' }, { onSuccess: () => setSelectedEvent(null) })
                  }}>일정 수락</button>
                  <button type="button" className="btn btn-secondary" disabled={decision.isPending} onClick={() => {
                    decision.mutate({ eventId: selectedEvent.id, decision: 'declined' }, { onSuccess: () => setSelectedEvent(null) })
                  }}>거절</button>
                </div>
              )}
            </Dialog>
          )}
          {p.tasks.map((t) => (
            <div className="cs-task" key={t.id}>
              <div>
                <State value={t.status} />
                <strong>
                  {p.owner && onTaskOpen ? (
                    <button type="button" className="btn btn-secondary" onClick={() => onTaskOpen(t.id)}>
                      {t.title}
                    </button>
                  ) : (
                    t.title
                  )}
                </strong>
                {p.owner && !t.client_visible && <small>프리랜서 내부 작업</small>}
                <small>{t.due_date ? `${t.due_date}까지` : '기한 없음'}</small>
                {t.depends_on_task_id && <small>선행 작업: {p.tasks.find((item) => item.id === t.depends_on_task_id)?.title ?? '내부 작업'}</small>}
              </div>
              {p.can_write && t.label === '고객 자료' && t.status !== 'done' && (
                <ActionForm
                  title={`${t.title} 완료`}
                  label="자료 제공 완료"
                  onSubmit={() => cs('POST', `/projects/${p.id}/tasks/${t.id}/complete`)}
                >
                  {null}
                </ActionForm>
              )}
            </div>
          ))}
          {!p.tasks.length && <p>공유된 일정이 없습니다.</p>}
        </section>
      )}
      {tab === 'deliveries' && (
        <>
          {!p.owner && <ClientDraftBoard projectId={p.id} canApprove={p.can_approve} />}
          {!p.deliveries.length && (
            <div className="cs-empty">
              <h3>전달된 결과물이 없습니다</h3>
              <p>프리랜서가 제출한 결과물이 이곳에 표시됩니다.</p>
            </div>
          )}
          {[...p.deliveries].reverse().map((d) => (
            <section className="cs-card" key={d.id}>
              <div className="cs-section-head">
                <div>
                  <h3>
                    {d.title} · v{d.seq}
                    {!d.current && ' · 이전 버전'}
                  </h3>
                  <State value={d.state} />
                  <p>
                    제출 {new Date(d.created_at).toLocaleString('ko-KR')} · 검수 {d.due_date ?? '기한 미정'}
                  </p>
                </div>
              </div>
              <p className="cs-pre">{d.payload.note}</p>
              {!!d.payload.tasks?.length && <div className="stack-sm">
                <h4>이 버전에 포함된 작업</h4>
                <ul className="cs-files">{d.payload.tasks.map((task) => <li key={task.id}>
                  {task.title} · 제출 시 {task.status === 'done' ? '완료' : task.status === 'doing' ? '진행 중' : '예정'}
                  {task.due_date && ` · ${task.due_date} 마감`}
                </li>)}</ul>
              </div>}
              <ul className="cs-files">
                {d.payload.attachments.map((a) => {
                  const fileUrl = `/api/v1/client-service/projects/${p.id}/attachments/${a.id}/file`
                  return (
                    <li key={a.id}>
                      <AttachmentPhotoLink attachment={a} caption={'memo' in a && typeof a.memo === 'string' ? a.memo : undefined} fileUrl={fileUrl} previewUrl={`${fileUrl}?preview=true`}>
                        {a.url ? (
                          <a href={a.url} target="_blank" rel="noopener noreferrer">{a.title} ↗</a>
                        ) : a.has_file ? (
                          <a href={fileUrl}>{a.title} 다운로드</a>
                        ) : (
                          a.title
                        )}
                      </AttachmentPhotoLink>
                    </li>
                  )
                })}
              </ul>
              {!!d.payload.professional_records?.length && <div className="stack-sm">
                <h4>이 버전에 포함된 업무 기록</h4>
                {d.payload.professional_records.map((record) => <div className="cs-card" key={record.id}>
                  <strong>{record.kind === 'developer_preview' ? '개발 미리보기' : '요구사항'} · {record.title} (v{record.revision})</strong>
                  {record.payload.target_screen && <p>대상 화면: {record.payload.target_screen}</p>}
                  {record.payload.acceptance && <p>완료 기준: {record.payload.acceptance}</p>}
                  {record.payload.release_notes && <p className="cs-pre">변경 내용: {record.payload.release_notes}</p>}
                  {record.kind === 'developer_preview' && record.payload.preview_url?.startsWith('https://') && <>
                    <p><a href={record.payload.preview_url} target="_blank" rel="noopener noreferrer">테스트 경로 열기 ↗</a></p>
                    {record.payload.platform === 'web' && <details className="stack-sm"><summary>이 화면에서 웹 미리보기</summary><p className="field-hint">표시되지 않거나 로그인이 필요하면 테스트 경로를 새 탭에서 열어 주세요.</p><iframe title={`${record.title} 웹 미리보기`} src={record.payload.preview_url} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" loading="lazy" className="developer-preview-frame" /></details>}
                  </>}
                  {record.payload.access_instructions && <p className="cs-pre">이용 안내: {record.payload.access_instructions}</p>}
                </div>)}
              </div>}
              <div className="cs-messages">
                {d.events.map((e) => (
                  <div key={e.id}>
                    <strong>
                      {e.actor_name} · {e.workspace_name}
                    </strong>
                    <small>{new Date(e.created_at).toLocaleString('ko-KR')}</small>
                    <State value={e.kind} />
                    {e.body && <p className="cs-pre">{e.body}</p>}
                    {(e.target_screen || e.target_page || e.target_seconds != null || e.device || e.browser) && <p className="field-hint">{[e.target_screen && `화면 ${e.target_screen}`, e.target_page && `PDF ${e.target_page}페이지`, e.target_seconds != null && `영상 ${e.target_seconds}초`, e.device && `기기 ${e.device}`, e.browser && `브라우저 ${e.browser}`].filter(Boolean).join(' · ')}</p>}
                    {e.attachment_id && <a href={`/api/v1/client-service/projects/${p.id}/attachments/${e.attachment_id}/file`}>의견 첨부 다운로드</a>}
                    {p.owner && (e.kind === 'comment' || e.kind === 'changes') && (
                      <ReviewClassifyControls
                        projectId={p.id}
                        eventId={e.id}
                        defaultTitle={(e.body || '검수 피드백 처리').slice(0, 80)}
                      />
                    )}
                  </div>
                ))}
              </div>
              {p.can_write && (
                <ActionForm
                  title={`v${d.seq} 의견 남기기`}
                  label="의견 남기기"
                  onSubmit={(data) =>
                    cs('POST', `/versions/${d.id}/reviews`, {
                      kind: 'comment',
                      body: str(data, 'body'),
                      target_screen: str(data, 'target_screen') || null,
                      target_page: str(data, 'target_page') ? Number(str(data, 'target_page')) : null,
                      target_seconds: str(data, 'target_seconds') ? Number(str(data, 'target_seconds')) : null,
                      device: str(data, 'device') || null,
                      browser: str(data, 'browser') || null,
                      attachment_id: str(data, 'attachment_id') || null,
                    })
                  }
                >
                  <Area label="의견 (수정 횟수 차감 없음)" name="body" required />
                  <Input label="대상 화면·경로" name="target_screen" />
                  <Input label="PDF 페이지" name="target_page" type="number" min="1" max="10000" />
                  <Input label="영상 시점 (초)" name="target_seconds" type="number" min="0" max="86400" />
                  <Input label="기기·운영체제" name="device" />
                  <Input label="브라우저" name="browser" />
                  <Select label="의견 대상 파일" name="attachment_id" options={[["", "파일 없음"], ...d.payload.attachments.map((file) => [file.id, file.title] as [string, string]), ...reviewAttachments.filter((file) => !d.payload.attachments.some((attachment) => attachment.id === file.id)).map((file) => [file.id, file.title] as [string, string])]} />
                </ActionForm>
              )}
              {p.can_write && !p.owner && (
                <ActionForm
                  title={`v${d.seq} 열람 확인`}
                  label="확인했어요"
                  onSubmit={() => cs('POST', `/versions/${d.id}/reviews`, { kind: 'seen' })}
                >
                  {null}
                </ActionForm>
              )}
              {(p.can_review ?? p.can_approve) && d.current && d.state === 'pending' && (
                <div className="cs-review-actions">
                  <ActionForm
                    title="취합된 수정 요청"
                    label="수정 요청 보내기"
                    onSubmit={async (data) => {
                      const res = await cs('POST', `/versions/${d.id}/reviews`, {
                        kind: 'changes',
                        body: str(data, 'body'),
                        target_screen: str(data, 'target_screen') || null,
                        target_page: str(data, 'target_page') ? Number(str(data, 'target_page')) : null,
                        target_seconds: str(data, 'target_seconds') ? Number(str(data, 'target_seconds')) : null,
                        device: str(data, 'device') || null,
                        browser: str(data, 'browser') || null,
                        attachment_id: str(data, 'attachment_id') || null,
                      })
                      void qc.invalidateQueries({ queryKey: ['deal-engine', p.id] })
                      return res
                    }}
                  >
                    <Area label="팀 의견을 취합한 수정 사항" name="body" required />
                    <Input label="대상 화면·경로" name="target_screen" />
                    <Input label="PDF 페이지" name="target_page" type="number" min="1" max="10000" />
                    <Input label="영상 시점 (초)" name="target_seconds" type="number" min="0" max="86400" />
                    <Input label="기기·운영체제" name="device" />
                    <Input label="브라우저" name="browser" />
                    <Select label="의견 대상 파일" name="attachment_id" options={[["", "파일 없음"], ...d.payload.attachments.map((file) => [file.id, file.title] as [string, string]), ...reviewAttachments.filter((file) => !d.payload.attachments.some((attachment) => attachment.id === file.id)).map((file) => [file.id, file.title] as [string, string])]} />
                  </ActionForm>
                  <ActionForm
                    title="최종 승인"
                    label={`v${d.seq} 승인`}
                    onSubmit={async (data) => {
                      if (!data.has('confirm')) return
                      await cs('POST', `/versions/${d.id}/reviews`, {
                        kind: 'approved',
                      })
                      void qc.invalidateQueries({ queryKey: ['deal-engine', p.id] })
                    }}
                  >
                    <label className="checkbox">
                      <input type="checkbox" name="confirm" required />이 버전의 결과물을 확인했고 승인합니다.
                    </label>
                  </ActionForm>
                </div>
              )}
            </section>
          ))}
        </>
      )}
      {tab === 'conversation' && <ProjectConversation key={p.id} project={p} />}
      {tab === 'finance' && (
        <section className="cs-card">
          <h3>계약 기준과 청구 근거</h3>
          {!p.can_finance ? (
            <p>금액·계약 조건 열람 권한이 없습니다. 프로젝트 담당자에게 요청하세요.</p>
          ) : (
            <>
              <p>
                계약 기준 금액: <strong>{money(p.contract_amount)}</strong>
              </p>
              {p.agreement ? (
                <>
                  <h4>확정 견적 v{p.agreement.seq}</h4>
                  <QuoteDetails q={p.agreement.payload} />
                  <p>수락 {new Date(p.agreement.accepted_at).toLocaleString('ko-KR')}</p>
                </>
              ) : (
                <p>
                  기존 프로젝트의 계약 조건은 프리랜서와 확인해 주세요. 새 견적을 통해 확정한 조건은 이곳에
                  보존됩니다.
                </p>
              )}
              <h4>승인 기록</h4>
              {p.deliveries
                .filter((d) => d.state === 'approved')
                .map((d) => (
                  <p key={d.id}>
                    {d.title} v{d.seq} · {d.events.find((e) => e.kind === 'approved')?.actor_name} 승인
                  </p>
                ))}
              <h4>발행된 청구와 입금 기록</h4>
              {!p.invoices?.length && <p>발행된 청구서가 없습니다.</p>}
              {p.invoices?.map((invoice) => (
                <div className="cs-member" key={invoice.id}>
                  <strong>
                    {invoice.number} · {invoice.title}
                  </strong>
                  <p>
                    {invoice.status === 'cancelled'
                      ? '취소된 청구'
                      : `청구 ${money(invoice.total)} · 입금 ${money(invoice.paid_amount)} · 잔액 ${money(invoice.balance)}`}
                  </p>
                  <p>지급 기한 {invoice.due_date ?? '미정'}</p>
                  {p.owner && <Link to={`/invoices/${invoice.id}`}>청구 상세·입금 기록 관리</Link>}
                  {invoice.status === 'issued' && (
                    <a href={`/api/v1/client-service/projects/${p.id}/invoices/${invoice.id}/pdf`} target="_blank" rel="noopener noreferrer">
                      청구서 PDF 보기
                    </a>
                  )}
                </div>
              ))}
              {p.extra_quotes.map((q) => (
                <div className="cs-member" key={q.id}>
                  <h4>
                    {q.title} · {money(q.amount)}
                  </h4>
                  <p>{q.description}</p>
                  <p>{q.accepted ? '클라이언트 수락 기록 있음' : '수락 대기'}</p>
                  {(p.can_terms ?? p.can_approve) && !q.accepted && (
                    <div style={{ marginTop: 8 }}>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        onClick={() => {
                          setQuoteError(null)
                          setConfirmQuote({ id: q.id, title: q.title, amount: q.amount })
                        }}
                      >
                        추가 견적 수락
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </section>
      )}
      {tab === 'finance' && <ChangeProposalsCard projectId={id} />}
      {tab === 'members' && <ProjectMembers p={p} />}
      <ConfirmDialog
        open={Boolean(confirmQuote)}
        pending={acceptingQuote}
        confirmDisabled={!canConfirmQuote}
        error={<ErrorNotice error={quoteError} />}
        title="추가 견적을 수락할까요?"
        message={`${confirmQuote?.title ?? ''} (${confirmQuote ? money(confirmQuote.amount) : ''}) 조건으로 추가 견적을 수락합니다.`}
        confirmLabel="수락하기"
        onClose={() => { if (!acceptingQuoteRef.current) setConfirmQuote(null) }}
        onConfirm={async () => {
          if (!confirmQuote || !canConfirmQuote || acceptingQuoteRef.current) return
          acceptingQuoteRef.current = true
          setAcceptingQuote(true)
          setQuoteError(null)
          try {
            await cs('POST', `/extra-quotes/${confirmQuote.id}/accept`)
            await result.refetch()
            showToast('추가 견적을 수락했어요.')
            setConfirmQuote(null)
          } catch (error) {
            setQuoteError(error)
            if (error instanceof ApiError && error.status === 409) await result.refetch()
          } finally {
            acceptingQuoteRef.current = false
            setAcceptingQuote(false)
          }
        }}
      />
    </div>
  )
}
function ProjectMembers({ p }: { p: ClientProject }) {
  const grants = useCS<Grant[]>(`/projects/${p.id}/members`)
  const team = useCS<Member[]>(`/workspaces/${p.workspace_id}/members`, !!p.workspace_id && p.can_manage)
  const [selectedId, setSelectedId] = useState('')
  const [revokeTarget, setRevokeTarget] = useState<Grant | null>(null)
  const [revoking, setRevoking] = useState(false)
  const teamMembers = team.data ?? []
  const selected = teamMembers.find((m) => m.id === selectedId) ?? teamMembers[0]
  const grant = grants.data?.find((g) => g.id === selected?.id)
  return (
    <section className="cs-card">
      <h3>프로젝트 참여자</h3>
      <p>참여자로 지정된 팀원만 이 프로젝트를 볼 수 있습니다.</p>
      <ErrorNotice error={grants.error} />
      {grants.data?.map((g) => (
        <div className="cs-member" key={g.id}>
          <strong>{g.name}</strong>
          <div className="de-flags">
            {([
              ['검수', g.can_review ?? g.approver],
              ['조건 합의', g.can_terms ?? g.approver],
              ['재무', g.can_finance],
              ['최종 승인', g.approver],
            ] as const)
              .filter(([, allowed]) => Boolean(allowed))
              .map(([label]) => (
                <span key={label} className="de-pill de-pill-ok">
                  {label}
                </span>
              ))}
          </div>
          {p.can_manage && (
            <div style={{ marginTop: 8 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setRevokeTarget(g)}
              >
                프로젝트에서 제외
              </button>
            </div>
          )}
        </div>
      ))}
      {p.can_manage && p.workspace_id && <ErrorNotice error={team.error} />}
      {p.can_manage && p.workspace_id && grants.data && selected && (
        <ActionForm
          title="참여자 추가·권한 변경"
          onSubmit={(d) =>
            cs('POST', `/projects/${p.id}/members`, {
              user_id: str(d, 'user_id'),
              can_review: d.has('can_review'),
              can_terms: d.has('can_terms'),
              can_finance: d.has('can_finance'),
              approver: d.has('approver'),
            })
          }
        >
          <div className="cs-field">
            <label htmlFor="grant-team-member">팀원</label>
            <CustomSelect id="grant-team-member" triggerClassName="input" aria-label="팀원" name="user_id" value={selected.id} onChange={(e) => setSelectedId(e.target.value)}>
              {teamMembers.map((m) => <option key={m.id} value={m.id}>{m.name} · {roles.find((r) => r[0] === m.role)?.[1] ?? m.role}</option>)}
            </CustomSelect>
          </div>
          <div className="stack-xs" key={JSON.stringify([selected.id, grant])}>
            <Check label="납품 검수 허용" name="can_review" checked={grant?.can_review ?? grant?.approver} />
            <Check label="조건 합의 허용" name="can_terms" checked={grant?.can_terms ?? grant?.approver} />
            <Check label="금액·계약 조건 열람 허용" name="can_finance" checked={grant?.can_finance} />
            <Check label="최종 승인자로 지정 (기존 승인자는 참여자로 유지)" name="approver" checked={grant?.approver} />
          </div>
        </ActionForm>
      )}
      {!p.workspace_id && <p>아직 클라이언트 작업 공간에 연결되지 않았습니다.</p>}
      {p.can_manage && p.workspace_id && <ProjectReviewInvitations key={p.id} projectId={p.id} />}
      <ConfirmDialog
        open={Boolean(revokeTarget)}
        danger
        pending={revoking}
        title="프로젝트에서 제외할까요?"
        message={`${revokeTarget?.name ?? ''} 님의 이 프로젝트와 파일 접근 권한을 해제합니다. 팀 소속은 그대로 유지됩니다.`}
        confirmLabel="제외하기"
        onClose={() => setRevokeTarget(null)}
        onConfirm={async () => {
          if (!revokeTarget) return
          setRevoking(true)
          try {
            await cs('DELETE', `/projects/${p.id}/members/${revokeTarget.id}`)
            await grants.refetch()
            showToast(`${revokeTarget.name} 님을 프로젝트에서 제외했어요.`, { tone: 'info' })
            setRevokeTarget(null)
          } finally {
            setRevoking(false)
          }
        }}
      />
    </section>
  )
}

const commentOnlyScope = '의견 작성만'
const reviewScope = '의견 작성 + 납품 검수(승인/수정 요청)'

function ProjectReviewInvitations({ projectId }: { projectId: string }) {
  const path = `/projects/${projectId}/review-invitations`
  const invitations = useCS<Invitation[]>(path)
  const [share, setShare] = useState<{ id: string; url: string } | null>(null)
  const [copyStatus, setCopyStatus] = useState('')
  const now = Date.now()

  return (
    <section className="cs-review-invitations" aria-label="프로젝트 검수 참여 초대">
      <ActionForm
        title="프로젝트 검수 참여 초대"
        label="검수 참여 초대 링크 만들기"
        onSubmit={async (data) => {
          const invitation = await cs<Invitation & { token: string }>('POST', path, {
            email: str(data, 'email'),
            can_review: str(data, 'can_review') === 'true',
          })
          setCopyStatus('')
          setShare({
            id: invitation.id,
            url: `${window.location.origin}/client/invite?token=${encodeURIComponent(invitation.token)}`,
          })
        }}
      >
        <p className="cs-note">
          이 프로젝트의 의견·검수에만 참여할 수 있습니다.
        </p>
        <Input label="초대할 이메일" name="email" type="email" required />
        <Select label="참여 범위" name="can_review" options={[['false', commentOnlyScope], ['true', reviewScope]]} />
      </ActionForm>
      {share && (
        <>
          <label className="cs-field">
            <span>검수 참여 초대 링크</span>
            <input className="input" readOnly value={share.url} onFocus={(event) => event.target.select()} />
          </label>
          <div className="cs-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={async () => {
                const copied = await copyTextToClipboard(share.url)
                setCopyStatus(copied
                  ? '초대 링크를 복사했습니다.'
                  : '자동으로 복사할 수 없습니다. 링크를 선택해 직접 복사해 주세요.')
              }}
            >
              링크 복사
            </button>
            <span role="status">{copyStatus}</span>
          </div>
        </>
      )}
      <h4>검수 참여 초대 목록</h4>
      {invitations.isPending && <p role="status">검수 참여 초대를 불러오는 중…</p>}
      <ErrorNotice error={invitations.error} />
      {invitations.data?.length === 0 && <p>발급한 검수 참여 초대가 없습니다.</p>}
      {invitations.data?.map((invitation) => {
        const status = invitation.revoked_at
          ? '취소됨'
          : invitation.used_at
            ? '수락됨'
            : Date.parse(invitation.expires_at) <= now
              ? '만료됨'
              : '수락 대기'
        return (
          <div className="cs-member" key={invitation.id}>
            <strong>{invitation.email}</strong>
            <p>{invitation.grant_can_review ? reviewScope : commentOnlyScope} · {status}</p>
            {status === '수락 대기' && (
              <ActionForm
                title={`${invitation.email} 검수 참여 초대 취소`}
                showTitle={false}
                label="초대 취소"
                onSubmit={async () => {
                  await cs('DELETE', `/invitations/${invitation.id}`)
                  setShare((current) => current?.id === invitation.id ? null : current)
                }}
              >
                {null}
              </ActionForm>
            )}
          </div>
        )
      })}
    </section>
  )
}

export function FreelancerProjectTools({
  id,
  section,
}: {
  id: string
  section: 'members' | 'schedule' | 'deliveries'
}) {
  const p = useCS<ClientProject>(`/projects/${id}`)
  const [invite, setInvite] = useState('')
  if (p.isPending) return <p role="status">클라이언트 연결을 불러오는 중…</p>
  if (p.error || !p.data) return <ErrorNotice error={p.error} />
  const data = p.data
  if (section === 'deliveries') return <DeliveryRequest project={data} />
  return (
    <section className="cs-card">
      <h2>
        {section === 'members' ? '클라이언트 연결' : '작업 공개 범위'}
      </h2>
      <p>
        {section === 'members'
          ? '클라이언트 작업 공간 연결을 수락한 담당자와 이 프로젝트에서 함께 작업합니다.'
          : '마감일이 있는 일정은 공유됩니다. 기한 없는 내부 작업은 선택한 항목만 공개됩니다.'}
      </p>
      {section === 'members' && !data.workspace_id && (
        <>
          <ActionForm
            title="기존 프로젝트를 클라이언트와 연결"
            label="연결 초대 링크 만들기"
            onSubmit={async (d) => {
              const i = await cs<Invitation>('POST', `/projects/${id}/connection-invitations`, {
                email: str(d, 'email'),
              })
              setInvite(`${location.origin}/client/invite?token=${encodeURIComponent(i.token!)}`)
            }}
          >
            <Input label="클라이언트 담당자 이메일" name="email" type="email" required />
            <p className="field-hint">
              담당자가 작업 공간을 선택해 수락하면 연결됩니다.
            </p>
          </ActionForm>
          {invite && (
            <label className="cs-field">
              <span>연결 초대 링크</span>
              <input className="input" readOnly value={invite} onFocus={(e) => e.target.select()} />
            </label>
          )}
        </>
      )}
      {section === 'members' && data.workspace_id && (
        <p className="cs-note">
          연결된 클라이언트: <strong>{data.workspace_name ?? '클라이언트 작업 공간'}</strong>
        </p>
      )}
      {section === 'schedule' && (
        <details>
          <summary>기한 없는 작업 추가 공개</summary>
          <ActionForm
            title="캘린더 외에 추가 공개할 작업"
            label="추가 공개 작업 저장"
            onSubmit={(d) =>
              cs('PUT', `/projects/${id}/published-tasks`, {
                task_ids: d.getAll('tasks'),
              })
            }
          >
            {data.tasks
              .filter((t) => !t.due_date)
              .map((t) => (
                <Check
                  key={t.id}
                  name="tasks"
                  value={t.id}
                  label={t.title}
                  checked={t.client_visible}
                />
              ))}
            <p className="field-hint">
              마감일이 없는 작업 중 고객에게 공개할 항목을 선택하세요.
            </p>
          </ActionForm>
        </details>
      )}
    </section>
  )
}

function DeliveryRequest({ project }: { project: ClientProject }) {
  const id = project.id
  const qc = useQueryClient()
  const engine = useDealEngine(id)
  const attachments = useAttachments(id, 'deliverable')
  const actions = useAttachmentActions(id)
  const records = useCS<{ records: { id: string; kind: string; title: string; revision: number }[] }>(
    `/projects/${id}/professional-records`,
  )
  const [selected, setSelected] = useState<string[]>([])
  const [deliveryId, setDeliveryId] = useState('')
  const [url, setUrl] = useState('')
  const urlId = useId()
  const file = useRef<HTMLInputElement>(null)
  const currentDeliveries = project.deliveries.filter((delivery) => delivery.current)
  const obligations = (engine.data?.obligations ?? []).filter((obligation) => obligation.kind !== 'material')
  const reviewRecords = records.data?.records.filter(
    (record) => record.kind === 'requirement' || record.kind === 'developer_preview',
  ) ?? []
  const chosen = (attachments.data ?? []).filter((item) => selected.includes(item.id))
  const adding = actions.addFile.isPending || actions.addLink.isPending
  const selectedCount = chosen.length
  const link = url.trim()
  const canAddLink = /^https?:\/\/[^/\s]/i.test(link)

  const selectAdded = (item: Attachment) => setSelected((items) => [...items, item.id])

  function addFile(input: HTMLInputElement) {
    const picked = input.files?.[0]
    if (!picked || adding) return
    actions.addLink.reset()
    const form = new FormData()
    form.append('file', picked)
    form.append('kind', 'deliverable')
    actions.addFile.mutate(form, { onSuccess: selectAdded })
    input.value = ''
  }

  function addLink() {
    if (adding || !canAddLink) return
    actions.addFile.reset()
    actions.addLink.mutate(
      { title: link.slice(0, 200), url: link, kind: 'deliverable' },
      { onSuccess: (item) => { selectAdded(item); setUrl('') } },
    )
  }

  return (
    <section className="cs-card">
      <h2>검수 요청</h2>
      <p>보낼 결과물을 고르면 고객이 확인하고 승인하거나 수정을 요청할 수 있어요.</p>
      {!project.workspace_id && <p className="field-hint">고객이 검수하려면 참여자 탭에서 고객을 연결해 주세요.</p>}
      <ActionForm
        title="검수 요청"
        showTitle={false}
        label="검수 요청 보내기"
        submitDisabled={adding || selectedCount === 0 || selectedCount > 30 || Boolean(link)}
        successLabel="검수 요청을 등록했어요. 아래에서 요청 내역을 확인할 수 있어요."
        onSubmit={async (data) => {
          const first = chosen[0]
          if (!first) throw new Error('보낼 결과물을 하나 이상 골라 주세요.')
          const attachmentIds = chosen.map((attachment) => attachment.id)
          await cs('POST', `/projects/${id}/deliveries`, {
            title: currentDeliveries.find((delivery) => delivery.delivery_id === deliveryId)?.title
              ?? (str(data, 'title') || first.title),
            note: str(data, 'note'),
            attachment_ids: attachmentIds,
            professional_record_ids: data.getAll('professional_records'),
            task_ids: data.getAll('tasks'),
            due_date: str(data, 'due_date') || null,
            delivery_id: deliveryId || null,
            obligation_id: str(data, 'obligation_id') || null,
          })
          setSelected((items) => items.filter((item) => !attachmentIds.includes(item)))
          void qc.invalidateQueries({ queryKey: ['deal-engine', id] })
        }}
      >
        {currentDeliveries.length > 0 && (
          <SelectField
            label="결과물 묶음"
            value={deliveryId}
            onChange={(event) => setDeliveryId(event.target.value)}
            options={[
              { value: '', label: '새 결과물' },
              ...currentDeliveries.map((delivery) => ({ value: delivery.delivery_id, label: `${delivery.title} · 다음 버전` })),
            ]}
          />
        )}
        <fieldset className="stack-sm">
          <legend>보낼 결과물</legend>
          <p className="field-hint">공유 링크를 켜 둔 프로젝트에서는 추가한 자료를 링크에서도 바로 볼 수 있어요.</p>
          <div className="row">
            <input
              ref={file}
              type="file"
              hidden
              aria-label="검수에 추가할 파일"
              onChange={(event) => addFile(event.currentTarget)}
            />
            <button className="btn btn-secondary" type="button" disabled={adding} onClick={() => file.current?.click()}>
              {actions.addFile.isPending ? '파일 올리는 중…' : '파일 추가'}
            </button>
          </div>
          <div className="cs-field">
            <label htmlFor={urlId}>검수에 추가할 링크</label>
            <div className="inline-add">
              <input
                id={urlId}
                className="input"
                inputMode="url"
                placeholder="https://"
                value={url}
                onChange={(event) => setUrl(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing) {
                    event.preventDefault()
                    addLink()
                  }
                }}
              />
              <button type="button" className="btn btn-secondary" disabled={adding || !canAddLink} onClick={addLink}>
                {actions.addLink.isPending ? '링크 추가 중…' : '링크 추가'}
              </button>
            </div>
          </div>
          {link && <p className="field-hint">{canAddLink ? '보낼 자료에 넣으려면 링크 추가를 눌러 주세요.' : 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.'}</p>}
          <ErrorNotice error={actions.addFile.error ?? actions.addLink.error ?? attachments.error} />
          {(attachments.data ?? []).map((attachment) => (
            <label className="checkbox [overflow-wrap:anywhere]" key={attachment.id}>
              <input
                type="checkbox"
                checked={selected.includes(attachment.id)}
                onChange={(event) => {
                  const checked = event.target.checked
                  setSelected((items) => checked ? [...items, attachment.id] : items.filter((item) => item !== attachment.id))
                }}
              />
              {attachment.title}
            </label>
          ))}
          <p className="field-hint" role="status">
            {selectedCount === 0 ? '파일이나 링크를 추가하거나, 기존 결과물을 골라 주세요.' : `선택한 자료 ${selectedCount}개`}
            {selectedCount > 30 && '. 한 번에 최대 30개를 보낼 수 있어요.'}
          </p>
        </fieldset>
        {!deliveryId && <Input label="검수 제목 (선택)" name="title" placeholder={chosen[0]?.title} hint="비워 두면 첫 번째 자료 이름을 써요." />}
        <Area label="고객에게 남길 설명 (선택)" name="note" />
        <Input label="검수 요청 기한 (선택)" name="due_date" type="date" />
        {obligations.length > 0 && (
          <>
            <Select
              label="이번 제출로 승인받을 계약 산출물"
              name="obligation_id"
              value={obligations.length === 1 ? obligations[0]?.id : undefined}
              options={[
                ['', '선택 안 함 (일반 납품)'],
                ...obligations.map((obligation): [string, string] => [
                  obligation.id,
                  `#${obligation.seq} ${obligation.title}${OBLIGATION_STATUS[obligation.status] ? ` (${OBLIGATION_STATUS[obligation.status]})` : ''}`,
                ]),
              ]}
            />
            <p className="field-hint">잔금에 고객 승인이 필요하면 해당 계약 결과물을 골라 주세요.</p>
          </>
        )}
        {reviewRecords.length > 0 && (
          <fieldset>
            <legend>함께 보여줄 요구사항·개발 미리보기</legend>
            {reviewRecords.map((record) => (
              <Check key={record.id} name="professional_records" value={record.id} label={`${record.title} · 기록 v${record.revision}`} />
            ))}
          </fieldset>
        )}
        {project.tasks.length > 0 && (
          <fieldset>
            <legend>함께 보여줄 작업</legend>
            <p className="field-hint">선택한 작업의 제목·상태·마감일만 고객에게 공개돼요.</p>
            {project.tasks.map((task) => <Check key={task.id} name="tasks" value={task.id} label={`${task.title} · ${task.status === 'done' ? '완료' : task.status === 'doing' ? '진행 중' : '예정'}`} />)}
          </fieldset>
        )}
        <p className="cs-note">보낸 자료는 검수 기록에 남아요. 파일을 바꾸려면 새 버전으로 보내 주세요.</p>
      </ActionForm>
    </section>
  )
}

export function SharedProjectStatus({
  id,
  onOpen,
}: {
  id: string
  onOpen: (section: 'members' | 'conversation' | 'deliveries') => void
}) {
  const result = useCS<ClientProject>(`/projects/${id}`)
  const p = result.data
  if (!p) return <ErrorNotice error={result.error} />
  const changes = p.deliveries.filter((d) => d.current && d.state === 'changes').length
  const pending = p.deliveries.filter((d) => d.current && d.state === 'pending').length
  const needsAttention =
    !p.workspace_id ||
    Boolean(p.pending_chat) ||
    (p.owner && p.open_requests > 0) ||
    (p.owner && changes > 0) ||
    (!p.owner && pending > 0)
  if (!needsAttention) return null
  return (
    <section className="cs-note cs-note-slim" aria-label="프로젝트 연결 상태">
      <div className="cs-note-slim-main">
        {!p.workspace_id ? (
          <>
            <span className="de-pill de-pill-warn">클라이언트 미연결</span>
            <span>담당자를 초대하면 자료·검수·대화를 한곳에서 이어갈 수 있어요.</span>
          </>
        ) : (
          <span className="de-pill de-pill-ok">클라이언트 연결됨 · {p.workspace_name}</span>
        )}
        {p.pending_chat && (
          <span>
            {p.pending_chat.can_respond ? '상대방이 실시간 대화를 요청했습니다' : '상대방의 채팅 수락 대기'} ·{' '}
            {p.pending_chat.topic}
          </span>
        )}
        {p.owner && p.open_requests > 0 && <span>미등록 요청 {p.open_requests}건</span>}
        {p.owner && changes > 0 && <span>수정 요청 {changes}건</span>}
        {!p.owner && pending > 0 && <span>검수 대기 결과물 {pending}건</span>}
      </div>
      <div className="cs-note-slim-actions">
        {!p.workspace_id && (
          <button type="button" className="btn btn-secondary" onClick={() => onOpen('members')}>
            클라이언트 연결하기
          </button>
        )}
        {p.pending_chat && (
          <button type="button" className="btn btn-secondary" onClick={() => onOpen('conversation')}>
            대화 요청 확인
          </button>
        )}
        {p.owner && p.open_requests > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => onOpen('conversation')}>
            요청 확인·작업 등록
          </button>
        )}
        {p.owner && changes > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => onOpen('deliveries')}>
            수정 내용 확인·새 버전 제출
          </button>
        )}
        {!p.owner && pending > 0 && (
          <button type="button" className="btn btn-secondary" onClick={() => onOpen('deliveries')}>
            결과물 확인
          </button>
        )}
      </div>
    </section>
  )
}
