import { useState, type FormEvent } from 'react'
import { useParams } from 'react-router'

import { ApiError } from '../api/client'
import { messageOf } from '../api/messages'
import {
  usePublicActions,
  usePublicProject,
  type PublicAttachment,
  type PublicTask,
  type SelectionState,
} from '../api/sharing'
import { EmptyState, Loading, ProgressBar } from '../components/ui'
import { useNoIndex } from '../lib/useNoIndex'
import { formatFullDate, formatWon } from '../lib/format'
import { compressShots, parseShotNumbers } from '../lib/shots'

const NAME_KEY = 'fh-client-name'
const loadName = () => {
  try {
    return localStorage.getItem(NAME_KEY) ?? ''
  } catch {
    return ''
  }
}
const saveName = (name: string) => {
  try {
    localStorage.setItem(NAME_KEY, name)
  } catch {
    /* 저장하지 못해도 동작에는 문제가 없다 */
  }
}
const STATUS: Record<PublicTask['status'], { label: string; className: string }> = {
  todo: { label: '예정', className: 'badge badge-gray' },
  doing: { label: '진행 중', className: 'badge badge-blue' },
  done: { label: '완료', className: 'badge badge-green' },
}
const stamp = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|svg)(\?.*)?$/i

function DeliverableList({ deliverables, token }: { deliverables: PublicAttachment[]; token: string }) {
  return (
    <ul className="row-list">
      {deliverables.map((d) => {
        const href = d.url ?? `/api/v1/public/p/${token}/attachments/${d.id}/file`
        const isImage = !d.url && d.has_file && IMAGE_EXT.test(d.title)
        return (
          <li key={d.id}>
            {d.url ? (
              <a href={href} target="_blank" rel="noopener noreferrer">
                {d.title}
              </a>
            ) : (
              <a href={href}>{d.title}</a>
            )}
            {isImage && (
              <img
                src={href}
                alt={d.title}
                loading="lazy"
                style={{ maxWidth: '100%', maxHeight: 280, borderRadius: 8, marginTop: 8, display: 'block' }}
              />
            )}
          </li>
        )
      })}
    </ul>
  )
}

function TaskBlock({
  task,
  token,
  name,
  canFeedback,
}: {
  task: PublicTask
  token: string
  name: string
  canFeedback: boolean
}) {
  const actions = usePublicActions(token)
  const [text, setText] = useState('')
  const [feedbackSent, setFeedbackSent] = useState(false)
  const [ackSent, setAckSent] = useState(false)
  const status = STATUS[task.status]

  const send = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim()) return
    saveName(name.trim())
    actions.feedback.mutate(
      { taskId: task.id, body: text.trim(), name: name.trim() },
      {
        onSuccess: () => {
          setText('')
          setFeedbackSent(true)
          window.setTimeout(() => setFeedbackSent(false), 3000)
        },
      },
    )
  }

  return (
    <li className="card">
      <div className="card-head">
        <h3 className="card-title">{task.title}</h3>
        <span className={status.className}>{status.label}</span>
      </div>
      {task.completed_at && <p className="muted small">{stamp(task.completed_at)} 완료</p>}
      {task.deliverables.length > 0 && <DeliverableList deliverables={task.deliverables} token={token} />}
      {task.feedback.length > 0 && (
        <ul className="row-list">
          {task.feedback.map((f) => (
            <li key={f.id}>
              <span className="muted small">
                {stamp(f.created_at)} · {f.author_role === 'client' ? f.author_name : `${f.author_name} (작업자)`}
              </span>
              <p>{f.body}</p>
            </li>
          ))}
        </ul>
      )}
      {(task.acknowledged_at || task.status !== 'todo') && (
        <div className="ack-box">
          {task.acknowledged_at ? (
            <span className="badge badge-green">✓ {stamp(task.acknowledged_at)} 확인 완료</span>
          ) : (
            <>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={actions.ack.isPending}
                onClick={() => {
                  saveName(name.trim())
                  actions.ack.mutate(
                    { taskId: task.id, viewer: name.trim() },
                    {
                      onSuccess: () => {
                        setAckSent(true)
                        window.setTimeout(() => setAckSent(false), 3000)
                      },
                    },
                  )
                }}
              >
                {actions.ack.isPending ? '기록 중…' : '확인했어요'}
              </button>
              <span className="muted small">단순 열람 확인 표시예요 (최종 승인 아님)</span>
            </>
          )}
          {ackSent && (
            <span className="small" role="status" style={{ color: 'var(--color-primary-text)', fontWeight: 600 }}>
              ✓ 확인 시각을 기록했어요.
            </span>
          )}
        </div>
      )}
      {canFeedback && (
        <div className="stack-xs">
          <form className="inline-add" onSubmit={send}>
            <input
              className="input"
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setFeedbackSent(false)
              }}
              maxLength={2000}
              placeholder="이 단계에 대한 의견을 남겨 주세요"
              aria-label={`${task.title} 피드백`}
            />
            <button type="submit" className="btn btn-secondary" disabled={actions.feedback.isPending || !text.trim()}>
              {actions.feedback.isPending ? '남기는 중…' : '남기기'}
            </button>
          </form>
          {feedbackSent && (
            <p className="small" role="status" style={{ color: 'var(--color-primary-text)', fontWeight: 600, margin: 0 }}>
              ✓ 의견을 남겼어요.
            </p>
          )}
        </div>
      )}
      {(actions.ack.isError || actions.feedback.isError) && (
        <p className="field-error" role="alert">
          {messageOf(actions.ack.error ?? actions.feedback.error)}
        </p>
      )}
    </li>
  )
}

/** 가입 없이 열리는 클라이언트용 진행 현황 페이지 (/share/:token) */
/** 사진 셀렉: 마음에 드는 사진의 파일 번호를 붙여 넣는다. 다시 보내면 새 셀렉으로 바뀐다 */
function SelectionBlock({
  token,
  name,
  state,
  onSend,
}: {
  token: string
  name: string
  state: SelectionState
  onSend: () => void
}) {
  const actions = usePublicActions(token)
  const [raw, setRaw] = useState('')
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const preview = parseShotNumbers(raw)
  const { included, current } = state
  const overBy = included !== null ? preview.length - included : 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (preview.length === 0) return
    onSend()
    actions.selection.mutate(
      { raw, name: name.trim(), note: note.trim() },
      {
        onSuccess: () => {
          setRaw('')
          setNote('')
          setSent(true)
        },
      },
    )
  }

  return (
    <section className="card stack-sm" aria-labelledby="sel-title">
      <div className="card-head">
        <h2 id="sel-title" className="card-title">
          사진 셀렉
        </h2>
        {current && (
          <span className={state.over > 0 ? 'badge badge-red' : 'badge badge-gray'}>
            {included === null ? `${current.count}컷 선택` : `${current.count} / ${included}컷`}
          </span>
        )}
      </div>
      {current ? (
        <div className="stack-xs">
          <span className="muted small">
            현재 셀렉 · {current.requester_name} · {stamp(current.created_at)}
          </span>
          <p className="selection-numbers">{compressShots(current.numbers)}</p>
          {current.note && <p className="small">메모: {current.note}</p>}
        </div>
      ) : (
        <p className="muted small">
          마음에 드는 사진의 파일 번호를 붙여 넣어 주세요. 파일 이름 그대로 붙여 넣어도 돼요.
        </p>
      )}
      <form className="stack-sm" onSubmit={submit}>
        <textarea
          className="input"
          rows={3}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value)
            setSent(false)
          }}
          maxLength={20000}
          placeholder={'예: IMG_0234.jpg, 17, 22-25\n줄바꿈·쉼표·띄어쓰기로 나눠 주세요. 22-25는 22부터 25까지예요.'}
          aria-label="셀렉 파일 번호"
        />
        <input
          className="input"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          placeholder="메모 (선택) 예: 17번은 조금 밝게"
          aria-label="셀렉 메모"
        />
        {raw.trim() && (
          <p className={preview.length === 0 ? 'field-error' : 'muted small'} role="status">
            {preview.length === 0
              ? '파일 번호를 찾지 못했어요.'
              : `${preview.length}컷: ${compressShots(preview)}`}
          </p>
        )}
        {overBy > 0 && (
          <div className="notice">
            포함된 {included}컷보다 {overBy}컷 많아요. 추가 보정은 별도 비용이 들 수 있고, 작업자가 견적을 안내해 드려요.
          </div>
        )}
        <div>
          <button type="submit" className="btn btn-primary" disabled={preview.length === 0 || actions.selection.isPending}>
            {current ? '셀렉 다시 보내기' : '셀렉 보내기'}
          </button>
        </div>
        {current && <p className="muted small">다시 보내면 지금 셀렉이 새 목록으로 바뀌어요.</p>}
        {sent && (
          <p className="muted small" role="status">
            셀렉을 보냈어요. 작업자가 확인하고 보정을 시작해요.
          </p>
        )}
        {actions.selection.isError && (
          <p className="field-error" role="alert">
            {messageOf(actions.selection.error)}
          </p>
        )}
      </form>
    </section>
  )
}

export function ClientSharePage() {
  const { token = '' } = useParams()
  useNoIndex()
  const project = usePublicProject(token)
  const actions = usePublicActions(token)
  const [name, setName] = useState(loadName)
  const [text, setText] = useState('')
  const [revisionTaskId, setRevisionTaskId] = useState('')
  const [overOk, setOverOk] = useState(false)
  const [sent, setSent] = useState(false)

  if (project.isPending) return <Loading />
  if (project.isError) {
    const gone = project.error instanceof ApiError && project.error.status === 404
    return (
      <main className="app-main client-page">
        <div className="card">
          <h1 className="page-title">{gone ? '열 수 없는 링크예요' : '불러오지 못했어요'}</h1>
          <p className="muted">
            {gone
              ? '링크가 만료됐거나 공유가 중단됐어요. 작업자에게 새 링크를 요청해 주세요.'
              : messageOf(project.error)}
          </p>
        </div>
      </main>
    )
  }

  const p = project.data
  const isOver = p.revision.remaining === 0
  const sendRevision = (e: FormEvent) => {
    e.preventDefault()
    if (!text.trim() || (isOver && !overOk)) return
    saveName(name.trim())
    actions.revision.mutate(
      { body: text.trim(), name: name.trim(), taskId: revisionTaskId || undefined },
      {
        onSuccess: () => {
          setText('')
          setRevisionTaskId('')
          setOverOk(false)
          setSent(true)
        },
      },
    )
  }

  return (
    <main className="app-main client-page">
      <div className="page-head">
        <div>
          <p className="page-eyebrow">{p.freelancer_name}님의 작업 진행 현황</p>
          <h1 className="page-title">{p.name}</h1>
        </div>
      </div>

      <section className="card stack-sm" aria-label="진행도">
        <ProgressBar value={p.progress_pct} label="전체 진행도" />
        <div className="summary-bar">
          <span>
            <span className="muted">계약 금액</span> <strong>{formatWon(p.contract.contract_amount)}</strong>
          </span>
          <span>
            <span className="muted">기간</span>{' '}
            <strong>
              {p.contract.start_date ? formatFullDate(p.contract.start_date) : '미정'} —{' '}
              {p.contract.due_date ? formatFullDate(p.contract.due_date) : '미정'}
            </strong>
          </span>
          {p.contract.included_revisions !== null && (
            <span>
              <span className="muted">포함 수정</span> <strong>{p.contract.included_revisions}회</strong>
            </span>
          )}
          {p.contract.shoot_date && (
            <span>
              <span className="muted">촬영일</span> <strong>{formatFullDate(p.contract.shoot_date)}</strong>
            </span>
          )}
          {p.selection?.included != null && (
            <span>
              <span className="muted">포함 보정</span> <strong>{p.selection.included}컷</strong>
            </span>
          )}
        </div>
      </section>

      <section className="card stack-sm" aria-label="이름">
        <label className="field-label" htmlFor="client-name">
          남기는 분 이름 (선택)
        </label>
        <input
          id="client-name"
          className="input"
          value={name}
          maxLength={50}
          onChange={(e) => setName(e.target.value)}
          placeholder="예: 박OO 대리"
        />
        <p className="muted small">확인 시각과 의견은 기록으로 남아요. 이름을 적어 두면 누가 남겼는지 구분돼요.</p>
      </section>

      {p.tasks.length > 0 ? (
        <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
          {p.tasks.map((t) => (
            <TaskBlock key={t.id} task={t} token={token} name={name} canFeedback={p.allow_feedback} />
          ))}
        </ul>
      ) : (p.deliverables ?? []).length === 0 ? (
        <section className="card">
          <EmptyState title="아직 공유된 단계나 결과물이 없어요." />
        </section>
      ) : null}

      {(p.deliverables ?? []).length > 0 && (
        <section className="card" aria-labelledby="deliverables-title">
          <h2 id="deliverables-title" className="card-title">
            전체 결과물
          </h2>
          <DeliverableList deliverables={p.deliverables ?? []} token={token} />
        </section>
      )}

      {p.allow_feedback && p.selection && (
        <SelectionBlock token={token} name={name} state={p.selection} onSend={() => saveName(name.trim())} />
      )}

      {p.allow_feedback && (
        <section className="card stack-sm" aria-labelledby="rev-title">
          <div className="card-head">
            <h2 id="rev-title" className="card-title">
              수정 요청
            </h2>
            <span className={p.revision.remaining === 0 ? 'badge badge-red' : 'badge badge-gray'}>
              {p.revision.included === null
                ? `${p.revision.used}회 요청`
                : `남은 횟수 ${p.revision.remaining} / ${p.revision.included}`}
            </span>
          </div>
          {p.revision.remaining === 0 && (
            <div className="notice">포함된 수정 횟수를 모두 사용했어요. 추가 수정은 별도 비용이 들 수 있어요. 요청은 기록되고, 작업자가 견적을 안내해 드려요.</div>
          )}
          <form className="stack-sm" onSubmit={sendRevision}>
            {p.tasks.length > 0 && (
              <label className="stack-xs">
                <span className="field-label">해당 단계 (선택)</span>
                <select
                  className="input"
                  value={revisionTaskId}
                  onChange={(e) => setRevisionTaskId(e.target.value)}
                >
                  <option value="">전체 / 단계 선택 안 함</option>
                  {p.tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <textarea
              className="input"
              rows={3}
              value={text}
              onChange={(e) => {
                setText(e.target.value)
                setSent(false)
              }}
              maxLength={2000}
              placeholder="수정해 주실 내용을 적어 주세요. 어느 단계의 어떤 부분인지 함께 적어 주시면 좋아요."
              aria-label="수정 요청 내용"
            />
            {isOver && (
              <label className="confirm-over">
                <input type="checkbox" checked={overOk} onChange={(e) => setOverOk(e.target.checked)} />
                <span>포함된 횟수를 넘는 수정이라 추가 비용이 들 수 있다는 점을 확인했어요.</span>
              </label>
            )}
            <div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={actions.revision.isPending || !text.trim() || (isOver && !overOk)}
              >
                {isOver ? '추가 수정 요청 보내기' : '수정 요청 보내기'}
              </button>
            </div>
            {sent && (
              <p className="muted small" role="status">
                요청이 접수됐어요. 작업자가 확인하면 이 페이지에 답변이 남아요.
              </p>
            )}
          </form>
          {p.revision_requests.length > 0 && (
            <ul className="row-list">
              {p.revision_requests.map((r) => (
                <li key={r.id}>
                  <strong>{r.seq}회차</strong> <span className="muted small">{stamp(r.created_at)}</span>
                  {r.excluded_at ? (
                    <span className="badge badge-gray">횟수 제외</span>
                  ) : (
                    r.over_limit && <span className="badge badge-red">포함 횟수 초과</span>
                  )}
                  <p>{r.body}</p>
                </li>
              ))}
            </ul>
          )}
          {actions.revision.isError && (
            <p className="field-error" role="alert">
              {messageOf(actions.revision.error)}
            </p>
          )}
        </section>
      )}

      {p.invoices && p.invoices.length > 0 && (
        <section className="card" aria-labelledby="inv-title">
          <h2 id="inv-title" className="card-title">
            인보이스
          </h2>
          <ul className="row-list">
            {p.invoices.map((i) => (
              <li key={i.invoice_no}>
                <strong>{i.invoice_no}</strong> · {formatWon(i.total)}
                {i.due_date && i.status !== 'paid' && (
                  <span className="muted small"> · 입금 예정 {formatFullDate(i.due_date)}</span>
                )}{' '}
                <span className={i.status === 'paid' ? 'badge badge-green' : 'badge badge-amber'}>
                  {i.status === 'paid' ? '입금 완료' : '입금 대기'}
                </span>{' '}
                {i.id && (
                  <a href={`/api/v1/public/p/${token}/invoices/${i.id}/pdf`} className="link-strong small">
                    PDF 내려받기
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  )
}
