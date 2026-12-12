import { CustomSelect } from '@/components/ui/custom-select'
import { useRef, useState, type FormEvent, type ReactNode } from 'react'
import { ImagePlus } from 'lucide-react'

import { messageOf } from '../api/messages'
import {
  useDealEngine,
  useProposePhotoOverage,
  useProposeRevisionChange,
  useUpdateRatePlan,
} from '../api/dealEngine'
import type { Task } from '../api/projects'
import {
  useAddFeedback,
  useAttachmentActions,
  useAttachments,
  useConvertFeedbackToRevision,
  useDraftBoard,
  usePinActions,
  useProjectFeedback,
  useRevisionActions,
  useRevisions,
  useSelection,
  usePhotoSources,
  useSavePhotoSources,
  useUploadPhotoPreviews,
  useShareLink,
  useShareLinkActions,
  useViewEvents,
  type AttachmentKind,
} from '../api/sharing'
import { copyTextToClipboard } from '../lib/clipboard'
import { formatWon } from '../lib/format'
import { compressShots } from '../lib/shots'
import { eulReul, withIGa } from '../lib/korean'
import { PinnedImage } from './PinnedImage'
import { AttachmentPhotoLink } from './ImageLightbox'
import { PhotoPreviewGallery } from './PhotoPreviewGallery'
import { EmptyState, LoadError, Loading } from './ui'
import { resizePhotoPreview } from '../lib/imageResize'
import { showToast } from '../lib/toast'
import { TextField } from './Field'
import { Button } from './ui/button'

const stamp = (iso: string) => {
  const d = new Date(iso)
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
const errorText = (e: unknown) => (e ? messageOf(e) : null)

// ---------------------------------------------------------------- 공유 링크
export function ShareCard({ projectId }: { projectId: string }) {
  const state = useShareLink(projectId)
  const actions = useShareLinkActions(projectId)
  const events = useViewEvents(projectId)
  const [fresh, setFresh] = useState<string | null>(null) // 방금 만든 토큰 (원문은 이때만 볼 수 있다)
  const [copied, setCopied] = useState(false)
  const [confirmRevoke, setConfirmRevoke] = useState(false)
  const [confirmRegenerate, setConfirmRegenerate] = useState(false)

  const link = state.data?.link ?? null
  const url = fresh ? `${window.location.origin}/share/${fresh}` : null
  const lastOpen = events.data?.find((e) => e.kind === 'open')

  const copy = async () => {
    if (!url) return
    const copied = await copyTextToClipboard(url)
    setCopied(copied)
    if (copied) window.setTimeout(() => setCopied(false), 3000)
  }
  const make = (kind: 'create' | 'regenerate') =>
    actions[kind].mutate(undefined, {
      onSuccess: (l) => {
        setFresh(l.token ?? null)
        setCopied(false)
        setConfirmRegenerate(false)
      },
    })

  return (
    <section className="card" aria-labelledby="share-title">
      <div className="card-head">
        <h2 id="share-title" className="card-title">
          클라이언트 공유 링크
        </h2>
        {link && <span className="badge badge-green">공유 중</span>}
      </div>
      {state.isPending ? (
        <Loading />
      ) : state.isError ? (
        <LoadError error={state.error} onRetry={() => void state.refetch()} />
      ) : !link ? (
        <div className="stack-sm">
          <p className="muted">링크를 받은 클라이언트는 가입 없이 진행 상황·결과물을 보고 피드백과 수정 요청을 남길 수 있어요.</p>
          <div>
            <button type="button" className="btn btn-primary" disabled={actions.create.isPending} onClick={() => make('create')}>
              공유 링크 만들기
            </button>
          </div>
        </div>
      ) : (
        <div className="stack-sm">
          {url ? (
            <div className="inline-add">
              <input className="input" readOnly value={url} aria-label="공유 링크" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className={copied ? 'btn btn-primary' : 'btn btn-secondary'} onClick={() => void copy()}>
                {copied ? '✓ 복사했어요' : '링크 복사'}
              </button>
            </div>
          ) : (
            <p className="muted small">보안을 위해 링크 주소는 만들 때 한 번만 보여 줘요. 잃어버렸다면 다시 발급해 주세요.</p>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              checked={link.allow_feedback}
              onChange={(e) => actions.update.mutate({ allow_feedback: e.target.checked })}
            />
            <span>클라이언트가 피드백·수정 요청을 남길 수 있어요</span>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={link.show_invoices}
              onChange={(e) => actions.update.mutate({ show_invoices: e.target.checked })}
            />
            <span>발행된 인보이스를 보여 줘요</span>
          </label>
          <p className="muted small">
            {lastOpen ? `마지막으로 연 시각: ${stamp(lastOpen.created_at)}` : '아직 아무도 열어 보지 않았어요.'}
          </p>
          <div className="head-actions">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={actions.regenerate.isPending}
              onClick={() => (confirmRegenerate ? make('regenerate') : setConfirmRegenerate(true))}
            >
              {confirmRegenerate ? '이미 보낸 링크가 열리지 않아요. 계속할까요?' : '다시 발급 (이전 링크 무효)'}
            </button>
            <button
              type="button"
              className="btn btn-danger-text btn-sm"
              disabled={actions.revoke.isPending}
              onClick={() =>
                confirmRevoke
                  ? actions.revoke.mutate(undefined, { onSuccess: () => { setFresh(null); setConfirmRevoke(false) } })
                  : setConfirmRevoke(true)
              }
            >
              {confirmRevoke ? '정말 공유를 끌까요?' : '공유 끄기'}
            </button>
          </div>
        </div>
      )}
      {errorText(actions.create.error ?? actions.regenerate.error ?? actions.update.error ?? actions.revoke.error) && (
        <p className="field-error" role="alert">
          {errorText(actions.create.error ?? actions.regenerate.error ?? actions.update.error ?? actions.revoke.error)}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- 피드백·확인 기록
export function FeedbackCard({ projectId, tasks }: { projectId: string; tasks: Task[] }) {
  const feedback = useProjectFeedback(projectId)
  const events = useViewEvents(projectId)
  const add = useAddFeedback(projectId)
  const convert = useConvertFeedbackToRevision(projectId)
  const [convertedIds, setConvertedIds] = useState<Record<string, boolean>>({})
  const [taskId, setTaskId] = useState('')
  const [body, setBody] = useState('')

  const titleOf = (id: string) => tasks.find((t) => t.id === id)?.title ?? '삭제된 단계'
  const acks = (events.data ?? []).filter((e) => e.kind === 'stage_ack')

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const target = taskId || tasks[0]?.id
    if (!target || !body.trim()) return
    add.mutate({ taskId: target, body: body.trim() }, { onSuccess: () => setBody('') })
  }

  return (
    <section className="card" aria-labelledby="feedback-title">
      <div className="card-head">
        <h2 id="feedback-title" className="card-title">
          피드백·확인 기록
        </h2>
        <span className="muted small">수정·삭제할 수 없는 기록이에요</span>
      </div>
      {feedback.isPending ? (
        <Loading />
      ) : feedback.isError ? (
        <LoadError error={feedback.error} onRetry={() => void feedback.refetch()} />
      ) : (feedback.data ?? []).length === 0 && acks.length === 0 ? (
        <EmptyState title="아직 기록이 없어요." />
      ) : (
        <ul className="row-list">
          {[
            ...(feedback.data ?? []).map((f) => ({ at: f.created_at, key: f.id, node: (
              <>
                <span className={f.author_role === 'client' ? 'badge badge-blue' : 'badge badge-gray'}>
                  {f.author_role === 'client' ? '클라이언트' : '나'}
                </span>{' '}
                <strong>{f.author_name}</strong> · {titleOf(f.task_id)}
                {f.author_role === 'client' && (
                  <>
                    {' '}
                    <button
                      type="button"
                      className="link-button small"
                      disabled={convert.isPending || convertedIds[f.id]}
                      onClick={() =>
                        convert.mutate(f.id, {
                          onSuccess: () => setConvertedIds((prev) => ({ ...prev, [f.id]: true })),
                        })
                      }
                    >
                      {convertedIds[f.id] ? '✓ 수정 요청 등록됨' : '수정 요청으로 등록'}
                    </button>
                  </>
                )}
                <p>{f.body}</p>
              </>
            ) })),
            ...acks.map((a) => ({ at: a.created_at, key: a.id, node: (
              <span className="muted">
                ✓ {withIGa(a.viewer_name ?? '클라이언트')} {a.task_id ? `‘${titleOf(a.task_id)}’${eulReul(titleOf(a.task_id))}` : '단계를'} 확인했어요
              </span>
            ) })),
          ]
            .sort((a, b) => b.at.localeCompare(a.at))
            .map((row) => (
              <li key={row.key}>
                <span className="muted small">{stamp(row.at)}</span>
                <div>{row.node}</div>
              </li>
            ))}
        </ul>
      )}
      {tasks.length > 0 && (
        <form className="inline-add" onSubmit={submit}>
          <CustomSelect triggerClassName="input" value={taskId || tasks[0]?.id} onChange={(e) => setTaskId(e.target.value)} aria-label="단계">
            {tasks.map((t) => (
              <option key={t.id} value={t.id}>
                {t.title}
              </option>
            ))}
          </CustomSelect>
          <input
            className="input"
            value={body}
            onChange={(e) => {
              setBody(e.target.value)
              if (add.error) add.reset()
            }}
            maxLength={2000}
            placeholder="답변·메모 남기기"
            aria-label="답변"
          />
          <button type="submit" className="btn btn-secondary" disabled={add.isPending || !body.trim()}>
            남기기
          </button>
        </form>
      )}
      {add.isError && (
        <p className="field-error" role="alert">
          {messageOf(add.error)}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- 수정 요청 카운터
export function RevisionCard({ projectId, included }: { projectId: string; included: number | null }) {
  const state = useRevisions(projectId)
  const actions = useRevisionActions(projectId)
  const proposeChange = useProposeRevisionChange(projectId)
  const [excluding, setExcluding] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [quoting, setQuoting] = useState<string | null>(null)
  const [quote, setQuote] = useState({ title: '추가 수정', amount: '' })
  const [proposing, setProposing] = useState<string | null>(null)
  const [proposal, setProposal] = useState({ title: '추가 수정 변경 합의', amount: '', days: '0' })
  const [proposedIds, setProposedIds] = useState<Record<string, boolean>>({})
  const [selectedPending, setSelectedPending] = useState<string[]>([])

  if (state.isPending) return <Loading />
  if (state.isError) {
    return (
      <section className="card" aria-labelledby="revision-title">
        <div className="card-head">
          <h2 id="revision-title" className="card-title">
            수정 의견
          </h2>
        </div>
        <LoadError error={state.error} onRetry={() => void state.refetch()} />
      </section>
    )
  }
  const { counter, requests, quotes } = state.data
  const pendingSelected = selectedPending.filter((id) =>
    requests.some((request) => request.id === id && request.round_no == null && !request.excluded_at),
  )

  return (
    <section className="card" aria-labelledby="revision-title">
      <div className="card-head">
        <h2 id="revision-title" className="card-title">
          수정 의견
        </h2>
        <span className={included !== null && counter.used > included ? 'badge badge-red' : 'badge badge-gray'}>
          {included === null ? `${counter.used}차 정리됨` : `확정 ${counter.used} / 포함 ${included}회`}
        </span>
      </div>
      {requests.some((request) => request.round_no == null && !request.excluded_at) && <div className="revision-group-actions">
        <p className="muted small">같은 결과물에 대한 의견을 선택해 한 차례 수정으로 묶으세요. 오류나 새 작업은 별도로 판단할 수 있습니다.</p>
        <Button size="sm" disabled={pendingSelected.length === 0 || actions.group.isPending} onClick={() => actions.group.mutate(pendingSelected, { onSuccess: () => setSelectedPending([]) })}>
          {pendingSelected.length}건을 한 차례 수정으로 묶기
        </Button>
      </div>}
      {requests.length === 0 ? (
        <EmptyState title="수정 요청이 아직 없어요." />
      ) : (
        <ul className="row-list">
          {requests.map((r) => (
            <li key={r.id}>
              <div>
                {r.round_no == null && !r.excluded_at && <label className="revision-pending-checkbox">
                  <input type="checkbox" aria-label={`${r.seq}번 의견 선택`} checked={selectedPending.includes(r.id)} onChange={(e) => setSelectedPending((current) => e.target.checked ? [...current, r.id] : current.filter((id) => id !== r.id))} />
                  <span>수정 회차에 묶기</span>
                </label>}
                <strong>{r.round_no == null ? `${r.seq}번 의견` : `${r.round_no}차 수정`}</strong> · {r.requester_name} <span className="muted small">{stamp(r.created_at)}</span>{' '}
                {r.over_limit && <span className="badge badge-red">포함 횟수 초과</span>}{' '}
                {r.excluded_at && (
                  <>
                    <span className="badge badge-gray">카운트 제외</span>
                    {r.excluded_reason && (
                      <span className="muted small" style={{ overflowWrap: 'anywhere' }}>
                        {' '}
                        · {r.excluded_reason}
                      </span>
                    )}
                  </>
                )}
                <p>{r.body}</p>
                {!r.excluded_at &&
                  (excluding === r.id ? (
                    <form
                      className="inline-add"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (actions.exclude.isPending || !reason.trim()) return
                        actions.exclude.mutate({ id: r.id, reason: reason.trim() }, { onSuccess: () => { setExcluding(null); setReason('') } })
                      }}
                    >
                      <input className="input" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="제외 사유" maxLength={200} aria-label="제외 사유" autoFocus />
                      <button type="submit" className="btn btn-secondary btn-sm" disabled={actions.exclude.isPending || !reason.trim()}>
                        제외
                      </button>
                    </form>
                  ) : (
                    <button type="button" className="link-button" onClick={() => setExcluding(r.id)}>
                      카운트에서 제외
                    </button>
                  ))}{' '}
                {r.over_limit && (
                  quoting === r.id ? (
                    <form
                      className="inline-add"
                      onSubmit={(e) => {
                        e.preventDefault()
                        if (actions.quote.isPending || !quote.amount || !quote.title.trim()) return
                        actions.quote.mutate(
                          { title: quote.title.trim(), amount: quote.amount, revision_request_id: r.id },
                          {
                            onSuccess: () => {
                              setQuoting(null)
                              setQuote({ title: '추가 수정', amount: '' })
                            },
                          },
                        )
                      }}
                    >
                      <input className="input" value={quote.title} onChange={(e) => setQuote({ ...quote, title: e.target.value })} aria-label="견적 제목" />
                      <input className="input" inputMode="numeric" value={quote.amount} onChange={(e) => setQuote({ ...quote, amount: e.target.value.replace(/\D/g, '') })} placeholder="금액(원)" aria-label="견적 금액" />
                      <button type="submit" className="btn btn-primary btn-sm" disabled={actions.quote.isPending || !quote.amount || !quote.title.trim()}>
                        견적 저장
                      </button>
                    </form>
                  ) : (
                    <button type="button" className="link-button" onClick={() => setQuoting(r.id)}>
                      추가 견적 작성
                    </button>
                  )
                )}
                {!r.excluded_at && (
                  <>
                    {' '}
                    {proposedIds[r.id] ? (
                      <span className="badge badge-green">✓ 변경 합의안 제안됨</span>
                    ) : proposing === r.id ? (
                      <form
                        className="inline-add"
                        onSubmit={(e) => {
                          e.preventDefault()
                          if (proposeChange.isPending || !proposal.title.trim()) return
                          proposeChange.mutate(
                            {
                              revisionId: r.id,
                              title: proposal.title.trim(),
                              amount_delta: proposal.amount || '0',
                              due_date_delta_days: Number(proposal.days) || 0,
                            },
                            {
                              onSuccess: () => {
                                setProposing(null)
                                setProposedIds((prev) => ({ ...prev, [r.id]: true }))
                              },
                            },
                          )
                        }}
                      >
                        <input
                          className="input"
                          value={proposal.title}
                          onChange={(e) => setProposal({ ...proposal, title: e.target.value })}
                          placeholder="변경 합의 제목"
                          aria-label="변경 합의 제목"
                        />
                        <input
                          className="input input-sm"
                          inputMode="numeric"
                          value={proposal.amount}
                          onChange={(e) => setProposal({ ...proposal, amount: e.target.value.replace(/\D/g, '') })}
                          placeholder="추가 금액(원)"
                          aria-label="변경 합의 금액"
                        />
                        <input
                          className="input input-sm"
                          type="number"
                          value={proposal.days}
                          onChange={(e) => setProposal({ ...proposal, days: e.target.value })}
                          placeholder="납기(+일)"
                          aria-label="납기 변동 일수"
                        />
                        <button type="submit" className="btn btn-primary btn-sm" disabled={proposeChange.isPending || !proposal.title.trim()}>
                          변경안 제안
                        </button>
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => setProposing(null)}>
                          취소
                        </button>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className="link-button"
                        onClick={() => {
                          setProposing(r.id)
                          setProposal({ title: `수정 #${r.seq} 추가 변경 합의`, amount: '', days: '0' })
                        }}
                      >
                        변경 합의안으로 전환
                      </button>
                    )}
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      {quotes.length > 0 && (
        <>
          <h3 className="list-subhead">추가 견적</h3>
          <ul className="row-list">
            {quotes.map((q) => (
              <li key={q.id}>
                <strong>{q.title}</strong> · {formatWon(q.amount)}
              </li>
            ))}
          </ul>
        </>
      )}
      {errorText(actions.group.error ?? actions.exclude.error ?? actions.quote.error ?? proposeChange.error) && (
        <p className="field-error" role="alert">
          {errorText(actions.group.error ?? actions.exclude.error ?? actions.quote.error ?? proposeChange.error)}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- 첨부 (자료·파일)
const KIND_LABEL: Record<AttachmentKind, string> = { deliverable: '결과물', draft: '시안', evidence: '증빙', other: '기타' }
/** 종류를 고를 때 보이는 한 줄 안내. 시안·결과물·검수가 헷갈리지 않게 각자 쓰임을 알려 준다 */
const KIND_HINT: Record<AttachmentKind, string> = {
  draft: '고객이 공유 페이지에서 고르고, 이미지면 핀으로 의견을 남길 수 있어요.',
  deliverable: "고객에게 보여 주기만 해요. 승인이 필요하면 위의 '검수 요청'으로 보내 주세요.",
  evidence: '나만 볼 수 있어요. 세금계산서·영수증 같은 기록용이에요.',
  other: '나만 볼 수 있어요.',
}
const KIND_BADGE: Record<AttachmentKind, string> = {
  deliverable: 'badge badge-green',
  draft: 'badge badge-blue',
  evidence: 'badge badge-amber',
  other: 'badge badge-gray',
}
const DOC_TYPES = [
  ['tax_invoice', '세금계산서'],
  ['cash_receipt', '현금영수증'],
  ['receipt', '영수증'],
  ['contract_copy', '계약서 사본'],
  ['other', '기타'],
] as const

export function AttachmentsCard({ projectId, tasks, jobType }: { projectId: string; tasks: Task[]; jobType?: string }) {
  const list = useAttachments(projectId)
  const actions = useAttachmentActions(projectId)
  const fileRef = useRef<HTMLInputElement>(null)
  const [pickedKind, setKind] = useState<AttachmentKind>('deliverable')
  // 시안 보드가 보이면(디자인이거나 시안이 이미 있으면) 시안은 위의 시안 보드에서 올리고 관리한다
  const draftsOnBoard = jobType === 'design' || (list.data ?? []).some((a) => a.kind === 'draft')
  const kind: AttachmentKind = draftsOnBoard && pickedKind === 'draft' ? 'deliverable' : pickedKind
  const kinds = (['deliverable', 'draft', 'evidence', 'other'] as const).filter((k) => !(draftsOnBoard && k === 'draft'))
  const files = (list.data ?? []).filter((a) => !(draftsOnBoard && a.kind === 'draft'))
  const [taskId, setTaskId] = useState('')
  const [docType, setDocType] = useState('')
  const [issuedOn, setIssuedOn] = useState('')
  const [amount, setAmount] = useState('')
  const [title, setTitle] = useState('')
  const [url, setUrl] = useState('')
  const [memo, setMemo] = useState('')
  const hasPhotoCaption = kind === 'deliverable' || kind === 'draft'
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)

  const [linkError, setLinkError] = useState<string | null>(null)
  const error = linkError ?? errorText(actions.addFile.error ?? actions.addLink.error ?? actions.remove.error)
  // 올린 뒤에는 단계·증빙 정보를 비운다. 다음 자료에 이전 단계가 따라붙지 않게 한다 (종류는 유지)
  const resetForm = () => {
    setTitle('')
    setUrl('')
    setMemo('')
    setTaskId('')
    setDocType('')
    setIssuedOn('')
    setAmount('')
    setLinkError(null)
  }

  // 새 시도를 시작하면 이전 시도의 오류 문구를 지운다
  const clearErrors = () => {
    setLinkError(null)
    actions.addFile.reset()
    actions.addLink.reset()
    actions.remove.reset()
  }

  const onFile = () => {
    const file = fileRef.current?.files?.[0]
    if (!file) return
    clearErrors()
    const form = new FormData()
    form.append('file', file)
    form.append('kind', kind)
    if (hasPhotoCaption && memo.trim()) form.append('memo', memo.trim())
    if (title.trim()) form.append('title', title.trim())
    if (taskId) form.append('task_id', taskId)
    if (kind === 'evidence') {
      if (docType) form.append('doc_type', docType)
      if (issuedOn) form.append('issued_on', issuedOn)
      if (amount) form.append('amount', amount)
    }
    actions.addFile.mutate(form, {
      onSuccess: resetForm,
      onSettled: () => {
        if (fileRef.current) fileRef.current.value = '' // 같은 파일을 다시 고를 수 있게
      },
    })
  }
  const onLink = (e: FormEvent) => {
    e.preventDefault()
    clearErrors()
    if (!/^https?:\/\//i.test(url.trim())) {
      setLinkError('http:// 또는 https://로 시작하는 주소를 넣어 주세요.')
      return
    }
    actions.addLink.mutate(
      { title: title.trim() || url.trim(), url: url.trim(), kind, task_id: taskId || null },
      { onSuccess: resetForm },
    )
  }

  return (
    <section className="card" aria-labelledby="attach-title">
      <div className="card-head">
        <div>
          <h2 id="attach-title" className="card-title">
            자료·파일
          </h2>
          <p className="muted small" style={{ margin: '2px 0 0' }}>
            {draftsOnBoard
              ? '결과물은 클라이언트 공유 페이지에 공개되고, 증빙·기타는 나만 볼 수 있어요. 시안은 위의 시안 보드에서 올려요.'
              : '결과물·시안은 클라이언트 공유 페이지에 공개되고, 증빙·기타는 나만 볼 수 있어요.'}
          </p>
        </div>
        {files.length > 0 && <span className="badge badge-gray">{files.length}건</span>}
      </div>
      {list.isPending ? (
        <Loading />
      ) : list.isError ? (
        <LoadError error={list.error} onRetry={() => void list.refetch()} />
      ) : files.length === 0 ? (
        <EmptyState title="올린 자료가 없어요." />
      ) : (
        <ul className="attach-list">
          {files.map((a) => {
            const fileUrl = `/api/v1/attachments/${a.id}/file`
            return (
              <li key={a.id} className="attach-item">
                <div className="attach-main">
                  <span className={KIND_BADGE[a.kind]}>
                    {KIND_LABEL[a.kind]}
                  </span>
                  <div className="attach-info">
                    <AttachmentPhotoLink attachment={a} caption={a.memo ?? undefined} fileUrl={`${fileUrl}?download=true`} previewUrl={fileUrl} className="attach-link">
                      {a.url ? (
                        <a href={a.url} target="_blank" rel="noopener noreferrer" className="attach-link">
                          {a.title} ↗
                        </a>
                      ) : (
                        <a href={`${fileUrl}?download=true`} className="attach-link">
                          {a.title}
                        </a>
                      )}
                    </AttachmentPhotoLink>
                    {(a.task_id || a.amount) && (
                      <span className="muted small">
                        {a.task_id ? tasks.find((t) => t.id === a.task_id)?.title : ''}
                        {a.task_id && a.amount ? ' · ' : ''}
                        {a.amount ? formatWon(a.amount) : ''}
                      </span>
                    )}
                  </div>
                </div>
                <div className="attach-actions">
                  {confirmDelete === a.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger-text btn-sm"
                        disabled={actions.remove.isPending}
                        onClick={() => {
                          clearErrors()
                          actions.remove.mutate(a.id, { onSettled: () => setConfirmDelete(null) })
                        }}
                      >
                        정말 삭제
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmDelete(null)}>
                        취소
                      </button>
                    </>
                  ) : (
                    <button type="button" className="link-button small" onClick={() => setConfirmDelete(a.id)}>
                      삭제
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <form className="attach-panel" onSubmit={onLink}>
        <div className="period-segmented" role="tablist" aria-label="자료 종류">
          {kinds.map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              className={kind === k ? 'period-tab is-active' : 'period-tab'}
              onClick={() => setKind(k)}
            >
              {KIND_LABEL[k]}
            </button>
          ))}
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {KIND_HINT[kind]}
        </p>

        <div className="form-grid">
          <div className="field">
            <label className="field-label" htmlFor="attach-title-input">
              제목 (선택)
            </label>
            <input
              id="attach-title-input"
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="예: 1차 시안 PDF, 세금계산서"
              maxLength={200}
            />
          </div>
          <div className="field">
            <label className="field-label" htmlFor="attach-task-select">
              연결할 단계 (선택)
            </label>
            <CustomSelect id="attach-task-select" triggerClassName="input" value={taskId} onChange={(e) => setTaskId(e.target.value)}>
              <option value="">단계 선택 안 함</option>
              {tasks.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </CustomSelect>
          </div>
          {kind === 'evidence' && (
            <>
              <div className="field">
                <label className="field-label" htmlFor="attach-doctype">
                  증빙 종류
                </label>
                <CustomSelect id="attach-doctype" triggerClassName="input" value={docType} onChange={(e) => setDocType(e.target.value)}>
                  <option value="">선택 안 함</option>
                  {DOC_TYPES.map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </CustomSelect>
              </div>
              <TextField label="발행일" type="date" value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
              <div className="field span-2">
                <label className="field-label" htmlFor="attach-amount">
                  금액 (원)
                </label>
                <input
                  id="attach-amount"
                  className="input"
                  inputMode="numeric"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value.replace(/\D/g, ''))}
                  placeholder="예: 1500000"
                />
              </div>
            </>
          )}
        </div>

        {hasPhotoCaption && (
          <label className="field">
            <span className="field-label">사진 설명(캡션)</span>
            <input className="input" value={memo} onChange={(e) => setMemo(e.target.value)} maxLength={300} />
          </label>
        )}
        <div className="attach-upload-row">
          <input
            ref={fileRef}
            type="file"
            className="visually-hidden"
            id="attach-file"
            disabled={actions.addFile.isPending}
            onChange={onFile}
          />
          <label htmlFor="attach-file" className="attach-dropzone" aria-disabled={actions.addFile.isPending}>
            <strong>{actions.addFile.isPending ? '파일 올리는 중…' : '+ 파일 선택해서 올리기'}</strong>
            <span className="muted small">PDF, 이미지, 문서, 압축 파일 등</span>
          </label>
          <div className="inline-add" style={{ flex: 1 }}>
            <input
              className="input"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="또는 https:// 외부 링크 붙여넣기"
              aria-label="링크"
            />
            <button type="submit" className="btn btn-secondary" disabled={!url.trim() || actions.addLink.isPending}>
              링크 추가
            </button>
          </div>
        </div>
      </form>
      {error && (
        <p className="field-error" role="alert">
          {error}
        </p>
      )}
    </section>
  )
}

// ---------------------------------------------------------------- 사진 셀렉
export function SelectionCard({ projectId }: { projectId: string }) {
  const state = useSelection(projectId)
  const sources = usePhotoSources(projectId)
  const saveSources = useSavePhotoSources(projectId)
  const uploadPreviews = useUploadPhotoPreviews(projectId)
  const engine = useDealEngine(projectId)
  const updateRatePlan = useUpdateRatePlan(projectId)
  const proposeOverage = useProposePhotoOverage(projectId)
  const [catalogEditing, setCatalogEditing] = useState(false)
  const [sourceFolder, setSourceFolder] = useState('원본')
  const [dragOver, setDragOver] = useState(false)
  const [resizingNote, setResizingNote] = useState<string | null>(null)
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const quote = useRevisionActions(projectId).quote
  const [unitPrice, setUnitPrice] = useState('')
  const [copied, setCopied] = useState(false)
  const [quoted, setQuoted] = useState(false)
  const [overageProposed, setOverageProposed] = useState(false)
  const [rateSaved, setRateSaved] = useState(false)

  const handlePreviewFiles = async (rawFiles: FileList | File[]) => {
    const pickedList = Array.from(rawFiles).filter((f) => /\.(jpe?g|png|webp)$/i.test(f.name))
    if (pickedList.length === 0) {
      showToast('JPG, PNG, WebP 이미지 파일만 미리보기로 올릴 수 있어요.', { tone: 'warning' })
      return
    }
    const batch = pickedList.slice(0, 60)
    setResizingNote(`경량화 준비 중… (0/${batch.length})`)
    const resized: File[] = []
    for (let idx = 0; idx < batch.length; idx += 1) {
      setResizingNote(`경량화 중… (${idx + 1}/${batch.length})`)
      resized.push(await resizePhotoPreview(batch[idx]!))
    }
    setResizingNote(`업로드 중… (${resized.length}장)`)
    uploadPreviews.mutate(
      { source: sourceFolder, files: resized },
      {
        onSuccess: () => {
          setResizingNote(null)
          showToast(`미리보기 사진 ${resized.length}장을 등록했어요.`, { tone: 'info' })
        },
        onError: () => {
          setResizingNote(null)
        },
      },
    )
  }

  const head = (badge?: ReactNode) => (
    <div className="card-head">
      <h2 id="selection-title" className="card-title">
        사진 셀렉
      </h2>
      {badge}
    </div>
  )

  if (state.isPending) return <Loading />
  if (state.isError) {
    return (
      <section className="card" aria-labelledby="selection-title">
        {head()}
        <LoadError error={state.error} onRetry={() => void state.refetch()} />
      </section>
    )
  }
  const { included, current, over } = state.data
  const sourceFiles = sources.data?.files ?? []
  const history = state.data.history ?? []
  const copy = async () => {
    if (!current) return
    const text = current.files?.length
      ? current.files.map((file) => `${file.source}/${file.filename}`).join('\n')
      : current.numbers.join(', ')
    setCopied(await copyTextToClipboard(text))
  }
  const savedUnit = engine.data?.scope_versions[0]?.rate_plan?.extra_shot_unit_price
  const savedUnitStr = savedUnit !== undefined && savedUnit !== null ? String(savedUnit).replace(/\D/g, '') : ''
  const effectiveUnit = unitPrice || savedUnitStr
  const amount = effectiveUnit ? String(Number(effectiveUnit) * over) : ''
  const pickedNames = new Set((current?.files ?? []).map((f) => `${f.source}/${f.filename}`))

  return (
    <section className="card stack-sm photo-selection-card" aria-labelledby="selection-title">
      {head(
        <span className={over > 0 ? 'badge badge-red mono-num' : 'badge badge-info mono-num'}>
          {included === null
            ? `${current?.count ?? 0}컷 선택 · 포함 컷 수 미설정`
            : `${current?.count ?? 0} / ${included}컷`}
        </span>,
      )}
      <div className="photo-kpi-strip" aria-label="사진 셀렉 요약">
        <div className="photo-kpi">
          <span>포함 컷</span>
          <strong className="mono-num">{included === null ? '미설정' : `${included}컷`}</strong>
        </div>
        <div className="photo-kpi">
          <span>현재 선택</span>
          <strong className="mono-num">{current?.count ?? 0}컷</strong>
        </div>
        <div className={`photo-kpi${over > 0 ? ' is-warn' : ''}`}>
          <span>초과 컷</span>
          <strong className="mono-num">{over}컷</strong>
        </div>
      </div>

      <div
        className={`photo-dropzone${dragOver ? ' is-dragover' : ''}`}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={(e) => {
          e.preventDefault()
          setDragOver(false)
          if (e.dataTransfer.files?.length) void handlePreviewFiles(e.dataTransfer.files)
        }}
      >
        <div className="photo-dropzone-copy">
          <strong className="pf-badge-icon">
            <ImagePlus size={15} strokeWidth={2} aria-hidden="true" />
            <span>셀렉용 미리보기 사진 올리기</span>
          </strong>
          <p className="muted small" style={{ margin: 0 }}>
            JPG·PNG·WebP를 끌어다 놓으면 썸네일이 만들어지고 파일명이 목록에 연결돼요. RAW 원본은 따로 보관하세요.
          </p>
        </div>
        <div className="photo-dropzone-controls">
          <input
            className="input input-sm"
            value={sourceFolder}
            onChange={(e) => setSourceFolder(e.target.value)}
            maxLength={120}
            placeholder="카메라·폴더명 (예: CameraA)"
            aria-label="미리보기 카메라·폴더명"
            style={{ width: 150 }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            multiple
            hidden
            onChange={(e) => {
              if (e.target.files?.length) void handlePreviewFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={uploadPreviews.isPending || Boolean(resizingNote)}
            onClick={() => fileInputRef.current?.click()}
          >
            {resizingNote ?? '미리보기 사진 선택'}
          </button>
        </div>
        {uploadPreviews.error && (
          <p className="field-error" role="alert" style={{ margin: 0, width: '100%' }}>
            {messageOf(uploadPreviews.error)}
          </p>
        )}
      </div>

      <div className="notice stack-xs">
        <div className="card-head" style={{ margin: 0 }}>
          <h3 style={{ margin: 0, fontSize: '0.92rem' }}>원본 파일 목록</h3>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCatalogEditing((editingNow) => !editingNow)}>
            {catalogEditing ? '목록 편집 닫기' : '텍스트 목록 직접 관리'}
          </button>
        </div>
        <p className="muted small" style={{ margin: 0 }}>
          {sources.isPending ? '목록을 불러오는 중…' : `등록된 파일 ${sourceFiles.length}개`}
        </p>
        {sources.error && <p className="field-error">{messageOf(sources.error)}</p>}
        {!sources.isPending && catalogEditing && (
          <form
            key={sourceFiles.map((file) => file.id).join(',')}
            className="stack-sm"
            onSubmit={(e) => {
              e.preventDefault()
              const raw = String(new FormData(e.currentTarget).get('catalog') ?? '')
              saveSources.mutate(raw, { onSuccess: () => setCatalogEditing(false) })
            }}
          >
            <label>
              원본 파일명 (한 줄에 하나, 카메라/파일명 권장)
              <textarea
                className="input mono-num"
                name="catalog"
                rows={6}
                required
                defaultValue={sourceFiles.map((file) => `${file.source}/${file.filename}`).join('\n')}
                placeholder={'CameraA/IMG_0001.CR2\nCameraB/IMG_0001.CR2'}
              />
            </label>
            <p className="field-hint">목록을 바꿔도 같은 파일명의 미리보기와 이전 셀렉 기록은 남습니다.</p>
            <button type="submit" className="btn btn-primary btn-sm" disabled={saveSources.isPending}>
              {saveSources.isPending ? '저장 중…' : '파일 목록 저장'}
            </button>
            {saveSources.error && <p className="field-error" role="alert">{messageOf(saveSources.error)}</p>}
          </form>
        )}
        {sourceFiles.length > 0 && (
          <PhotoPreviewGallery
            files={sourceFiles}
            previewUrlOf={(id) => `/api/v1/projects/${projectId}/photo-sources/${id}/preview`}
            included={included}
            selectedLabels={pickedNames}
          />
        )}
      </div>
      {!current ? (
        <EmptyState title="아직 받은 셀렉이 없어요.">
          <p className="muted small">
            파일 목록을 올리면 공유 링크에서 고객이 사진을 고를 수 있어요.
          </p>
        </EmptyState>
      ) : (
        <>
          <p className="muted small">
            {current.requester_name} · {stamp(current.created_at)}
          </p>
          <p className="selection-numbers">{current.files?.length ? current.files.map((file) => `${file.source}/${file.filename}`).join(', ') : compressShots(current.numbers)}</p>
          {current.note && <p className="small">메모: {current.note}</p>}
          <div>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copy()}>
              {copied ? '복사했어요' : '파일 목록 복사'}
            </button>
          </div>
          {over > 0 && (
            <div className="notice stack-xs">
              <span>
                포함된 {included}컷보다 <strong>{over}컷</strong> 더 골랐어요.
              </span>
              <form
                className="inline-add"
                onSubmit={(e) => {
                  e.preventDefault()
                  if (!amount || quote.isPending) return
                  quote.mutate(
                    { title: `추가 보정 ${over}컷`, amount },
                    {
                      onSuccess: () => {
                        setQuoted(true)
                        setUnitPrice('')
                      },
                    },
                  )
                }}
              >
                <input
                  className="input"
                  inputMode="numeric"
                  value={effectiveUnit ? Number(effectiveUnit).toLocaleString('ko-KR') : ''}
                  onChange={(e) => {
                    setUnitPrice(e.target.value.replace(/\D/g, '').slice(0, 9))
                    setQuoted(false)
                    setOverageProposed(false)
                    setRateSaved(false)
                  }}
                  placeholder="컷당 추가 금액(원)"
                  aria-label="컷당 추가 금액"
                />
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={!effectiveUnit || updateRatePlan.isPending}
                  onClick={() => {
                    if (!effectiveUnit) return
                    const currentPlan = engine.data?.scope_versions[0]?.rate_plan ?? {}
                    updateRatePlan.mutate(
                      { ...currentPlan, extra_shot_unit_price: Number(effectiveUnit) },
                      { onSuccess: () => setRateSaved(true) },
                    )
                  }}
                >
                  단가표 저장
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={!effectiveUnit || proposeOverage.isPending}
                  onClick={() => {
                    proposeOverage.mutate(
                      { selectionId: current.id, unit_price: effectiveUnit },
                      { onSuccess: () => setOverageProposed(true) },
                    )
                  }}
                >
                  {amount ? `${formatWon(amount)} 변경 합의안 제안` : '변경 합의안 제안'}
                </button>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={!amount || quote.isPending}>
                  {amount ? `${formatWon(amount)} 추가 견적` : '추가 견적'}
                </button>
              </form>
              {rateSaved && (
                <span className="muted small" role="status">
                  컷당 추가 단가({formatWon(effectiveUnit)})를 프로젝트 단가표에 저장했어요.
                </span>
              )}
              {overageProposed && (
                <span className="muted small" role="status">
                  초과 {over}컷 변경 합의안을 제안했어요. 고객이 수락하면 범위와 청구 항목에 자동 반영됩니다.
                </span>
              )}
              {quoted && (
                <span className="muted small" role="status">
                  추가 견적을 저장했어요. 인보이스 작성에서 추가 항목으로 불러올 수 있어요.
                </span>
              )}
            </div>
          )}
          {history.length > 0 && (
            <details>
              <summary className="muted small">이전 셀렉 {history.length}건</summary>
              <ul className="row-list">
                {history.map((h) => (
                  <li key={h.id}>
                    <span className="muted small">
                      {h.requester_name} · {stamp(h.created_at)} · {h.count}컷
                    </span>
                    <p className="small">{compressShots(h.numbers)}</p>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
      {errorText(quote.error ?? proposeOverage.error ?? updateRatePlan.error) ? (
        <p className="field-error" role="alert">
          {errorText(quote.error ?? proposeOverage.error ?? updateRatePlan.error)}
        </p>
      ) : null}
    </section>
  )
}

// ---------------------------------------------------------------- 시안 보드·핀 피드백
export function DraftBoardCard({ projectId, jobType }: { projectId: string; jobType: string }) {
  const board = useDraftBoard(projectId)
  const pinActions = usePinActions(projectId)
  const fileActions = useAttachmentActions(projectId)
  const draftFileRef = useRef<HTMLInputElement>(null)
  const [draftTitle, setDraftTitle] = useState('')
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null)
  const [active, setActive] = useState<string | null>(null)

  const uploadDraft = () => {
    const file = draftFileRef.current?.files?.[0]
    if (!file) return
    fileActions.remove.reset()
    const form = new FormData()
    form.append('file', file)
    form.append('kind', 'draft')
    if (draftTitle.trim()) form.append('title', draftTitle.trim())
    fileActions.addFile.mutate(form, {
      onSuccess: () => setDraftTitle(''),
      onSettled: () => {
        if (draftFileRef.current) draftFileRef.current.value = '' // 같은 파일을 다시 고를 수 있게
      },
    })
  }
  const fileError = errorText(fileActions.addFile.error ?? fileActions.remove.error)

  if (board.isPending) return <Loading />
  if (board.isError) {
    return (
      <section className="card" aria-labelledby="drafts-title">
        <h2 id="drafts-title" className="card-title">
          시안 보드
        </h2>
        <LoadError error={board.error} onRetry={() => void board.refetch()} />
      </section>
    )
  }
  const { drafts, choice } = board.data
  const history = board.data.history ?? []
  // 디자인이 아닌 직군은 시안을 올렸을 때만 보여 준다
  if (drafts.length === 0 && jobType !== 'design') return null

  return (
    <section className="card stack-sm" aria-labelledby="drafts-title">
      <div className="card-head">
        <h2 id="drafts-title" className="card-title">
          시안 보드
        </h2>
        {choice && <span className="badge badge-green">선택: {choice.draft_title}</span>}
      </div>
      {choice && (
        <p className="muted small">
          {choice.chooser_name}님이 {stamp(choice.created_at)}에 <strong>{choice.draft_title}</strong>(으)로 진행을 선택했어요.
          {choice.note && ` 메모: ${choice.note}`} 이후 방향을 크게 바꾸는 요청은 범위 밖 작업으로 추가 견적을 안내할 수 있어요.
        </p>
      )}
      <div className="inline-add">
        <input
          className="input"
          value={draftTitle}
          onChange={(e) => setDraftTitle(e.target.value)}
          placeholder="시안 이름 (선택, 예: A안 블루)"
          aria-label="시안 이름"
          maxLength={200}
        />
        <input
          ref={draftFileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp,application/pdf"
          className="visually-hidden"
          id="draft-file"
          disabled={fileActions.addFile.isPending}
          onChange={uploadDraft}
        />
        <label htmlFor="draft-file" className="btn btn-primary" aria-disabled={fileActions.addFile.isPending}>
          {fileActions.addFile.isPending ? '올리는 중…' : '+ 시안 올리기'}
        </label>
      </div>
      {fileError && (
        <p className="field-error" role="alert">
          {fileError}
        </p>
      )}
      {drafts.length === 0 ? (
        <EmptyState title="올린 시안이 없어요.">
          <p className="muted small">
            시안 이미지를 올리면 고객이 공유 페이지에서 고르고, 이미지 위에 핀으로 의견을 남길 수 있어요.
          </p>
        </EmptyState>
      ) : (
        <ul className="draft-grid">
          {drafts.map((d) => {
            const open = d.pins.filter((p) => !p.resolved_at).length
            return (
              <li key={d.id} className={choice?.attachment_id === d.id ? 'draft-card is-chosen' : 'draft-card'}>
                {d.is_image ? (
                  <PinnedImage
                    src={`/api/v1/attachments/${d.id}/file`}
                    alt={d.title}
                    pins={d.pins.map((p) => ({ key: p.id, number: p.number, x: p.x, y: p.y, label: p.body, resolved: Boolean(p.resolved_at) }))}
                    activeKey={active}
                    onSelect={setActive}
                  />
                ) : (
                  <a className="draft-file" href={d.url ?? `/api/v1/attachments/${d.id}/file?download=true`} target={d.url ? '_blank' : undefined} rel="noopener noreferrer">
                    {d.url ? '링크 열기 ↗' : '파일 받기'}
                  </a>
                )}
                <div className="draft-meta">
                  <strong>{d.title}</strong>
                  {choice?.attachment_id === d.id && <span className="badge badge-green">선택됨</span>}
                  {d.pins.length > 0 && (
                    <span className={open > 0 ? 'badge badge-amber' : 'badge badge-gray'}>
                      {open > 0 ? `핀 ${open}개 남음` : '핀 모두 반영'}
                    </span>
                  )}
                  {confirmDelete === d.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-danger-text btn-sm"
                        disabled={fileActions.remove.isPending}
                        onClick={() => {
                          fileActions.addFile.reset()
                          fileActions.remove.mutate(d.id, { onSettled: () => setConfirmDelete(null) })
                        }}
                      >
                        정말 삭제
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirmDelete(null)}>
                        취소
                      </button>
                    </>
                  ) : (
                    <button type="button" className="link-button small" onClick={() => setConfirmDelete(d.id)}>
                      삭제
                    </button>
                  )}
                </div>
                {d.pins.length > 0 && (
                  <ol className="pin-list">
                    {d.pins.map((p) => (
                      <li key={p.id} className={active === p.id ? 'is-active' : undefined}>
                        <label className="checkbox">
                          <input
                            type="checkbox"
                            checked={Boolean(p.resolved_at)}
                            disabled={pinActions.resolve.isPending}
                            onChange={(e) => pinActions.resolve.mutate({ id: p.id, resolved: e.target.checked })}
                            aria-label={`${p.number}번 핀 반영 완료`}
                          />
                          <span className={p.resolved_at ? 'is-done' : undefined}>
                            <strong>{p.number}.</strong> {p.body}
                          </span>
                        </label>
                        <span className="muted small">
                          {p.author_name}
                          {p.revision_seq ? ` · 수정 ${p.revision_seq}회차` : ''}
                        </span>
                      </li>
                    ))}
                  </ol>
                )}
              </li>
            )
          })}
        </ul>
      )}
      {history.length > 0 && (
        <details>
          <summary className="muted small">이전 선택 {history.length}건</summary>
          <ul className="row-list">
            {history.map((h) => (
              <li key={h.id} className="small">
                {h.draft_title} · {h.chooser_name} · {stamp(h.created_at)}
              </li>
            ))}
          </ul>
        </details>
      )}
      {pinActions.resolve.error ? (
        <p className="field-error" role="alert">
          {messageOf(pinActions.resolve.error)}
        </p>
      ) : null}
    </section>
  )
}
