import { useRef, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { CustomSelect } from '@/components/ui/custom-select'
import { ApiError } from '../api/client'
import { meKey } from '../api/auth'
import {
  clientServiceKey,
  cs,
  uploadInquiryFiles,
  useCS,
  type Inquiry,
  type QuotePayload,
} from '../api/clientService'
import {
  ActionForm,
  Area,
  ErrorNotice,
  Input,
  ReferenceFilesInput,
  Select,
  State,
  money,
  str,
} from '../components/ClientServiceUI'
import { copyTextToClipboard } from '../lib/clipboard'
import { JOB_TYPE_LABELS } from '../lib/format'

const JOB_TYPE_OPTIONS: [string, string][] = [
  ['', '업무 종류를 선택하세요'],
  ...(Object.entries(JOB_TYPE_LABELS) as [string, string][]),
]

function CopyLinkRow({ label, path }: { label: string; path: string }) {
  const [copied, setCopied] = useState(false)
  const [fallback, setFallback] = useState(false)
  const fullUrl =
    typeof window !== 'undefined' ? `${window.location.origin}${path}` : path
  return (
    <div className="cs-actions">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        onClick={async () => {
          const copied = await copyTextToClipboard(fullUrl)
          setCopied(copied)
          setFallback(!copied)
        }}
      >
        {copied ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.9} aria-hidden="true" />}
        <span>{copied ? `${label} 복사됨` : label}</span>
      </button>
      {fallback && (
        <input
          className="input"
          readOnly
          value={fullUrl}
          aria-label={label}
          onFocus={(e) => e.target.select()}
        />
      )}
    </div>
  )
}

export function QuoteDetails({ q }: { q: QuotePayload }) {
  return (
    <dl className="cs-spec exp-spec-grid">
      <div>
        <dt>견적 금액</dt>
        <dd className="mono-num">
          {money(q.amount)} ·{' '}
          {q.vat === 'excluded'
            ? '부가세 별도'
            : q.vat === 'included'
              ? '부가세 포함'
              : '부가세 해당 없음'}
        </dd>
      </div>
      <div>
        <dt>수정 조건 · 납품일</dt>
        <dd className="mono-num">
          {q.revisions !== null ? `포함 ${q.revisions}회` : q.revision_policy === 'per_request' ? '요청마다 협의' : '미정'} · {q.due_date}
        </dd>
      </div>
      <div>
        <dt>작업 범위</dt>
        <dd>{q.scope}</dd>
      </div>
      <div>
        <dt>결과물·수량</dt>
        <dd>{q.deliverables}</dd>
      </div>
      <div>
        <dt>제외 항목·추가 비용</dt>
        <dd>{q.exclusions}</dd>
      </div>
      <div>
        <dt>자료 제공일</dt>
        <dd className="mono-num">{q.client_due_date}</dd>
      </div>
      <div>
        <dt>지급 조건</dt>
        <dd>{q.payment}</dd>
      </div>
      <div>
        <dt>사용 권한 · 원본 파일</dt>
        <dd>
          {q.rights} / {q.originals}
        </dd>
      </div>
    </dl>
  )
}
function InquiryDraftActions({ inquiry }: { inquiry: Inquiry }) {
  const qc = useQueryClient()
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const pendingFiles = useRef<File[]>([])
  const operation = useRef(false)
  const editRevision = useRef(0)
  const savedRevision = useRef(0)
  const path = `/inquiries/${inquiry.id}`
  const updateFiles = (next: File[]) => {
    pendingFiles.current = next
    setFiles(next)
  }

  return (
    <>
      <ActionForm
        title="의뢰 초안 수정"
        label="초안 저장"
        submitDisabled={busy}
        onChange={(event) => {
          if (event.target instanceof HTMLInputElement && event.target.type === 'file') return
          editRevision.current += 1
          setDirty(true)
        }}
        onSubmit={async (data) => {
          if (operation.current) throw new Error('처리가 끝나면 다시 시도해 주세요.')
          operation.current = true
          const version = editRevision.current
          const batch = pendingFiles.current
          let savedText = false
          setBusy(true)
          try {
            await cs('PUT', path, {
              freelancer_id: inquiry.freelancer_id,
              title: str(data, 'title'),
              purpose: str(data, 'purpose'),
              scope: str(data, 'scope'),
              deliverables: str(data, 'deliverables'),
              budget: str(data, 'budget') || null,
              due_date: str(data, 'due_date') || null,
              references: str(data, 'references'),
            })
            savedText = true
            savedRevision.current = version
            if (editRevision.current === version) setDirty(false)
            await uploadInquiryFiles(inquiry.id, batch, (uploaded) => {
              updateFiles(pendingFiles.current.filter((file) => file !== uploaded))
            })
          } catch (error) {
            if (savedText) {
              void qc.invalidateQueries({ queryKey: clientServiceKey(path), exact: true })
              void qc.invalidateQueries({ queryKey: clientServiceKey(`/inquiries?wid=${inquiry.workspace_id}`), exact: true })
            }
            throw error
          } finally {
            operation.current = false
            setBusy(false)
          }
        }}
      >
        <fieldset className="stack-sm" disabled={busy}>
          <Input
            label="프로젝트 이름"
            name="title"
            value={inquiry.payload.title}
            required
          />
          <Area
            label="목적·사용처"
            name="purpose"
            value={inquiry.payload.purpose}
            required
          />
          <Area
            label="업무 범위"
            name="scope"
            value={inquiry.payload.scope}
            required
          />
          <Area
            label="결과물"
            name="deliverables"
            value={inquiry.payload.deliverables}
            required
          />
          <Input
            label="예산 상한 (원)"
            name="budget"
            type="number"
            min="0"
            value={inquiry.payload.budget ?? ''}
          />
          <Input
            label="희망 납품일"
            name="due_date"
            type="date"
            value={inquiry.payload.due_date ?? ''}
          />
          <Area
            label="참고 자료"
            name="references"
            value={inquiry.payload.references}
          />
          <ReferenceFilesInput selection={{ files, onChange: (next) => {
            if (!operation.current) updateFiles(next)
          } }} />
        </fieldset>
      </ActionForm>
      <ActionForm
        title="작성한 의뢰 전송"
        label="전문가에게 전송"
        submitDisabled={dirty || files.length > 0 || busy}
        onSubmit={async () => {
          if (operation.current || editRevision.current !== savedRevision.current || pendingFiles.current.length > 0) {
            throw new Error('바꾼 내용과 첨부 파일을 저장하면 전송할 수 있어요.')
          }
          operation.current = true
          setBusy(true)
          try {
            await cs('POST', `${path}/send`)
          } finally {
            operation.current = false
            setBusy(false)
          }
        }}
      >
        {dirty && <p className="field-hint">바꾼 내용을 저장하면 전송할 수 있어요.</p>}
        {!dirty && files.length > 0 && <p className="field-hint">첨부 파일을 저장하거나 선택을 비우면 전송할 수 있어요.</p>}
      </ActionForm>
    </>
  )
}

export function InquiriesView({
  wid,
  canAccept = false,
  canWrite = true,
}: {
  wid?: string
  canAccept?: boolean
  canWrite?: boolean
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const qc = useQueryClient()
  const params = new URLSearchParams(location.search)
  const targetInquiryId = params.get('inquiry') ?? ''
  const targetQuoteId = params.get('quote') ?? ''
  const actionParam = params.get('action') ?? ''

  const inquiries = useCS<Inquiry[]>(`/inquiries${wid ? `?wid=${wid}` : ''}`)
  const targeted = useCS<Inquiry>(
    `/inquiries/${targetInquiryId}`,
    Boolean(targetInquiryId) &&
      !(inquiries.data ?? []).some((row) => row.id === targetInquiryId),
  )
  const [blockedQuotes, setBlockedQuotes] = useState<ReadonlySet<string>>(() => new Set())
  const [manualOpen, setManualOpen] = useState<string | null>(null)
  const [lastTarget, setLastTarget] = useState(targetInquiryId)
  if (lastTarget !== targetInquiryId) {
    setLastTarget(targetInquiryId)
    setManualOpen(null)
  }

  const baseRows = inquiries.data ?? []
  const rows =
    targeted.data && !baseRows.some((row) => row.id === targeted.data!.id)
      ? [targeted.data, ...baseRows]
      : baseRows
  const open = manualOpen ?? targetInquiryId
  return (
    <>
      <div className="cs-section-head">
        <h2>{wid ? '보낸 의뢰와 견적' : '받은 클라이언트 의뢰'}</h2>
      </div>
      <ErrorNotice error={inquiries.error ?? targeted.error} />
      {inquiries.isPending && <p role="status">의뢰를 불러오는 중…</p>}
      {!inquiries.isPending && !inquiries.error && !rows.length && (
        <div className="cs-empty">
          <h3>아직 의뢰가 없습니다</h3>
          <p>
            {wid
              ? '전문가 프로필에서 의뢰를 작성하면 이곳에서 확인할 수 있습니다.'
              : '공개 프로필을 등록하면 클라이언트가 의뢰를 보낼 수 있습니다.'}
          </p>
          <Link
            to={wid ? '/client/experts' : '/client-profile'}
            className="btn btn-primary"
          >
            {wid ? '전문가 찾기' : '프로필 작성'}
          </Link>
        </div>
      )}
      <div className="cs-stack">
        {rows.map((i) => {
          const canWriteHere = canWrite && (!wid || i.workspace_id === wid)
          return <section className={`cs-card inq-card${open === i.id ? ' is-open' : ''}`} key={i.id}>
            <div className="cs-section-head inq-card-head">
              <div>
                <div className="row" style={{ gap: 8, marginBottom: 4 }}>
                  <State value={i.status} />
                  {i.payload.budget && (
                    <span className="badge badge-info mono-num">{money(i.payload.budget)}</span>
                  )}
                  {i.payload.due_date && (
                    <span className="badge badge-gray mono-num">희망 {i.payload.due_date}</span>
                  )}
                </div>
                <h3>{i.payload.title}</h3>
                <p>{wid ? i.freelancer_name : i.client_name}</p>
              </div>
              <button
                className={open === i.id ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
                type="button"
                aria-expanded={open === i.id}
                onClick={() => setManualOpen(open === i.id ? '' : i.id)}
              >
                {open === i.id ? '접기' : '의뢰·견적 보기'}
              </button>
            </div>
            {open === i.id && (
              <>
                <dl className="cs-spec exp-spec-grid">
                  <div>
                    <dt>목적</dt>
                    <dd>{i.payload.purpose}</dd>
                  </div>
                  <div>
                    <dt>업무 범위</dt>
                    <dd>{i.payload.scope}</dd>
                  </div>
                  <div>
                    <dt>결과물</dt>
                    <dd>{i.payload.deliverables}</dd>
                  </div>
                  <div>
                    <dt>예산 상한 · 희망 납품일</dt>
                    <dd className="mono-num">
                      {money(i.payload.budget)} · {i.payload.due_date ?? '협의'}
                    </dd>
                  </div>
                  <div>
                    <dt>참고 자료</dt>
                    <dd>{i.payload.references || '없음'}</dd>
                  </div>
                  {i.reference_files?.length > 0 && (
                    <div>
                      <dt>첨부 파일</dt>
                      <dd className="grid gap-1">
                        {i.reference_files.map((file) => (
                          <a key={file.id} href={file.url} className="underline" download>
                            {file.name}
                          </a>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
                {i.status === 'draft' && wid && canWriteHere && <InquiryDraftActions key={i.id} inquiry={i} />}
                {i.status !== 'draft' && (
                  <>
                    <h4>협의 기록</h4>
                    <div className="cs-messages">
                      {i.messages.map((m) => (
                        <div key={m.id}>
                          <strong>{m.actor_name}</strong>
                          <small>
                            {new Date(m.created_at).toLocaleString('ko-KR')}
                          </small>
                          <p className="cs-pre">{m.body}</p>
                        </div>
                      ))}
                      {!i.messages.length && (
                        <p>아직 협의 메시지가 없습니다.</p>
                      )}
                    </div>
                    {canWriteHere && <ActionForm
                      title="협의 메시지 남기기"
                      label="메시지 전송"
                      onSubmit={(d) =>
                        cs('POST', `/inquiries/${i.id}/messages`, {
                          body: str(d, 'body'),
                        })
                      }
                    >
                      <Area label="협의 내용" name="body" required />
                    </ActionForm>}
                  </>
                )}
                <h4>견적 버전</h4>
                {i.quotes.map((q, index) => {
                  const isLatest = index === i.quotes.length - 1
                  const prep = q.preparation
                  const prepState = prep?.state
                  const quoteRevision = `${q.id}:${prep?.readiness_revision ?? ''}`
                  const blocked = blockedQuotes.has(quoteRevision)
                  const refreshInquiry = async () => {
                    await Promise.all([
                      inquiries.refetch(),
                      qc.invalidateQueries({ queryKey: ['client-service', `/inquiries/${i.id}`], exact: true }),
                    ])
                  }
                  const isTargetQuote =
                    targetInquiryId === i.id && targetQuoteId === q.id
                  const jobLabel = prep?.job_type
                    ? (JOB_TYPE_LABELS[prep.job_type as keyof typeof JOB_TYPE_LABELS] ??
                      prep.job_type)
                    : null
                  const hintLabel = prep?.profile_job_type_hint
                    ? (JOB_TYPE_LABELS[
                        prep.profile_job_type_hint as keyof typeof JOB_TYPE_LABELS
                      ] ?? prep.profile_job_type_hint)
                    : null
                  const fqLink = `/client-requests?inquiry=${i.id}&quote=${q.id}&action=job-type`
                  const cqLink = `/client/inquiries?workspace=${i.workspace_id}&inquiry=${i.id}&quote=${q.id}`
                  return (
                    <details
                      className="cs-quote"
                      key={q.id}
                      open={isTargetQuote || isLatest}
                    >
                      <summary>
                        견적 v{q.seq} · {money(q.payload.amount)} ·{' '}
                        {q.accepted_at
                          ? '계약 확정'
                          : isLatest
                            ? '최신 제안'
                            : '이전 제안'}
                      </summary>
                      {isTargetQuote && !isLatest && i.latest_quote_id && (
                        <div className="alert alert-error" role="status">
                          새 견적 버전이 있습니다. 이전 견적 v{q.seq}은 수락할 수
                          없습니다.{' '}
                          <Link
                            to={
                              wid
                                ? `/client/inquiries?workspace=${i.workspace_id}&inquiry=${i.id}&quote=${i.latest_quote_id}`
                                : `/client-requests?inquiry=${i.id}&quote=${i.latest_quote_id}`
                            }
                          >
                            최신 견적 확인
                          </Link>
                        </div>
                      )}
                      <QuoteDetails q={q.payload} />
                      {q.accepted_at && (
                        <p>
                          수락 시각: {new Date(q.accepted_at).toLocaleString('ko-KR')}
                          {prepState === 'contracted' && jobLabel && (
                            <> · 직군: {jobLabel}</>
                          )}
                        </p>
                      )}

                      {/* D0-a Client side: provider default job_type missing */}
                      {wid &&
                        canAccept && canWriteHere &&
                        !q.accepted_at &&
                        i.status !== 'contracted' &&
                        isLatest &&
                        (prepState === 'required' ||
                          prepState === 'requested') && (
                          <div className="cs-card" role="region" aria-label="직군 보완 안내">
                            <p className="alert alert-error">
                              전문가의 기본 업무 종류가 설정되지 않아 프로젝트를
                              만들지 못했습니다.{' '}
                              <strong>견적은 아직 수락되지 않았습니다.</strong>{' '}
                              전문가에게 확인을 요청해 주세요.
                            </p>
                            {prepState === 'required' ? (
                              <ActionForm
                                title="전문가에게 기본 업무 종류 확인 요청"
                                label="전문가에게 직군 보완 요청"
                                onSubmit={() =>
                                  cs('POST', `/quotes/${q.id}/job-type-requests`, {})
                                }
                              >
                                <p className="field-hint">
                                  요청을 남기면 이 의뢰 협의 기록과 전문가 화면에
                                  표시됩니다.
                                </p>
                              </ActionForm>
                            ) : (
                              <>
                                <p className="field-hint" role="status">
                                  보완 요청을 남겼습니다. 아래 링크를 전달해 바로
                                  안내할 수 있습니다.
                                </p>
                                <CopyLinkRow
                                  label="보완 링크 복사"
                                  path={fqLink}
                                />
                              </>
                            )}
                            <div className="cs-actions">
                              <button
                                type="button"
                                className="btn btn-secondary"
                                onClick={() =>
                                  void qc.invalidateQueries({
                                    queryKey: ['client-service'],
                                  })
                                }
                              >
                                지금 상태 다시 확인
                              </button>
                            </div>
                          </div>
                        )}

                      {/* D0-a Client side: ready to accept */}
                      {wid &&
                        canAccept && canWriteHere &&
                        !q.accepted_at &&
                        i.status !== 'contracted' &&
                        isLatest &&
                        prepState !== 'required' &&
                        prepState !== 'requested' && (
                          <ActionForm
                            key={quoteRevision}
                            submitDisabled={blocked}
                            title={`견적 v${q.seq} 확인`}
                            label="이 견적으로 계약 확정·프로젝트 만들기"
                            onSubmit={async (d) => {
                              if (!d.has('confirm'))
                                throw new Error('조건 확인이 필요합니다')
                              try {
                                const res = await cs<Inquiry>('POST', `/quotes/${q.id}/accept`, {
                                  readiness_revision: prep?.readiness_revision ?? null,
                                })
                                if (res.project_id) navigate(`/client/projects/${res.project_id}?workspace=${wid}`)
                              } catch (error) {
                                if (error instanceof ApiError && error.status === 409) {
                                  setBlockedQuotes((current) => new Set([...current, quoteRevision]))
                                  void refreshInquiry()
                                }
                                throw error
                              }
                            }}
                          >
                            {jobLabel && (
                              <p className="field-hint" role="status">
                                프로젝트 직군: <strong>{jobLabel}</strong>.
                                이견이 있으면 협의 메시지로 문의해 주세요.
                              </p>
                            )}
                            <label className="checkbox">
                              <input key={String(blocked)} type="checkbox" name="confirm" disabled={blocked} required />
                              업무·금액·일정·지급·사용 권한을 확인했고, 이 버전의
                              제안을 수락합니다.
                            </label>
                            {blocked && (
                              <button type="button" className="btn btn-secondary" disabled={inquiries.isFetching || targeted.isFetching}
                                onClick={() => void refreshInquiry()}>최신 견적 다시 확인</button>
                            )}
                          </ActionForm>
                        )}

                      {/* D0-a Freelancer side: confirm default job_type */}
                      {!wid &&
                        !q.accepted_at &&
                        i.status !== 'contracted' &&
                        isLatest &&
                        (prepState === 'requested' ||
                          prepState === 'required' ||
                          (isTargetQuote && actionParam === 'job-type')) && (
                          <div className="cs-card" role="region" aria-label="기본 업무 종류 확인">
                            {prepState === 'ready' && prep?.confirmed_at ? (
                              <>
                                <p role="status">
                                  기본 직군(<strong>{jobLabel}</strong>)을
                                  저장했습니다.{' '}
                                  <strong>견적은 아직 수락되지 않았습니다.</strong>{' '}
                                  고객에게 다시 확인할 항목을 표시했습니다.
                                </p>
                                <CopyLinkRow
                                  label="고객용 링크 복사"
                                  path={cqLink}
                                />
                                <Link
                                  className="btn btn-secondary"
                                  to={`/client-requests?inquiry=${i.id}&quote=${q.id}`}
                                >
                                  견적 v{q.seq}으로 돌아가기
                                </Link>
                              </>
                            ) : (
                              <ActionForm
                                title="내 기본 업무 종류 확인"
                                label="기본 직군 저장·보완 완료 알리기"
                                onSubmit={async (d) => {
                                  const selectedJob = str(d, 'job_type')
                                  if (!selectedJob)
                                    throw new Error('기본 업무 종류를 선택해 주세요')
                                  await cs(
                                    'POST',
                                    `/quotes/${q.id}/job-type-confirmation`,
                                    {
                                      job_type: selectedJob,
                                      observed_job_type: prep?.job_type ?? null,
                                    },
                                  )
                                  void qc.invalidateQueries({ queryKey: meKey })
                                }}
                              >
                                <p className="field-hint">
                                  선택한 직군은 내 기본 직군과 이 프로젝트에
                                  적용됩니다.
                                  {hintLabel && (
                                    <>
                                      {' '}
                                      공개 프로필 직군: <strong>{hintLabel}</strong>
                                    </>
                                  )}
                                </p>
                                <Select
                                  label="기본 업무 종류"
                                  name="job_type"
                                  value={prep?.job_type ?? ''}
                                  options={JOB_TYPE_OPTIONS}
                                  required
                                />
                              </ActionForm>
                            )}
                          </div>
                        )}
                    </details>
                  )
                })}
                {!wid && i.status !== 'contracted' && <QuoteForm inquiry={i} />}
                {wid && !canAccept && i.status === 'quoted' && (
                  <p>
                    견적 확정은 의뢰를 작성한 소유자·관리자에게 요청해 주세요.
                  </p>
                )}
                {i.project_id && (
                  <Link
                    className="btn btn-primary"
                    to={
                      wid
                        ? `/client/projects/${i.project_id}?workspace=${wid}`
                        : `/projects/${i.project_id}`
                    }
                  >
                    확정된 프로젝트 열기
                  </Link>
                )}
              </>
            )}
          </section>
        })}
      </div>
    </>
  )
}
function QuoteForm({ inquiry }: { inquiry: Inquiry }) {
  const q = inquiry.quotes.at(-1)?.payload
  const [revisionPolicy, setRevisionPolicy] = useState<'unspecified' | 'rounds' | 'per_request'>(
    q?.revisions != null ? 'rounds' : q?.revision_policy === 'per_request' ? 'per_request' : 'unspecified',
  )
  return (
    <ActionForm
      title="견적 제안"
      label="새 견적 버전 제안"
      onSubmit={(d) =>
        cs('POST', `/inquiries/${inquiry.id}/quotes`, {
          amount: str(d, 'amount'),
          vat: str(d, 'vat'),
          scope: str(d, 'scope'),
          deliverables: str(d, 'deliverables'),
          exclusions: str(d, 'exclusions'),
          revisions: revisionPolicy === 'rounds' ? Number(str(d, 'revisions')) : null,
          revision_policy: revisionPolicy,
          due_date: str(d, 'due_date'),
          client_due_date: str(d, 'client_due_date'),
          payment: str(d, 'payment'),
          rights: str(d, 'rights'),
          originals: str(d, 'originals'),
        })
      }
    >
      <div className="cs-form-grid">
        <Input
          label="견적 금액 (원)"
          name="amount"
          type="number"
          min="0"
          value={q?.amount}
          required
        />
        <Select
          label="부가세"
          name="vat"
          value={q?.vat}
          options={[
            ['excluded', '부가세 별도'],
            ['included', '부가세 포함'],
            ['not_applicable', '해당 없음'],
          ]}
        />
        <label className="field">
          <span className="field-label">수정 요청 처리</span>
          <CustomSelect value={revisionPolicy} onChange={(e) => setRevisionPolicy(e.target.value as typeof revisionPolicy)}>
            <option value="unspecified">아직 정하지 않음</option>
            <option value="rounds">포함 회차 합의</option>
            <option value="per_request">요청마다 협의</option>
          </CustomSelect>
        </label>
        {revisionPolicy === 'rounds' && <Input
          label="포함 수정 회차"
          name="revisions"
          type="number"
          min="0"
          max="99"
          value={q?.revisions ?? ''}
          required
        />}
        <Input
          label="자료 제공 기한"
          name="client_due_date"
          type="date"
          value={q?.client_due_date}
          required
        />
        <Input
          label="납품일"
          name="due_date"
          type="date"
          value={q?.due_date ?? inquiry.payload.due_date ?? ''}
          required
        />
      </div>
      <Area
        label="작업 범위"
        name="scope"
        value={q?.scope ?? inquiry.payload.scope}
        required
      />
      <Area
        label="결과물·수량·파일 형식"
        name="deliverables"
        value={q?.deliverables ?? inquiry.payload.deliverables}
        required
      />
      <Area
        label="제외 항목·추가 작업 비용 기준"
        name="exclusions"
        value={q?.exclusions}
        required
      />
      <Area label="지급 시점·조건" name="payment" value={q?.payment} required />
      <Area label="사용 권한" name="rights" value={q?.rights} required />
      <Area
        label="원본 제공 조건"
        name="originals"
        value={q?.originals}
        required
      />
    </ActionForm>
  )
}
export function FreelancerInquiriesPage() {
  return (
    <div className="cs-shell">
      <InquiriesView />
    </div>
  )
}
