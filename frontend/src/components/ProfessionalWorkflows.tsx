import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { cs, useCS, type ClientProject } from '../api/clientService'
import { ActionForm, ErrorNotice } from './ClientServiceUI'
import { TaskCalendar } from './TaskCalendar'
import { definitions, type Definition, type Field } from './professional/definitions'
import './professional/workflows.css'

type RecordItem = {
  id: string
  kind: string
  title: string
  payload: Record<string, string>
  revision: number
  state: string
  history: {
    revision: number
    title: string
    payload: Record<string, string>
    state: string
    actor_name: string
    action: string
    at: string
    note: string
  }[]
}
type Records = {
  can_write: boolean
  can_finance: boolean
  owner: boolean
  can_approve: boolean
  records: RecordItem[]
}
const states: Record<string, string> = {
  draft: '초안',
  submitted: '고객 확인 대기',
  accepted: '합의 완료',
  rejected: '보완 요청',
  received: '자료 수신 완료',
}
const actions: Record<string, string> = {
  create: '최초 작성',
  revise: '새 버전 작성',
  submit: '확인 요청',
  accept: '고객 승인',
  reject: '보완 요청',
  received: '자료 수신 확인',
}
const day = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const display = (value: string, type?: string) =>
  type === 'datetime-local' && value
    ? new Date(value).toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' })
    : value

export function ProfessionalWorkflows({ id }: { id: string }) {
  const result = useCS<Records>(`/projects/${id}/professional-records`)
  const project = useCS<ClientProject>(`/projects/${id}`)
  const conversation = useCS<{
    messages: { attachment: { id: string; title: string } | null }[]
  }>(`/projects/${id}/conversation`)
  const [params] = useSearchParams()
  const [kind, setKind] = useState(params.get('workflow') ?? 'education_brief')
  const [editing, setEditing] = useState<RecordItem | null>(null)
  const [month, setMonth] = useState(day().slice(0, 7))
  const data = result.data
  if (result.isPending || project.isPending) return <p role="status">직군별 업무를 불러오는 중…</p>
  if (!data || !project.data || result.error || project.error)
    return <ErrorNotice error={result.error ?? project.error ?? new Error('프로젝트를 찾을 수 없습니다.')} />
  const available = definitions.filter((d) => !d.finance || data.can_finance)
  const definition = available.find((d) => d.kind === kind) ?? available[0]!
  const records = data.records.filter((r) => r.kind === definition.kind)
  const accepted = data.records.filter((r) => r.kind === 'advisory' && r.state === 'accepted')
  const sum = (type: string, key: string) =>
    accepted
      .filter((r) => r.payload.entry_type === type)
      .reduce((total, r) => total + Number(r.payload[key] ?? 0), 0)
  return (
    <section className="professional-workflows" aria-label="교육·자문·기획 업무">
      <h3>교육·자문·기획 업무</h3>
      <p>
        이곳에 저장한 기록은 프로젝트 참여자와 공유됩니다. 금액을 포함한 기록은 금액 열람 권한이 필요합니다.
      </p>
      <nav className="cs-tabs" aria-label="직군별 업무 종류">
        {available.map((d) => (
          <button
            key={d.kind}
            type="button"
            aria-pressed={definition.kind === d.kind}
            className={definition.kind === d.kind ? 'active' : ''}
            onClick={() => {
              setKind(d.kind)
              setEditing(null)
            }}
          >
            {d.title}
          </button>
        ))}
      </nav>
      {definition.kind === 'lesson' && (
        <TaskCalendar
          month={month}
          onMonthChange={setMonth}
          today={day()}
          entryLabel="강의 회차"
          entries={records.map((r) => ({
            id: r.id,
            title: r.title,
            dueDate: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(
              new Date(r.payload.starts_at!),
            ),
            href: '#professional-' + r.id,
            subtitle: `${display(r.payload.starts_at!, 'datetime-local')} · ${r.payload.location} · ${states[r.state]}`,
          }))}
        />
      )}
      {definition.kind === 'advisory' && (
        <p role="status">
          합의된 제공량 {sum('allowance', 'sessions') + sum('extra', 'sessions')}회 ·{' '}
          {sum('allowance', 'minutes') + sum('extra', 'minutes')}분 / 확인된 수행 {sum('usage', 'sessions')}회
          · {sum('usage', 'minutes')}분 / 잔여{' '}
          {sum('allowance', 'sessions') + sum('extra', 'sessions') - sum('usage', 'sessions')}회 ·{' '}
          {sum('allowance', 'minutes') + sum('extra', 'minutes') - sum('usage', 'minutes')}분
        </p>
      )}
      {records.length === 0 && <p>아직 등록된 {definition.title} 기록이 없습니다.</p>}
      {records.map((record) => (
        <article key={record.id} className="professional-record" id={'professional-' + record.id}>
          <h4>{record.title}</h4>
          <p>
            버전 {record.revision} · {states[record.state]}
          </p>
          <dl>
            {definition.fields
              .filter((f) => record.payload[f.key])
              .map((f) => (
                <div key={f.key}>
                  <dt>{f.label}</dt>
                  <dd>
                    {f.options?.find(([v]) => v === record.payload[f.key])?.[1] ??
                      display(record.payload[f.key]!, f.type)}
                  </dd>
                </div>
              ))}
          </dl>
          {record.payload.task_id && <Link to={`/client/projects/${id}?tab=schedule`}>연결 작업 확인</Link>}
          {record.payload.delivery_id && (
            <Link to={`/client/projects/${id}?tab=deliveries`}>연결 결과물 검수</Link>
          )}
          {data.can_write && (
            <button className="btn btn-secondary" type="button" onClick={() => setEditing(record)}>
              새 버전으로 수정
            </button>
          )}
          {data.can_write && record.state === 'draft' && (
            <RecordAction id={id} record={record} action="submit" label="고객 확인 요청" />
          )}
          {data.can_approve && record.state === 'submitted' && (
            <>
              <RecordAction id={id} record={record} action="accept" label="이 버전 승인" />
              <RecordAction id={id} record={record} action="reject" label="보완 요청" />
            </>
          )}
          {data.owner && record.kind === 'data_request' && record.state === 'accepted' && (
            <RecordAction id={id} record={record} action="received" label="자료 수신 확인" />
          )}
          <details>
            <summary>작성·확인 이력 ({record.history.length})</summary>
            {record.history.map((h, index) => (
              <div key={index}>
                <p>
                  {actions[h.action]} · {h.actor_name} · {new Date(h.at).toLocaleString('ko-KR')} · 버전{' '}
                  {h.revision}
                </p>
                <p>{h.note}</p>
                <dl>
                  {Object.entries(h.payload).map(([k, v]) => (
                    <div key={k}>
                      <dt>{definition.fields.find((f) => f.key === k)?.label ?? k}</dt>
                      <dd>{v}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            ))}
          </details>
        </article>
      ))}
      {data.can_write && (
        <RecordEditor
          key={`${definition.kind}-${editing?.id ?? 'new'}-${editing?.revision ?? 0}`}
          id={id}
          definition={definition}
          record={editing}
          all={data.records}
          project={project.data}
          files={conversation.data?.messages.flatMap((m) => (m.attachment ? [m.attachment] : [])) ?? []}
          onSaved={() => setEditing(null)}
        />
      )}
      {editing && (
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
          새 기록 작성으로 돌아가기
        </button>
      )}
      <p>
        기록 승인은 해당 버전의 업무 합의로 남습니다. 교안 파일의 최종 승인은 결과물·검수에서 진행하세요. 일정
        변경과 추가 비용은 기록에 보관되며 실제 일정·청구에 반영할 때 별도로 확인하세요.
      </p>
    </section>
  )
}
function RecordAction({
  id,
  record,
  action,
  label,
}: {
  id: string
  record: RecordItem
  action: string
  label: string
}) {
  return (
    <ActionForm
      title={label}
      label={label}
      onSubmit={(f) =>
        cs('POST', `/projects/${id}/professional-records/${record.id}/actions`, {
          action,
          expected_revision: record.revision,
          note: String(f.get('note') ?? ''),
        })
      }
    >
      <label>
        확인 의견
        <textarea name="note" maxLength={2000} />
      </label>
    </ActionForm>
  )
}
function RecordEditor({
  id,
  definition,
  record,
  all,
  project,
  files,
  onSaved,
}: {
  id: string
  definition: Definition
  record: RecordItem | null
  all: RecordItem[]
  project: ClientProject
  files: { id: string; title: string }[]
  onSaved: () => void
}) {
  async function save(form: FormData) {
    const payload: Record<string, string> = {}
    for (const field of definition.fields) {
      const value = String(form.get(field.key) ?? '').trim()
      payload[field.key] = field.type === 'datetime-local' && value ? `${value}:00+09:00` : value
    }
    await cs(
      record ? 'PUT' : 'POST',
      `/projects/${id}/professional-records${record ? `/${record.id}` : ''}`,
      {
        kind: definition.kind,
        title: String(form.get('title')),
        payload,
        expected_revision: record?.revision ?? 0,
      },
    )
    onSaved()
  }
  return (
    <ActionForm
      title={record ? `${definition.title} 새 버전 작성` : `${definition.title} 추가`}
      onSubmit={save}
      label="초안 저장"
    >
      <label>
        제목 (필수)
        <input name="title" required maxLength={200} defaultValue={record?.title ?? ''} />
      </label>
      {definition.fields.map((field) => (
        <WorkflowField
          key={field.key}
          field={field}
          value={record?.payload[field.key] ?? ''}
          all={all}
          project={project}
          files={files}
        />
      ))}
    </ActionForm>
  )
}
function WorkflowField({
  field,
  value,
  all,
  project,
  files,
}: {
  field: Field
  value: string
  all: RecordItem[]
  project: ClientProject
  files: { id: string; title: string }[]
}) {
  const { key, label, type, optional } = field
  let choices = field.options
  if (key === 'attachment_id') choices = files.map((f) => [f.id, f.title])
  if (key === 'lesson_id') choices = all.filter((r) => r.kind === 'lesson').map((r) => [r.id, r.title])
  if (key === 'related_id')
    choices = all.filter((r) => ['scope', 'requirement'].includes(r.kind)).map((r) => [r.id, r.title])
  if (key === 'task_id') choices = project.tasks.map((t) => [t.id, t.title])
  if (key === 'delivery_id')
    choices = project.deliveries.filter((d) => d.current).map((d) => [d.delivery_id, d.title])
  return (
    <label>
      {label}
      {optional ? ' (선택)' : ' (필수)'}
      {choices ? (
        <select name={key} required={!optional} defaultValue={value}>
          <option value="">선택하세요</option>
          {choices.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </select>
      ) : type ? (
        <input
          name={key}
          type={type}
          required={!optional}
          min={type === 'number' ? 0 : undefined}
          step={type === 'number' ? 1 : undefined}
          defaultValue={type === 'datetime-local' && value ? value.slice(0, 16) : value}
        />
      ) : (
        <textarea name={key} required={!optional} maxLength={10000} defaultValue={value} />
      )}
    </label>
  )
}
