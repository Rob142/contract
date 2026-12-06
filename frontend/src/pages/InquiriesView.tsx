import { useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import {
  cs,
  useCS,
  type Inquiry,
  type QuotePayload,
} from '../api/clientService'
import {
  ActionForm,
  Area,
  ErrorNotice,
  Input,
  Select,
  State,
  money,
  str,
} from '../components/ClientServiceUI'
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
        className="btn btn-secondary"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(fullUrl)
            setCopied(true)
            setFallback(false)
          } catch {
            setFallback(true)
          }
        }}
      >
        {copied ? `${label} 복사됨` : label}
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
    <dl className="cs-spec">
      <dt>견적 금액</dt>
      <dd>
        {money(q.amount)} ·{' '}
        {q.vat === 'excluded'
          ? '부가세 별도'
          : q.vat === 'included'
            ? '부가세 포함'
            : '부가세 해당 없음'}
      </dd>
      <dt>작업 범위</dt>
      <dd>{q.scope}</dd>
      <dt>결과물·수량</dt>
      <dd>{q.deliverables}</dd>
      <dt>제외 항목·추가 비용</dt>
      <dd>{q.exclusions}</dd>
      <dt>수정 횟수</dt>
      <dd>{q.revisions}회</dd>
      <dt>자료 제공일</dt>
      <dd>{q.client_due_date}</dd>
      <dt>납품일</dt>
      <dd>{q.due_date}</dd>
      <dt>지급 조건</dt>
      <dd>{q.payment}</dd>
      <dt>사용 권한</dt>
      <dd>{q.rights}</dd>
      <dt>원본 파일</dt>
      <dd>{q.originals}</dd>
    </dl>
  )
}
export function InquiriesView({
  wid,
  canAccept = false,
}: {
  wid?: string
  canAccept?: boolean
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
        <p>
          의뢰 전송으로 계약이 확정되지 않습니다. 협의 후 최신 견적을 확인하고
          확정하세요.
        </p>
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
        {rows.map((i) => (
          <section className="cs-card" key={i.id}>
            <div className="cs-section-head">
              <div>
                <State value={i.status} />
                <h3>{i.payload.title}</h3>
                <p>{wid ? i.freelancer_name : i.client_name}</p>
              </div>
              <button
                className="btn btn-secondary"
                type="button"
                aria-expanded={open === i.id}
                onClick={() => setManualOpen(open === i.id ? '' : i.id)}
              >
                {open === i.id ? '접기' : '의뢰·견적 보기'}
              </button>
            </div>
            {open === i.id && (
              <>
                {i.status === 'draft' && wid && (
                  <ActionForm
                    title=" 의뢰 초안 수정"
                    label="초안 저장"
                    onSubmit={(d) =>
                      cs('PUT', `/inquiries/${i.id}`, {
                        freelancer_id: i.freelancer_id,
                        title: str(d, 'title'),
                        purpose: str(d, 'purpose'),
                        scope: str(d, 'scope'),
                        deliverables: str(d, 'deliverables'),
                        budget: str(d, 'budget') || null,
                        due_date: str(d, 'due_date') || null,
                        references: str(d, 'references'),
                      })
                    }
                  >
                    <Input
                      label="프로젝트 이름"
                      name="title"
                      value={i.payload.title}
                      required
                    />
                    <Area
                      label="목적·사용처"
                      name="purpose"
                      value={i.payload.purpose}
                      required
                    />
                    <Area
                      label="업무 범위"
                      name="scope"
                      value={i.payload.scope}
                      required
                    />
                    <Area
                      label="결과물"
                      name="deliverables"
                      value={i.payload.deliverables}
                      required
                    />
                    <Input
                      label="예산 상한 (원)"
                      name="budget"
                      type="number"
                      min="0"
                      value={i.payload.budget ?? ''}
                    />
                    <Input
                      label="희망 납품일"
                      name="due_date"
                      type="date"
                      value={i.payload.due_date ?? ''}
                    />
                    <Area
                      label="참고 자료"
                      name="references"
                      value={i.payload.references}
                    />
                  </ActionForm>
                )}
                <dl className="cs-spec">
                  <dt>목적</dt>
                  <dd>{i.payload.purpose}</dd>
                  <dt>업무 범위</dt>
                  <dd>{i.payload.scope}</dd>
                  <dt>결과물</dt>
                  <dd>{i.payload.deliverables}</dd>
                  <dt>예산 상한</dt>
                  <dd>{money(i.payload.budget)}</dd>
                  <dt>희망 납품일</dt>
                  <dd>{i.payload.due_date ?? '협의'}</dd>
                  <dt>참고 자료</dt>
                  <dd>{i.payload.references || '없음'}</dd>
                </dl>
                {i.status === 'draft' && wid && (
                  <ActionForm
                    title="작성한 의뢰 전송"
                    label="전문가에게 전송"
                    onSubmit={() => cs('POST', `/inquiries/${i.id}/send`)}
                  >
                    <p>
                      전송 후 전문가가 의뢰 내용을 확인할 수 있습니다. 외부
                      이메일은 발송되지 않습니다.
                    </p>
                  </ActionForm>
                )}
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
                    <ActionForm
                      title="협의 메시지 남기기"
                      label="메시지 전송"
                      onSubmit={(d) =>
                        cs('POST', `/inquiries/${i.id}/messages`, {
                          body: str(d, 'body'),
                        })
                      }
                    >
                      <Area label="협의 내용" name="body" required />
                    </ActionForm>
                  </>
                )}
                <h4>견적 버전</h4>
                {i.quotes.map((q, index) => {
                  const isLatest = index === i.quotes.length - 1
                  const prep = q.preparation
                  const prepState = prep?.state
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
                          수락 시각:{' '}
                          {new Date(q.accepted_at).toLocaleString('ko-KR')} · 이
                          버전이 계약 기준으로 보존됩니다.
                          {prepState === 'contracted' && (
                            <>
                              {' '}
                              · 프로젝트 분류:{' '}
                              {jobLabel ?? '당시 분류 기록 없음'}
                            </>
                          )}
                        </p>
                      )}

                      {/* D0-a Client side: provider default job_type missing */}
                      {wid &&
                        canAccept &&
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
                                  요청을 남기면 이 의뢰 협의 기록과 전문가의 의뢰
                                  보완함에 표시됩니다. 이메일은 발송되지 않습니다.
                                </p>
                              </ActionForm>
                            ) : (
                              <>
                                <p className="field-hint" role="status">
                                  보완 요청을 이 의뢰에 남겼습니다. 전문가가 앱을
                                  열면 확인할 수 있습니다. 이메일은 발송되지
                                  않습니다.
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
                        canAccept &&
                        !q.accepted_at &&
                        i.status !== 'contracted' &&
                        isLatest &&
                        prepState !== 'required' &&
                        prepState !== 'requested' && (
                          <ActionForm
                            key={`${q.id}:${prep?.readiness_revision ?? ''}`}
                            title={`견적 v${q.seq} 확인`}
                            label="이 견적으로 계약 확정·프로젝트 만들기"
                            onSubmit={async (d) => {
                              if (!d.has('confirm'))
                                throw new Error('조건 확인이 필요합니다')
                              const res = await cs<Inquiry>(
                                'POST',
                                `/quotes/${q.id}/accept`,
                                {
                                  readiness_revision:
                                    prep?.readiness_revision ?? null,
                                },
                              )
                              if (res.project_id) {
                                navigate(
                                  `/client/projects/${res.project_id}?workspace=${wid}`,
                                )
                              }
                            }}
                          >
                            {jobLabel && (
                              <p className="field-hint" role="status">
                                프로젝트를 만들 준비가 되었습니다. 프로젝트 분류(기본
                                업무 종류): <strong>{jobLabel}</strong> · 분류에
                                이견이 있으면 아래 협의 메시지로 문의하고 수락을
                                보류해 주세요.
                              </p>
                            )}
                            <label className="checkbox">
                              <input type="checkbox" name="confirm" required />
                              업무·금액·일정·지급·사용 권한을 확인했고, 이 버전의
                              제안을 수락합니다.
                            </label>
                            <p className="field-hint">
                              전자서명·자동 결제는 제공하지 않습니다. 프리랜서의
                              제안과 클라이언트의 수락을 같은 버전에 기록합니다.
                            </p>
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
                                  await qc.invalidateQueries({
                                    queryKey: ['auth', 'me'],
                                  })
                                }}
                              >
                                <p className="field-hint">
                                  선택한 값은 <strong>내 기본 직군</strong>과 이
                                  프로젝트 분류에 사용됩니다. 공개 프로필·기존
                                  프로젝트·견적 조건은 바뀌지 않습니다.
                                  {hintLabel && (
                                    <>
                                      {' '}
                                      (참고: 공개 프로필 직군은{' '}
                                      <strong>{hintLabel}</strong>이며 자동
                                      선택되지 않습니다.)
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
        ))}
      </div>
    </>
  )
}
function QuoteForm({ inquiry }: { inquiry: Inquiry }) {
  const q = inquiry.quotes.at(-1)?.payload
  return (
    <ActionForm
      title="견적 제안 (제안 버전은 보존됩니다)"
      label="새 견적 버전 제안"
      onSubmit={(d) =>
        cs('POST', `/inquiries/${inquiry.id}/quotes`, {
          amount: str(d, 'amount'),
          vat: str(d, 'vat'),
          scope: str(d, 'scope'),
          deliverables: str(d, 'deliverables'),
          exclusions: str(d, 'exclusions'),
          revisions: Number(str(d, 'revisions')),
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
        <Input
          label="포함 수정 횟수"
          name="revisions"
          type="number"
          min="0"
          max="99"
          value={q?.revisions ?? 2}
          required
        />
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
      <p className="cs-eyebrow">CLIENT REQUESTS</p>
      <InquiriesView />
    </div>
  )
}
