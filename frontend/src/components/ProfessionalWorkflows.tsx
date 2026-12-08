import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router'
import { CustomSelect } from '@/components/ui/custom-select'
import { cs, useCS, type ClientProject } from '../api/clientService'
import { useDealEngine, type ObligationItem } from '../api/dealEngine'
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
  enabled_features: string[]
  default_features: string[]
  settings_revision: number
  can_configure: boolean

  can_write: boolean
  can_finance: boolean
  owner: boolean
  can_approve: boolean
  can_review?: boolean
  records: RecordItem[]
}
const FACT_VERIFY_KINDS = new Set(['interpreter_session', 'delivery_log', 'advisory', 'handover'])
const states: Record<string, string> = {
  draft: '초안',
  submitted: '고객 확인 대기',
  verified: '진행 확인 완료',
  accepted: '합의 완료',
  rejected: '보완 요청',
  received: '자료 수신 완료',
}
const stateBadgeClass: Record<string, string> = {
  draft: 'badge badge-gray',
  submitted: 'badge badge-amber',
  verified: 'badge badge-info',
  accepted: 'badge badge-green',
  rejected: 'badge badge-red',
  received: 'badge badge-green',
}
const actions: Record<string, string> = {
  create: '최초 작성',
  revise: '새 버전 작성',
  submit: '확인 요청',
  verify_fact: '현장·진행 확인',
  accept: '고객 승인',
  reject: '보완 요청',
  received: '자료 수신 확인',
}
const day = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul' }).format(new Date())
const DELIVERY_MODES: Record<string, string[]> = { web: ['web_url', 'design_link'], android: ['apk', 'play_internal', 'expo_build', 'expo_local'], ios: ['testflight', 'expo_build', 'expo_local'] }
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
  const handoverEnabled = result.data?.enabled_features.includes('handover') && result.data.can_write
  const engine = useDealEngine(id, Boolean(handoverEnabled))
  const data = result.data
  if (result.isPending || project.isPending) return <p role="status">직군별 업무를 불러오는 중…</p>
  if (!data || !project.data || result.error || project.error)
    return <ErrorNotice error={result.error ?? project.error ?? new Error('프로젝트를 찾을 수 없습니다.')} />
  const available = definitions.filter(
    (d) => data.enabled_features.includes(d.kind) && (!d.finance || data.can_finance),
  )
  const definition = available.find((d) => d.kind === kind) ?? available[0]
  if (!definition)
    return (
      <section className="professional-workflows" aria-label="업무 도구">
        <h3>업무 도구</h3>
        <FeatureSettings key={data.settings_revision} id={id} data={data} />
        <p>현재 사용할 수 있는 업무 도구가 없습니다. 담당 프리랜서에게 필요한 기능을 요청해 주세요.</p>
      </section>
    )
  const currentEditing = editing?.kind === definition.kind ? editing : null
  const records = data.records.filter((r) => r.kind === definition.kind)
  const accepted = data.records.filter((r) => r.kind === 'advisory' && r.state === 'accepted')
  const sum = (type: string, key: string) =>
    accepted
      .filter((r) => r.payload.entry_type === type)
      .reduce((total, r) => total + Number(r.payload[key] ?? 0), 0)
  return (
    <section className="professional-workflows" aria-label="업무 도구">
      <h3>업무 도구</h3>
      <FeatureSettings key={data.settings_revision} id={id} data={data} />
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
        <p role="status" className="pw-summary-banner mono-num">
          합의된 제공량 {sum('allowance', 'sessions') + sum('extra', 'sessions')}회 ·{' '}
          {sum('allowance', 'minutes') + sum('extra', 'minutes')}분 / 확인된 수행 {sum('usage', 'sessions')}회
          · {sum('usage', 'minutes')}분 / 잔여{' '}
          {sum('allowance', 'sessions') + sum('extra', 'sessions') - sum('usage', 'sessions')}회 ·{' '}
          {sum('allowance', 'minutes') + sum('extra', 'minutes') - sum('usage', 'minutes')}분
        </p>
      )}
      {records.length === 0 && <p className="muted">아직 등록된 {definition.title} 기록이 없습니다.</p>}
      {records.map((record) => (
        <article key={record.id} className="professional-record" id={'professional-' + record.id}>
          <div className="pw-record-head">
            <div>
              <h4>{record.title}</h4>
              <p className="pw-record-meta">버전 {record.revision}</p>
            </div>
            <span className={stateBadgeClass[record.state] ?? 'badge badge-gray'}>
              {states[record.state] ?? record.state}
            </span>
          </div>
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
          {record.kind === 'developer_preview' && record.payload.preview_url?.startsWith('https://') && (
            <div className="stack-xs">
              <div>
                <a className="btn btn-secondary btn-sm" href={record.payload.preview_url} target="_blank" rel="noopener noreferrer">테스트 링크 열기</a>
              </div>
              {record.payload.platform === 'web' && <details className="stack-sm">
                <summary>이 화면에서 웹 미리보기</summary>
                <p className="field-hint">외부 사이트가 삽입을 차단하거나 로그인이 필요하면 위 테스트 링크를 새 탭에서 열어 주세요.</p>
                <iframe title={`${record.title} 웹 미리보기`} src={record.payload.preview_url} sandbox="allow-scripts allow-forms" referrerPolicy="no-referrer" loading="lazy" className="developer-preview-frame" />
              </details>}
            </div>
          )}
          {record.kind === 'interpreter_session' && record.payload.actual_minutes && (
            <p role="status" className="pw-summary-banner mono-num">실시 {record.payload.actual_minutes}분 · 연장 {record.payload.extra_minutes}분 · 확인 요청 금액 {Number(record.payload.extra_amount ?? 0).toLocaleString('ko-KR')}원</p>
          )}
          {(record.payload.task_id || record.payload.delivery_id) && (
            <div className="pw-links">
              {record.payload.task_id && <Link className="link-strong" to={`/client/projects/${id}?tab=schedule`}>연결 작업 확인</Link>}
              {record.payload.delivery_id && (
                <Link className="link-strong" to={`/client/projects/${id}?tab=deliveries`}>연결 결과물 검수</Link>
              )}
            </div>
          )}
          <div className="pw-actions">
            {data.can_write && (
              <button className="btn btn-secondary btn-sm" type="button" onClick={() => setEditing(record)}>
                내용 수정
              </button>
            )}
            {data.can_write && record.state === 'draft' && (
              <RecordAction id={id} record={record} action="submit" label="고객 확인 요청" />
            )}
            {!data.owner && (data.can_review || data.can_approve) && record.state === 'submitted' && FACT_VERIFY_KINDS.has(record.kind) && (
              <RecordAction id={id} record={record} action="verify_fact" label="현장·진행 확인 완료" />
            )}
            {data.can_approve && record.state === 'submitted' && (
              <>
                <RecordAction id={id} record={record} action="accept" label="승인" />
                <RecordAction id={id} record={record} action="reject" label="보완 요청" />
              </>
            )}
            {data.owner && record.kind === 'data_request' && record.state === 'accepted' && (
              <RecordAction id={id} record={record} action="received" label="자료 수신 확인" />
            )}
          </div>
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
          key={`${definition.kind}-${currentEditing?.id ?? 'new'}-${currentEditing?.revision ?? 0}`}
          id={id}
          definition={definition}
          record={currentEditing}
          all={data.records}
          project={project.data}
          handovers={engine.data?.obligations.filter((item) => item.kind === 'handover') ?? []}
          files={conversation.data?.messages.flatMap((m) => (m.attachment ? [m.attachment] : [])) ?? []}
          onSaved={() => setEditing(null)}
        />
      )}
      {editing && (
        <button type="button" className="btn btn-secondary" onClick={() => setEditing(null)}>
          새 기록 작성으로 돌아가기
        </button>
      )}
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
  const qc = useQueryClient()
  return (
    <ActionForm
      title={label}
      label={label}
      onSubmit={async (f) => {
        const res = await cs('POST', `/projects/${id}/professional-records/${record.id}/actions`, {
          action,
          expected_revision: record.revision,
          note: String(f.get('note') ?? ''),
        })
        void qc.invalidateQueries({ queryKey: ['deal-engine', id] })
        return res
      }}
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
  handovers,
  files,
  onSaved,
}: {
  id: string
  definition: Definition
  record: RecordItem | null
  all: RecordItem[]
  project: ClientProject
  handovers: ObligationItem[]
  files: { id: string; title: string }[]
  onSaved: () => void
}) {
  const [platform, setPlatform] = useState(record?.payload.platform ?? 'web')
  const [deliveryMode, setDeliveryMode] = useState(record?.payload.delivery_mode ?? 'web_url')
  const onPlatformChange = (value: string) => { setPlatform(value); setDeliveryMode(DELIVERY_MODES[value]?.[0] ?? '') }
  async function save(form: FormData) {
    const payload: Record<string, string> = {}
    for (const field of definition.fields) {
      if (field.key === 'obligation_id' && !form.has(field.key)) {
        const existing = record?.payload.obligation_id
        if (existing) payload.obligation_id = existing
        continue
      }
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
          handovers={handovers}
          files={files}
          platform={platform}
          deliveryMode={deliveryMode}
          onPlatformChange={onPlatformChange}
          onDeliveryModeChange={setDeliveryMode}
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
  handovers,
  files,
  platform,
  deliveryMode,
  onPlatformChange,
  onDeliveryModeChange,
}: {
  field: Field
  value: string
  all: RecordItem[]
  project: ClientProject
  handovers: ObligationItem[]
  files: { id: string; title: string }[]
  platform: string
  deliveryMode: string
  onPlatformChange: (value: string) => void
  onDeliveryModeChange: (value: string) => void
}) {
  const { key, label, type, optional } = field
  const needsFile = deliveryMode === 'apk'
  if (key === 'preview_url' && needsFile) return null
  if (key === 'attachment_id' && !needsFile && platform !== 'ios') return null
  if (['available_until', 'network_requirements', 'api_access'].includes(key) && deliveryMode !== 'expo_local') return null
  let choices = field.options
  if (key === 'obligation_id') {
    if (!handovers.length && !value) return null
    choices = handovers.map((item) => [item.id, item.title])
    if (value && !handovers.some((item) => item.id === value)) choices.unshift([value, '현재 연결된 인수인계'])
  }
  if (key === 'delivery_mode') choices = choices?.filter(([mode]) => (DELIVERY_MODES[platform] ?? []).includes(mode))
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
      {optional && !(key === 'preview_url' || (key === 'attachment_id' && needsFile) || (deliveryMode === 'expo_local' && ['available_until', 'network_requirements', 'api_access'].includes(key))) ? ' (선택)' : ' (필수)'}
      {choices ? (
        <CustomSelect
          name={key}
          required={!optional || key === 'preview_url' || (key === 'attachment_id' && needsFile)}
          value={key === 'platform' ? platform : key === 'delivery_mode' ? deliveryMode : undefined}
          defaultValue={key === 'platform' || key === 'delivery_mode' ? undefined : value}
          onChange={key === 'platform' ? (e) => onPlatformChange(e.target.value) : key === 'delivery_mode' ? (e) => onDeliveryModeChange(e.target.value) : undefined}
        >
          <option value="">선택하세요</option>
          {choices.map(([v, text]) => (
            <option key={v} value={v}>
              {text}
            </option>
          ))}
        </CustomSelect>
      ) : type ? (
        <input
          name={key}
          type={type}
          required={!optional || key === 'preview_url' || (deliveryMode === 'expo_local' && ['available_until', 'network_requirements', 'api_access'].includes(key))}
          min={type === 'number' ? 0 : undefined}
          step={type === 'number' ? 1 : undefined}
          defaultValue={type === 'datetime-local' && value ? value.slice(0, 16) : value}
        />
      ) : (
        <textarea name={key} required={!optional || (deliveryMode === 'expo_local' && ['available_until', 'network_requirements', 'api_access'].includes(key))} maxLength={10000} defaultValue={value} />
      )}
    </label>
  )
}

const descriptions: Record<string, string> = {
  education_brief: '대상자·수준·교육 목표와 실습 준비사항을 합의합니다.',
  lesson: '회차별 시간·장소·준비물을 공유 캘린더에서 확인합니다.',
  materials: '교안 검수 기한과 녹화·배포·재사용 조건을 기록합니다.',
  delivery_log: '강의 실시 시간과 추가 비용을 고객에게 확인받습니다.',
  scope: '포함·제외 업무와 산출물·완료 기준을 합의합니다.',
  data_request: '고객 자료의 담당자·제공 기한·수신 상태를 관리합니다.',
  advisory: '자문 제공량·수행량·잔여 회차와 시간을 관리합니다.',
  requirement: '요청 목적·우선순위·수용 조건을 작업·결과물과 연결합니다.',
  change: '변경 전후 내용과 일정·비용 영향을 고객에게 확인받습니다.',
  developer_preview: '웹·앱 테스트 링크와 빌드 전달 경로를 기록합니다.',
  interpreter_brief: '언어·방식·장소·시간·준비 자료를 고객과 합의합니다.',
  interpreter_session: '실제 통역 시간과 연장 단위·금액을 계산해 고객에게 확인받습니다.',
}
function FeatureSettings({ id, data }: { id: string; data: Records }) {
  const [selected, setSelected] = useState(data.enabled_features)
  if (!data.can_configure) return null
  return (
    <details className="workflow-settings">
      <summary>사용할 기능 설정</summary>
      <p>저장한 기능은 참여자에게 함께 적용되며, 꺼도 기존 기록은 유지돼요.</p>
      <ActionForm
        title="프로젝트 업무 도구 선택"
        showTitle={false}
        label="기능 설정 저장"
        onSubmit={() =>
          cs('PUT', `/projects/${id}/workflow-features`, {
            enabled_features: selected,
            expected_revision: data.settings_revision,
          })
        }
      >
        <fieldset>
          <legend>사용할 기능</legend>
          {definitions.map((d) => (
            <label key={d.kind} className="workflow-option">
              <input
                type="checkbox"
                name="features"
                value={d.kind}
                checked={selected.includes(d.kind)}
                onChange={(e) =>
                  setSelected((previous) =>
                    e.target.checked ? [...previous, d.kind] : previous.filter((k) => k !== d.kind),
                  )
                }
              />
              <span>
                <strong>{d.title}</strong>
                <small>{descriptions[d.kind]}</small>
                {data.records.some((r) => r.kind === d.kind) && <small>작성된 기록 보관 중</small>}
              </span>
            </label>
          ))}
        </fieldset>
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => setSelected(data.default_features)}
        >
          프로젝트 직군의 기본 구성 선택
        </button>
      </ActionForm>
    </details>
  )
}
