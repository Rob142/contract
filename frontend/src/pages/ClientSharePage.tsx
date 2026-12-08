import { CustomSelect } from '@/components/ui/custom-select'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { useParams } from 'react-router'

import { ApiError } from '../api/client'
import { messageOf } from '../api/messages'
import {
  usePublicActions,
  usePublicPhotoSources,
  usePublicProject,
  type Draft,
  type PublicAttachment,
  type PublicTask,
  type SelectionState,
} from '../api/sharing'
import { PinnedImage, type PinMark } from '../components/PinnedImage'
import { AttachmentPhotoLink } from '../components/ImageLightbox'
import { PhotoPreviewGallery } from '../components/PhotoPreviewGallery'
import { EmptyState, Loading, ProgressBar } from '../components/ui'
import { newIdempotencyKey } from '../lib/idempotency'
import { useNoIndex } from '../lib/useNoIndex'
import { formatFullDate, formatWon } from '../lib/format'
import { compressShots } from '../lib/shots'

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

function DeliverableList({ deliverables, token }: { deliverables: PublicAttachment[]; token: string }) {
  return (
    <ul className="row-list">
      {deliverables.map((d) => {
        const fileUrl = `/api/v1/public/p/${token}/attachments/${d.id}/file`
        return (
          <li key={d.id}>
            <AttachmentPhotoLink attachment={d} caption={d.memo ?? undefined} fileUrl={fileUrl} previewUrl={`${fileUrl}?preview=true`} thumbnail={!d.url}>
              {d.url ? (
                <a href={d.url} target="_blank" rel="noopener noreferrer">{d.title}</a>
              ) : (
                <a href={fileUrl}>{d.title}</a>
              )}
            </AttachmentPhotoLink>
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
    if (!canFeedback || !text.trim() || actions.feedback.isPending) return
    saveName(name.trim())
    actions.feedback.mutate(
      { taskId: task.id, body: text.trim(), name: name.trim() },
      {
        onSuccess: () => {
          setText((current) => current === text ? '' : current)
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
            <span className="badge badge-green pub-verify-pill">
              {stamp(task.acknowledged_at)} 확인 완료
            </span>
          ) : (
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
          )}
          {ackSent && (
            <span className="small" role="status" style={{ color: 'var(--color-primary-text)', fontWeight: 600 }}>
              확인 시각을 기록했어요.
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
              의견을 남겼어요.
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
type PendingPin = { key: string; x: number; y: number; body: string }

function savedPins(key: string): PendingPin[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    if (!Array.isArray(value)) return []
    return value.slice(0, 20).filter((pin): pin is PendingPin =>
      typeof pin === 'object' && pin !== null &&
      typeof pin.key === 'string' && typeof pin.body === 'string' &&
      typeof pin.x === 'number' && pin.x >= 0 && pin.x <= 100 &&
      typeof pin.y === 'number' && pin.y >= 0 && pin.y <= 100,
    )
  } catch {
    return []
  }
}

function storePins(key: string, pins: PendingPin[]) {
  try {
    if (pins.length) localStorage.setItem(key, JSON.stringify(pins))
    else localStorage.removeItem(key)
  } catch {
    // Browser storage is optional.
  }
}

/** 시안 하나: 고르기("이 시안으로 진행")와 이미지 위 핀 피드백 */
function DraftCard({
  token,
  draft,
  chosen,
  canFeedback,
  name,
  onSend,
}: {
  token: string
  draft: Draft
  chosen: boolean
  canFeedback: boolean
  name: string
  onSend: () => void
}) {
  const actions = usePublicActions(token)
  const [confirmChoose, setConfirmChoose] = useState(false)
  const draftKey = `fh-pins:${draft.id}:${token.slice(0, 10)}`
  const [pending, setPending] = useState<PendingPin[]>(() => savedPins(draftKey))
  const [pinning, setPinning] = useState(pending.length > 0)
  const [active, setActive] = useState<string | null>(null)
  const [sent, setSent] = useState(false)
  const sendingPins = useRef(false)
  const pinsPending = actions.pins.isPending
  const fileUrl = `/api/v1/public/p/${token}/attachments/${draft.id}/file`
  const src = `${fileUrl}?preview=true`
  const ready = pending.length > 0 && pending.every((p) => p.body.trim())

  useEffect(() => {
    storePins(draftKey, pending)
  }, [draftKey, pending])

  const choose = () => {
    if (!canFeedback || actions.chooseDraft.isPending) return
    if (!confirmChoose) return setConfirmChoose(true)
    onSend()
    actions.chooseDraft.mutate({ draftId: draft.id, name: name.trim() }, { onSettled: () => setConfirmChoose(false) })
  }
  const addPin = (x: number, y: number) => {
    if (!canFeedback || sendingPins.current || pending.length >= 20) return
    const key = newIdempotencyKey()
    setPending((list) => [...list, { key, x, y, body: '' }])
    setActive(key)
    setSent(false)
  }
  const sendPins = async (e: FormEvent) => {
    e.preventDefault()
    if (!canFeedback || !ready || sendingPins.current || pinsPending) return
    sendingPins.current = true
    const submittedKeys = new Set(pending.map((pin) => pin.key))
    const keepUnsent = (pins: PendingPin[]) => pins.filter((pin) => !submittedKeys.has(pin.key))
    try {
      onSend()
      await actions.pins.mutateAsync({
        draftId: draft.id,
        pins: pending.map(({ x, y, body }) => ({ x, y, body: body.trim() })),
        name: name.trim(),
      })
      storePins(draftKey, keepUnsent(savedPins(draftKey)))
      setPending(keepUnsent)
      setPinning(false)
      setSent(true)
    } catch {
      // The mutation exposes the error and keeps the draft available to retry.
    } finally {
      sendingPins.current = false
    }
  }
  const base = draft.pins.length
  const editingPins = canFeedback && (pinning || pending.length > 0)
  const marks: PinMark[] = [
    ...draft.pins.map((p) => ({ key: p.id, number: p.number, x: p.x, y: p.y, label: p.body, resolved: Boolean(p.resolved_at) })),
    ...pending.map((p, i) => ({ key: p.key, number: base + i + 1, x: p.x, y: p.y, label: p.body, pending: true })),
  ]

  return (
    <li className={chosen ? 'draft-card is-chosen' : 'draft-card'}>
      {draft.is_image ? (
        <PinnedImage
          src={src}
          alt={draft.title}
          pins={marks}
          onPick={editingPins && !pinsPending ? addPin : undefined}
          activeKey={active}
          onSelect={setActive}
        />
      ) : (
        <AttachmentPhotoLink attachment={draft} fileUrl={fileUrl} previewUrl={src}>
          <a className="draft-file" href={draft.url ?? fileUrl} target={draft.url ? '_blank' : undefined} rel="noopener noreferrer">
            {draft.url ? '링크 열기 ↗' : '파일 받기'}
          </a>
        </AttachmentPhotoLink>
      )}
      <div className="draft-meta">
        <strong>{draft.title}</strong>
        {chosen && <span className="badge badge-green">선택한 시안</span>}
      </div>

      {draft.pins.length > 0 && !pinning && (
        <ol className="pin-list">
          {draft.pins.map((p) => (
            <li key={p.id} className={active === p.id ? 'is-active' : undefined}>
              <span className={p.resolved_at ? 'is-done' : undefined}>
                <strong>{p.number}.</strong> {p.body}
              </span>
              <span className="muted small">{p.resolved_at ? '반영 완료' : '확인 중'}</span>
            </li>
          ))}
        </ol>
      )}

      {canFeedback && !editingPins && (
        <div className="draft-actions">
          {!chosen && (
            <button type="button" className="btn btn-primary btn-sm" disabled={actions.chooseDraft.isPending} onClick={choose}>
              {confirmChoose ? '이 시안으로 확정할까요?' : '이 시안으로 진행'}
            </button>
          )}
          {draft.is_image && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setPinning(true)
                setSent(false)
              }}
            >
              {pending.length ? '작성 중인 핀 계속하기' : '핀으로 의견 남기기'}
            </button>
          )}
        </div>
      )}

      {editingPins && (
        <form className="stack-sm" onSubmit={(e) => void sendPins(e)}>
          <p className="muted small">고칠 곳을 이미지에서 눌러 핀을 꽂고 내용을 적어 주세요. (최대 20개)</p>
          {pending.length > 0 && (
            <ol className="pin-list">
              {pending.map((p, i) => (
                <li key={p.key} className={active === p.key ? 'is-active' : undefined}>
                  <div className="inline-add">
                    <strong>{base + i + 1}.</strong>
                    <input
                      className="input"
                      value={p.body}
                      disabled={pinsPending}
                      maxLength={300}
                      autoFocus={active === p.key}
                      onFocus={() => setActive(p.key)}
                      onChange={(e) => {
                        if (sendingPins.current) return
                        const body = e.target.value
                        setPending((list) => list.map((x) => x.key === p.key ? { ...x, body } : x))
                      }}
                      placeholder="예: 로고 조금 더 크게"
                      aria-label={`${base + i + 1}번 핀 내용`}
                    />
                    <button
                      type="button"
                      className="icon-button fh-btn-danger-trace"
                      aria-label={`${base + i + 1}번 핀 빼기`}
                      disabled={pinsPending}
                      onClick={() => {
                        if (!sendingPins.current) setPending((list) => list.filter((x) => x.key !== p.key))
                      }}
                    >
                      ×
                    </button>
                  </div>
                </li>
              ))}
            </ol>
          )}
          <div className="draft-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={!ready || pinsPending}>
              {pending.length > 0 ? `핀 ${pending.length}개 수정 요청으로 보내기` : '핀을 꽂아 주세요'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={pinsPending}
              onClick={() => {
                if (sendingPins.current) return
                setPinning(false)
                setPending([])
              }}
            >
              취소
            </button>
          </div>
          <p className="muted small">한 번에 보낸 핀은 수정 요청 1회로 기록돼요.</p>
        </form>
      )}
      {sent && (
        <p className="muted small" role="status">
          핀 의견을 수정 요청으로 보냈어요.
        </p>
      )}
      {(actions.chooseDraft.isError || actions.pins.isError) && (
        <p className="field-error" role="alert">
          {messageOf(actions.chooseDraft.error ?? actions.pins.error)}
        </p>
      )}
    </li>
  )
}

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
  const sources = usePublicPhotoSources(token)
  const [raw, setRaw] = useState('')
  const [checkedRaw, setCheckedRaw] = useState('')
  const [note, setNote] = useState('')
  const [sent, setSent] = useState(false)
  const [overConfirmed, setOverConfirmed] = useState(false)
  const preview = checkedRaw === raw && !actions.selectionPreview.isPending ? actions.selectionPreview.data : null
  const { included, current } = state
  const overBy = preview?.over ?? 0
  const catalogFiles = sources.data?.files ?? []
  const rawTokens = raw
    .split(/[\n,]+/)
    .map((t) => t.trim())
    .filter(Boolean)
  const rawTokenSet = new Set(rawTokens)
  const toggleChipFile = (fullLabel: string) => {
    const next = rawTokenSet.has(fullLabel)
      ? rawTokens.filter((t) => t !== fullLabel)
      : [...rawTokens, fullLabel]
    setRaw(next.join(', '))
    setCheckedRaw('')
    actions.selectionPreview.reset()
    setSent(false)
    setOverConfirmed(false)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!preview?.valid || (preview.over > 0 && !overConfirmed)) return
    onSend()
    actions.selection.mutate(
      { raw, name: name.trim(), note: note.trim(), expectedFileIds: preview.files.map((file) => file.id), confirmOverage: overConfirmed },
      {
        onSuccess: () => {
          setRaw('')
          setCheckedRaw('')
          setNote('')
          setSent(true)
          setOverConfirmed(false)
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
          <p className="selection-numbers">{current.files?.length ? current.files.map((file) => `${file.source}/${file.filename}`).join(', ') : compressShots(current.numbers)}</p>
          {current.note && <p className="small">메모: {current.note}</p>}
        </div>
      ) : (
        <p className="muted small">
          마음에 드는 사진의 파일 번호나 원본 파일명을 붙여 넣고, 먼저 등록된 원본과 대조해 주세요.
        </p>
      )}
      <form className="stack-sm" onSubmit={submit}>
        {catalogFiles.length > 0 && (
          <PhotoPreviewGallery
            files={catalogFiles}
            previewUrlOf={(id) => `/api/v1/public/p/${token}/photo-sources/${id}/preview`}
            included={included}
            selectedLabels={rawTokenSet}
            selectable
            onToggle={toggleChipFile}
          />
        )}
        <textarea
          className="input mono-num"
          rows={3}
          value={raw}
          onChange={(e) => {
            setRaw(e.target.value)
            setCheckedRaw('')
            actions.selectionPreview.reset()
            setSent(false)
            setOverConfirmed(false)
          }}
          maxLength={20000}
          placeholder={'예: CameraA/IMG_0234.CR2, 17, 22-25\n쉼표·줄바꿈으로 나눠 주세요. 같은 번호가 여러 카메라에 있으면 카메라/파일명으로 적어 주세요.'}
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
        {sources.data && (
          <p className="field-hint">
            {sources.data.files.length > 0
              ? `등록된 원본 ${sources.data.files.length}개와 대조합니다.`
              : '원본 목록이 아직 등록되지 않아 셀렉을 보낼 수 없습니다.'}
          </p>
        )}
        {sources.error && <p className="field-error" role="alert">{messageOf(sources.error)}</p>}
        <button type="button" className="btn btn-secondary" disabled={!raw.trim() || actions.selectionPreview.isPending || !sources.data?.files.length} onClick={() => { setOverConfirmed(false); actions.selectionPreview.reset(); setCheckedRaw(raw); actions.selectionPreview.mutate(raw) }}>{actions.selectionPreview.isPending ? '대조 중…' : '원본 목록과 대조하기'}</button>
        {preview && <div className="notice stack-xs" role="status"><strong>일치한 파일 {preview.count}개</strong>{preview.files.map((file) => <span key={file.id}>{file.source}/{file.filename}</span>)}{preview.issues.map((issue, index) => <p key={`${issue.token}-${index}`} className="field-error">{issue.token || '원본 목록'}: {({ catalog_missing: '사진가가 원본 목록을 등록해야 합니다', invalid: '형식을 확인해 주세요', unregistered: '등록되지 않은 파일입니다', ambiguous: '동일 번호 파일이 여러 개입니다', duplicate: '중복 입력입니다' } as Record<string, string>)[issue.reason]}{(issue.candidates?.length ?? 0) > 0 && ` · ${issue.candidates?.join(', ')}`}</p>)}</div>}
        {actions.selectionPreview.error && <p className="field-error" role="alert">{messageOf(actions.selectionPreview.error)}</p>}
        {overBy > 0 && (
          <div className="notice">
            포함된 {included}컷보다 {overBy}컷 많아요. 추가 보정은 별도 비용이 들 수 있고, 작업자가 견적을 안내해 드려요.
            <label><input type="checkbox" checked={overConfirmed} onChange={(event) => setOverConfirmed(event.target.checked)} /> 초과 컷과 별도 견적 안내를 확인했습니다.</label>
          </div>
        )}
        <div>
          <button type="submit" className="btn btn-primary" disabled={!preview?.valid || (overBy > 0 && !overConfirmed) || actions.selection.isPending}>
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
  return <ShareProject key={token} token={token} />
}

function ShareProject({ token }: { token: string }) {
  const project = usePublicProject(token)
  const actions = usePublicActions(token)
  const [name, setName] = useState(loadName)
  const [revision, setRevision] = useState({ text: '', taskId: '' })
  const { text, taskId: revisionTaskId } = revision
  const revisionSubmit = useRef<{ payload: string; key: string } | null>(null)
  const sendingRevision = useRef(false)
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
              ? '비공개로 바뀌었거나 주소가 올바르지 않아요.'
              : '공유 내용을 잠시 불러올 수 없어요.'}
          </p>
          {!gone && <button type="button" className="btn btn-secondary" disabled={project.isFetching} onClick={() => void project.refetch()}>다시 시도</button>}
        </div>
      </main>
    )
  }

  const p = project.data
  const canFeedback = p.allow_feedback && !p.is_archived
  const sendRevision = async (e: FormEvent) => {
    e.preventDefault()
    if (!canFeedback || !text.trim() || sendingRevision.current) return
    sendingRevision.current = true
    const body = { body: text.trim(), name: name.trim(), taskId: revisionTaskId || undefined }
    const payload = JSON.stringify(body)
    const submission = revisionSubmit.current?.payload === payload
      ? revisionSubmit.current
      : { payload, key: newIdempotencyKey() }
    revisionSubmit.current = submission
    saveName(body.name)
    try {
      await actions.revision.mutateAsync({ ...body, idempotencyKey: submission.key })
      revisionSubmit.current = null
      setRevision((current) => current === revision ? { text: '', taskId: '' } : current)
      setSent(true)
    } catch {
      // The mutation exposes the error and retains the key for a retry.
    } finally {
      sendingRevision.current = false
    }
  }

  return (
    <div className="pub-shell">
      <header className="pub-topbar">
        <div className="pub-topbar-inner">
          <span className="pub-brand">Freelance Hub</span>
        </div>
      </header>

      <main className="app-main client-page pub-main">
        <section className="card pub-hero-card" aria-label="진행도">
          <p className="muted small" style={{ margin: '0 0 4px' }}>
            {p.freelancer_name}
          </p>
          <h1 className="page-title pub-title">{p.name}</h1>
          <ProgressBar value={p.progress_pct} label="전체 진행도" />
          <div className="pub-meta-grid">
            <div className="pub-meta-box">
              <span>계약 금액</span>
              <strong>{formatWon(p.contract.contract_amount)}</strong>
            </div>
            <div className="pub-meta-box">
              <span>진행 기간</span>
              <strong>
                {p.contract.start_date ? formatFullDate(p.contract.start_date) : '미정'} ~{' '}
                {p.contract.due_date ? formatFullDate(p.contract.due_date) : '미정'}
              </strong>
            </div>
            {p.contract.included_revisions !== null && (
              <div className="pub-meta-box">
                <span>포함 수정</span>
                <strong>{p.contract.included_revisions}회</strong>
              </div>
            )}
            {p.contract.shoot_date && (
              <div className="pub-meta-box">
                <span>촬영일</span>
                <strong>{formatFullDate(p.contract.shoot_date)}</strong>
              </div>
            )}
            {p.selection?.included != null && (
              <div className="pub-meta-box">
                <span>포함 보정</span>
                <strong>{p.selection.included}컷</strong>
              </div>
            )}
          </div>
        </section>

        <section className="pub-name-bar" aria-label="이름">
          <div className="pub-name-bar-copy">
            <label className="field-label" htmlFor="client-name">
              남기는 분 이름 (선택)
            </label>
          </div>
          <input
            id="client-name"
            className="input pub-name-bar-input"
            value={name}
            maxLength={50}
            onChange={(e) => setName(e.target.value)}
            placeholder="예: 박OO 대리"
          />
        </section>

      {p.tasks.length > 0 ? (
        <ul className="stack" style={{ listStyle: 'none', padding: 0 }}>
          {p.tasks.map((t) => (
            <TaskBlock key={t.id} task={t} token={token} name={name} canFeedback={canFeedback} />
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

      {(p.drafts ?? []).length > 0 && (
        <section className="card stack-sm" aria-labelledby="drafts-title">
          <h2 id="drafts-title" className="card-title">
            시안 보기
          </h2>
          {p.draft_choice && (
            <p className="muted small">
              선택한 시안: <strong>{p.draft_choice.draft_title}</strong> ({formatFullDate(p.draft_choice.created_at)})
            </p>
          )}
          <ul className="draft-grid">
            {(p.drafts ?? []).map((d) => (
              <DraftCard
                key={d.id}
                token={token}
                draft={d}
                chosen={p.draft_choice?.attachment_id === d.id}
                canFeedback={canFeedback}
                name={name}
                onSend={() => saveName(name.trim())}
              />
            ))}
          </ul>
        </section>
      )}

      {p.is_archived && <p className="notice">보관된 프로젝트예요. 수정 요청이나 시안 선택을 받을 수 없어요.</p>}

      {canFeedback && p.selection && (
        <SelectionBlock token={token} name={name} state={p.selection} onSend={() => saveName(name.trim())} />
      )}

      {canFeedback && (
        <section className="card stack-sm" aria-labelledby="rev-title">
          <div className="card-head">
            <h2 id="rev-title" className="card-title">
              수정 요청
            </h2>
            <span className={p.revision.remaining === 0 ? 'badge badge-red' : 'badge badge-gray'}>
              {p.revision.included === null
                ? `${p.revision.used}차 수정 정리됨`
                : `확정 ${p.revision.used} / 포함 ${p.revision.included}회`}
            </span>
          </div>
          {p.revision.remaining === 0 && <div className="notice">합의한 포함 회차가 모두 정리됐어요. 새 의견의 범위와 비용은 작업자와 확인해 주세요.</div>}
          <form className="stack-sm" onSubmit={(e) => void sendRevision(e)}>
            {p.tasks.length > 0 && (
              <div className="stack-xs">
                <label className="field-label" htmlFor="revision-task-select">해당 단계 (선택)</label>
                <CustomSelect
                  id="revision-task-select"
                  aria-label="해당 단계 (선택)"
                  triggerClassName="input"
                  value={revisionTaskId}
                  onChange={(e) => setRevision({ ...revision, taskId: e.target.value })}
                >
                  <option value="">전체 / 단계 선택 안 함</option>
                  {p.tasks.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.title}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            )}
            <textarea
              className="input"
              rows={3}
              value={text}
              onChange={(e) => {
                setRevision({ ...revision, text: e.target.value })
                setSent(false)
              }}
              maxLength={2000}
              placeholder="수정해 주실 내용을 적어 주세요. 어느 단계의 어떤 부분인지 함께 적어 주시면 좋아요."
              aria-label="수정 요청 내용"
            />
            <div>
              <button
                type="submit"
                className="btn btn-primary"
                disabled={actions.revision.isPending || !text.trim()}
              >
                의견 보내기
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
                  <strong>{r.round_no == null ? `${r.seq}번 의견` : `${r.round_no}차 수정`}</strong> <span className="muted small">{stamp(r.created_at)}</span>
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
          <ul className="pub-inv-list">
            {p.invoices.map((i) => (
              <li key={i.invoice_no} className="pub-inv-row">
                <div className="pub-inv-info">
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{i.invoice_no}</strong>
                    <span className={i.status === 'paid' ? 'badge badge-green' : 'badge badge-amber'}>
                      {i.status === 'paid' ? '입금 완료' : '입금 대기'}
                    </span>
                  </div>
                  <span className="muted small">
                    {formatWon(i.total)}
                    {i.due_date && i.status !== 'paid' ? ` · 입금 예정 ${formatFullDate(i.due_date)}` : ''}
                  </span>
                </div>
                {i.id && (
                  <a href={`/api/v1/public/p/${token}/invoices/${i.id}/pdf`} className="btn btn-secondary btn-sm pub-inv-pdf">
                    PDF 내려받기
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
      </main>
    </div>
  )
}
