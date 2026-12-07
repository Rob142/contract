import { useEffect, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'
import { motion } from 'motion/react'
import {
  AlertTriangle,
  AlignLeft,
  ArrowRight,
  CheckCircle2,
  Download,
  FileText,
  MoreHorizontal,
  Pencil,
  RotateCcw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'

import { ApiError } from '../api/client'
import {
  contractFileUrl,
  isProcessing,
  useCancelJob,
  useContract,
  useContractText,
  useDeleteContract,
  useDeleteVersion,
  useRetryExtract,
  useUpdateFields,
  type ContractDetail,
  type ContractField,
  type ContractText,
  type FieldKey,
} from '../api/contracts'
import { messageOf } from '../api/messages'
import { AmountField } from '../components/AmountField'
import { ContractAiWorkspace } from '../components/ContractAiWorkspace'
import { isConfirmed } from '../components/ContractSteps'
import { JobTypeSelect } from '../components/JobTypeSelect'
import { UploadVersionButton } from '../components/UploadVersionButton'
import { useProject } from '../api/projects'
import { forgetLinkTarget, recallLinkTarget, rememberLinkTarget } from '../lib/linkTarget'
import { ConfirmDialog } from '../components/Dialog'
import { TextField } from '../components/Field'
import { PaymentTermsField } from '../components/PaymentTermsField'
import { PdfViewer, type Highlight } from '../components/PdfViewer'
import { LoadError, Loading } from '../components/ui'
import { contractReviewKey, getContractReviewBlockers, scrollAndFocusTarget } from '../lib/contractReview'
import { FAILURE_REASONS, failureMessage, FIELD_LABELS, JOB_STAGE_LABELS, STATUS_BADGE } from '../lib/contractStatus'
import { formatFullDate, formatWon, groupDigits, localDateOf } from '../lib/format'
import { clampPage, parsePageParam } from '../lib/pdfPage'
import { showToast } from '../lib/toast'
import { NotFoundPage } from './NotFoundPage'

type FormValues = Record<FieldKey, string>

const EMPTY_VALUES: FormValues = {
  contract_amount: '',
  final_due_date: '',
  payment_terms: '',
  revision_count: '',
}

function initialValues(fields: ContractField[]): FormValues {
  const value = (key: FieldKey) => {
    const f = fields.find((x) => x.key === key)
    return f?.confirmed_value ?? f?.extracted_value ?? ''
  }
  return {
    contract_amount: value('contract_amount'),
    final_due_date: value('final_due_date'),
    payment_terms: value('payment_terms'),
    revision_count: value('revision_count'),
  }
}

function displayValue(key: FieldKey, value: string): string {
  if (key === 'contract_amount') return formatWon(value)
  if (key === 'final_due_date') return formatFullDate(value)
  return value
}

/** 처리 중·실패 상태 카드 */
function ProcessingCard({ contract }: { contract: ContractDetail }) {
  const cancel = useCancelJob(contract.id)
  const retry = useRetryExtract(contract.id)
  const job = contract.job

  if (contract.status === 'failed') {
    return (
      <section className="card">
        <div className="card-head">
          <h2 className="card-title">텍스트 추출</h2>
          <span className="badge badge-red">실패</span>
        </div>
        <p>{failureMessage(contract.failure_reason)}</p>
        {contract.failure_reason !== 'cancelled' && !FAILURE_REASONS[contract.failure_reason ?? ''] && (
          <p className="muted small">오류 코드: {contract.failure_reason}</p>
        )}
        <button type="button" className="btn btn-primary" onClick={() => retry.mutate()} disabled={retry.isPending}>
          다시 추출
        </button>
        {retry.isError && <p className="field-error">{messageOf(retry.error)}</p>}
      </section>
    )
  }

  const running = job?.status === 'running'
  return (
    <section className="card" aria-live="polite">
      <div className="card-head">
        <h2 className="card-title">텍스트 추출 중</h2>
        <span className="spinner spinner-sm" aria-hidden="true" />
      </div>
      <p>
        {job?.cancel_requested
          ? '취소를 요청했어요. 현재 페이지가 끝나면 멈춰요.'
          : running
            ? (JOB_STAGE_LABELS[job?.stage ?? ''] ?? '처리하고 있어요')
            : '처리 순서를 기다리고 있어요.'}
      </p>
      <p className="muted small">
        다른 화면으로 이동해도 계속 처리돼요.
        {job && job.attempts > 1 && ` (재시도 ${job.attempts - 1}회)`}
      </p>
      {job && !job.cancel_requested && (
        <button type="button" className="btn btn-secondary" onClick={() => cancel.mutate(job.id)} disabled={cancel.isPending}>
          추출 취소
        </button>
      )}
      {cancel.isError && <p className="field-error">{messageOf(cancel.error)}</p>}
    </section>
  )
}

/** 분석 전 확인: 원문과 비교해 금액·납기·지급 조건을 확정한다 */
function ReviewCard({
  contract,
  values,
  onChangeValue,
  checked,
  onChangeChecked,
  onShowEvidence,
  onToggleReanalyze,
}: {
  contract: ContractDetail
  values: FormValues
  onChangeValue: (key: FieldKey, value: string) => void
  checked: boolean
  onChangeChecked: (checked: boolean) => void
  onShowEvidence: (field: ContractField) => void
  onToggleReanalyze?: () => void
}) {
  const update = useUpdateFields(contract.id)
  const [saved, setSaved] = useState(false)
  const confirmed = isConfirmed(contract.status)
  // 확인을 마친 뒤에는 한 줄 요약으로 접어 두고, 고칠 때만 펼친다
  const [editing, setEditing] = useState(!confirmed)
  const fieldByKey = Object.fromEntries(contract.fields.map((f) => [f.key, f])) as Partial<Record<FieldKey, ContractField>>

  const set = (key: FieldKey, value: string) => {
    onChangeValue(key, value)
    setSaved(false)
  }

  const missing = (['contract_amount', 'final_due_date', 'payment_terms'] as const).filter((k) => !values[k].trim())
  const payload = {
    contract_amount: values.contract_amount || null,
    final_due_date: values.final_due_date || null,
    payment_terms: values.payment_terms.trim() || null,
    revision_count: values.revision_count.trim() || null,
  }

  const onConfirm = (e: FormEvent) => {
    e.preventDefault()
    if (missing.length || !checked) return
    update.mutate(
      { values: payload, confirm: true },
      {
        onSuccess: () => {
          setSaved(true)
          setEditing(false)
          showToast('계약 조건을 확정했어요.')
        },
      },
    )
  }

  // 수정 계약서면 이전 버전에서 확인한 값을 함께 보여 준다
  const previousHint = (key: FieldKey) => {
    const prev = contract.previous_values?.[key]
    if (prev === undefined) return null
    return (
      <span className="previous-value">
        {' · '}이전 버전: <strong>{prev ? displayValue(key, prev) : '없음'}</strong>
      </span>
    )
  }
  const hint = (key: FieldKey) => {
    const field = fieldByKey[key]
    if (!field?.extracted_value) {
      return (
        <span>
          원문에서 찾지 못했어요. 직접 확인해 입력해 주세요.
          {previousHint(key)}
        </span>
      )
    }
    return (
      <span>
        원문에서 찾은 값: <strong>{displayValue(key, field.extracted_value)}</strong>
        {previousHint(key)}
        {field.evidence && (
          <>
            {' · '}
            {field.evidence.page_no}쪽{' '}
            <button type="button" className="link-button" onClick={() => onShowEvidence(field)}>
              원문 보기
            </button>
          </>
        )}
      </span>
    )
  }

  if (confirmed && !editing) {
    const revisionVal = fieldByKey.revision_count?.confirmed_value
    const revisionWarn = !revisionVal || /무제한|제한\s*없/.test(revisionVal)
    return (
      <section className="card contract-summary-strip" aria-labelledby="review-title">
        <div className="contract-summary-head">
          <h2 id="review-title" tabIndex={-1} className="visually-hidden">
            확인한 계약 조건
          </h2>
          <span className="contract-summary-status">
            <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
            <span>확정된 계약 조건</span>
          </span>
          <div className="contract-summary-actions">
            {onToggleReanalyze && (
              <button
                type="button"
                className="link-button small contract-summary-edit-btn"
                onClick={onToggleReanalyze}
              >
                <RotateCcw size={12} strokeWidth={1.9} aria-hidden="true" />
                <span>다시 분석</span>
              </button>
            )}
            <button
              type="button"
              className="link-button small contract-summary-edit-btn"
              onClick={() => setEditing(true)}
              disabled={contract.status === 'analyzing'}
            >
              <Pencil size={12} strokeWidth={1.9} aria-hidden="true" />
              <span>조건 수정</span>
            </button>
          </div>
        </div>
        <dl className="contract-summary-kpis">
          <div>
            <dt>계약 금액</dt>
            <dd className="mono-num">{formatWon(fieldByKey.contract_amount?.confirmed_value)}</dd>
          </div>
          <div>
            <dt>
              {contract.job_type === 'video'
                ? '업로드일'
                : contract.job_type === 'writing'
                  ? '최종 납품일'
                  : contract.job_type === 'marketing'
                    ? '업무 종료일'
                    : '최종 납기'}
            </dt>
            <dd className="mono-num">
              {fieldByKey.final_due_date?.confirmed_value
                ? formatFullDate(fieldByKey.final_due_date.confirmed_value)
                : '—'}
            </dd>
          </div>
          <div className="contract-summary-payment">
            <dt>지급 조건</dt>
            <dd>{fieldByKey.payment_terms?.confirmed_value || '—'}</dd>
          </div>
          <div>
            <dt>수정 횟수</dt>
            <dd className={revisionWarn ? 'is-warn-val' : undefined}>
              {revisionVal ?? '미기재 (조율 권장)'}
            </dd>
          </div>
        </dl>
      </section>
    )
  }

  return (
    <section className="card" aria-labelledby="review-title">
      <div className="card-head">
        <h2 id="review-title" tabIndex={-1} className="card-title">
          {confirmed ? '계약 조건 수정' : '① 조건 확인'}
        </h2>
        <span className={confirmed ? 'badge badge-green' : 'badge badge-amber'}>{confirmed ? '확인 완료' : '확인 필요'}</span>
      </div>
      <p className="muted" style={{ marginTop: 0 }}>
        원문과 추출된 값을 비교해 주세요. 확인한 값만 프로젝트와 청구에 쓰여요.
        {!confirmed && ' 확인을 마치면 AI 분석과 프로젝트 만들기가 열려요.'}
      </p>

      <form className="review-form" onSubmit={onConfirm} noValidate>
        <JobTypeSelect contract={contract} />

        <AmountField
          id="review-contract-amount"
          label="계약 금액"
          value={values.contract_amount}
          onChange={(v) => set('contract_amount', v)}
        />
        <p className={fieldByKey.contract_amount?.extracted_value ? 'field-hint review-hint' : 'field-hint review-hint is-missing'}>
          {hint('contract_amount')}
        </p>

        <TextField id="review-final-due-date" label={contract.job_type === 'video' ? '업로드일' : contract.job_type === 'writing' ? '최종 원고 납품일' : contract.job_type === 'marketing' ? '업무 종료일' : '최종 납기'} type="date" value={values.final_due_date} onChange={(e) => set('final_due_date', e.target.value)} />
        <p className={fieldByKey.final_due_date?.extracted_value ? 'field-hint review-hint' : 'field-hint review-hint is-missing'}>
          {hint('final_due_date')}
        </p>

        <PaymentTermsField
          id="review-payment-terms"
          value={values.payment_terms}
          maxLength={200}
          onChange={(value) => set('payment_terms', value)}
        />
        <p className={fieldByKey.payment_terms?.extracted_value ? 'field-hint review-hint' : 'field-hint review-hint is-missing'}>
          {hint('payment_terms')}
        </p>

        <TextField
          label="수정 횟수 (선택)"
          placeholder="원문에 없으면 비워 두세요"
          value={values.revision_count}
          maxLength={50}
          onChange={(e) => set('revision_count', e.target.value)}
        />
        <p className="field-hint review-hint">{hint('revision_count')}</p>

        <label className="checkbox">
          <input id="review-confirm" type="checkbox" checked={checked} onChange={(e) => onChangeChecked(e.target.checked)} />
          금액과 날짜를 원문에서 확인했습니다
        </label>

        {update.isError && (
          <div className="alert alert-error" role="alert">
            {messageOf(update.error)}
          </div>
        )}
        {saved && confirmed && (
          <div className="alert alert-success" role="status">
            확인한 값을 저장했어요.
          </div>
        )}

        <button type="submit" className="btn btn-primary btn-block" disabled={!checked || missing.length > 0 || update.isPending}>
          {update.isPending
            ? '저장 중…'
            : missing.length > 0
              ? `확인 완료 (${missing.length}개 남음)`
              : confirmed
                ? '수정한 값으로 다시 확인'
                : '확인 완료'}
        </button>
        {missing.length > 0 && (
          <p className="field-hint">
            {missing.map((k) => FIELD_LABELS[k]).join(', ')}을(를) 입력하면 확인을 마칠 수 있어요.
          </p>
        )}
        {missing.length === 0 && !checked && <p className="field-hint">원문과 비교했다면 위 확인란을 체크해 주세요.</p>}
        {confirmed && (
          <button type="button" className="btn btn-secondary btn-block" onClick={() => setEditing(false)}>
            취소
          </button>
        )}
      </form>
    </section>
  )
}

/** 추출 텍스트 보기: 페이지별 방식·품질과 줄 단위 블록. 줄을 누르면 원본 위치를 보여준다 */
function ExtractedText({ text, onPick }: { text: ContractText; onPick: (page: number, key: string) => void }) {
  return (
    <div className="extracted">
      {text.pages.map((p) => (
        <section key={p.page_no} className="extracted-page" aria-label={`${p.page_no}쪽`}>
          <header>
            <strong>{p.page_no}쪽</strong>
            <span className="badge badge-gray">{p.method === 'ocr' ? 'OCR' : '텍스트'}</span>
            {p.quality !== null && <span className="muted small">품질 {Math.round(p.quality * 100)}%</span>}
            {p.needs_review && <span className="badge badge-amber">확인 필요</span>}
          </header>
          {p.blocks.length === 0 ? (
            <p className="muted">읽은 글자가 없어요.</p>
          ) : (
            <ol>
              {p.blocks.map((b) => (
                <li key={b.key}>
                  <button type="button" onClick={() => onPick(p.page_no, b.key)}>
                    {b.text}
                  </button>
                </li>
              ))}
            </ol>
          )}
        </section>
      ))}
    </div>
  )
}

/** 05 계약서 상세 */
export function ContractDetailPage() {
  const { contractId = '' } = useParams()
  const navigate = useNavigate()
  const contract = useContract(contractId)
  const [page, setPage] = useState(1)
  const [highlight, setHighlight] = useState<Highlight | null>(null)
  const status = contract.data?.status
  const versionId = contract.data?.version_id
  const extracting = status === 'uploaded' || status === 'extracting'
  const extracted = Boolean(status) && !extracting && status !== 'failed'
  const text = useContractText(contractId, versionId, extracted)
  // 분석 결과(06)의 "원문 보기"에서 넘어오면 해당 줄을 표시한다: ?page=1&block=p1-b004
  const [searchParams] = useSearchParams()
  const [linked, setLinked] = useState<string | null>(null)
  const [prevVersionId, setPrevVersionId] = useState<string | undefined>(versionId)
  if (versionId && prevVersionId !== versionId) {
    setPrevVersionId(versionId)
    if (prevVersionId !== undefined) {
      setPage(1)
      setHighlight(null)
      setLinked(null)
    }
  }
  // 프로젝트 화면에서 출발했으면 그 프로젝트를 기억한다 (다른 메뉴에 다녀와도 유지)
  const paramTarget = searchParams.get('project')
  const [targetProjectId, setTargetProjectId] = useState<string | null>(() => paramTarget ?? recallLinkTarget(contractId))
  if (paramTarget && paramTarget !== targetProjectId) setTargetProjectId(paramTarget)
  useEffect(() => {
    if (paramTarget) rememberLinkTarget(contractId, paramTarget)
  }, [contractId, paramTarget])
  const targetProject = useProject(targetProjectId ?? '', Boolean(targetProjectId))
  const wantedBlock = searchParams.get('block')
  if (wantedBlock && text.data && linked !== wantedBlock) {
    const rawPage = parsePageParam(searchParams.get('page'))
    const pageNo = clampPage(rawPage, contract.data?.page_count ?? 0)
    const block = text.data.pages.find((p) => p.page_no === pageNo)?.blocks.find((b) => b.key === wantedBlock)
    setLinked(wantedBlock)
    setPage(pageNo)
    setHighlight(block?.bbox ? { page: pageNo, bbox: block.bbox as Highlight['bbox'] } : null)
  }
  const remove = useDeleteContract(contractId)
  const [view, setView] = useState<'pdf' | 'text'>('pdf')
  const [moreOpen, setMoreOpen] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const removeVersion = useDeleteVersion(contractId)
  const [confirmVersionDelete, setConfirmVersionDelete] = useState(false)
  const reviewKey = contract.data ? contractReviewKey(contract.data.version_id, contract.data.status) : ''
  const [prevReviewKey, setPrevReviewKey] = useState(reviewKey)
  const [reviewValues, setReviewValues] = useState<FormValues>(() =>
    contract.data ? initialValues(contract.data.fields) : EMPTY_VALUES,
  )
  const [reviewChecked, setReviewChecked] = useState(false)
  if (reviewKey && prevReviewKey !== reviewKey && contract.data) {
    setPrevReviewKey(reviewKey)
    setReviewValues(initialValues(contract.data.fields))
    setReviewChecked(false)
  }

  if (contract.isError && contract.error instanceof ApiError && contract.error.status === 404) return <NotFoundPage />
  if (contract.isPending) return <Loading />
  if (contract.isError) return <LoadError error={contract.error} onRetry={() => void contract.refetch()} />

  const c = contract.data
  // 이미 프로젝트가 있거나 연결할 수 없는 프로젝트면 안내하지 않는다
  const showTarget = Boolean(
    targetProjectId && !c.project_id && targetProject.data && !targetProject.data.has_contract && targetProject.data.status !== 'archived',
  )
  // 수정본(v2 이상)이고 아직 프로젝트에 반영하지 않았을 때만 그 수정본만 지울 수 있다
  const canDeleteVersion = (c.versions?.length ?? 0) > 1 && c.version_no !== c.project_version_no
  const previousVersionNo = c.versions?.find((v) => v.version_no < c.version_no)?.version_no
  const badge = STATUS_BADGE[c.status]
  const reviewBlockers = getContractReviewBlockers(c.status, reviewValues, reviewChecked)
  const reviewPages = c.pages.filter((p) => p.needs_review)

  const showBlock = (pageNo: number, key: string) => {
    const block = text.data?.pages.find((p) => p.page_no === pageNo)?.blocks.find((b) => b.key === key)
    setView('pdf')
    setPage(pageNo)
    setHighlight(block?.bbox ? { page: pageNo, bbox: block.bbox as Highlight['bbox'] } : null)
  }

  return (
    <>
      <div className="page-head contract-detail-head">
        <div>
          <p className="page-eyebrow">
            <Link to="/contracts">계약서</Link> / 원문 · AI 검토
          </p>
          <h1 className="page-title">{c.title}</h1>
          <div className="analysis-meta-strip">
            {c.client && <span className="analysis-meta-chip">{c.client.name}</span>}
            <span className="analysis-meta-chip is-mono">v{c.version_no}</span>
            {c.page_count !== null && <span className="analysis-meta-chip is-mono">{c.page_count}페이지</span>}
            <span className="analysis-meta-chip is-mono">{formatFullDate(localDateOf(c.uploaded_at))}</span>
            <span className="analysis-meta-chip is-mono">{groupDigits(Math.ceil(c.file.size_bytes / 1024))}KB</span>
            <span className="contract-privacy-note">
              <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
              <span>비공개 보관 · 외부 전송 전 개인정보 마스킹</span>
            </span>
          </div>
        </div>
        <div className="head-actions">
          <span className={badge.className}>{badge.label}</span>
          {c.status === 'needs_review' && reviewBlockers.length > 0 && (
            <button
              type="button"
              className="badge badge-amber badge-button"
              onClick={() => scrollAndFocusTarget(reviewBlockers[0]!.targetId, 'review-title')}
            >
              <AlertTriangle size={12} strokeWidth={2} style={{ marginRight: 4 }} aria-hidden="true" />
              미확정 {reviewBlockers.length}건
            </button>
          )}
          <a className="btn btn-secondary" href={contractFileUrl(c.id, true)}>
            <Download size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>원본</span>
          </a>
          {extracted && !extracting && <UploadVersionButton contractId={c.id} />}
          {c.project_id ? (
            <Link to={`/projects/${c.project_id}`} className="btn btn-primary">
              <span>연결된 프로젝트</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
          ) : isConfirmed(c.status) ? (
            <Link to={`/contracts/${c.id}/project`} className="btn btn-primary">
              <CheckCircle2 size={15} strokeWidth={2} aria-hidden="true" />
              <span>프로젝트 생성</span>
            </Link>
          ) : null}

          <div className="contract-more-wrap">
            <button
              type="button"
              className="btn btn-secondary contract-more-btn"
              aria-label="계약서 더보기 메뉴"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen((v) => !v)}
            >
              <MoreHorizontal size={16} strokeWidth={1.8} aria-hidden="true" />
            </button>
            {moreOpen && (
              <div className="contract-more-menu" role="menu">
                {canDeleteVersion && (
                  <button
                    type="button"
                    role="menuitem"
                    className="contract-more-item is-danger"
                    disabled={removeVersion.isPending || isProcessing(c.status)}
                    onClick={() => {
                      setMoreOpen(false)
                      setConfirmVersionDelete(true)
                    }}
                  >
                    <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span>수정본(v{c.version_no})만 삭제</span>
                  </button>
                )}
                <button
                  type="button"
                  role="menuitem"
                  className="contract-more-item is-danger"
                  disabled={remove.isPending || isProcessing(c.status)}
                  onClick={() => {
                    setMoreOpen(false)
                    setConfirmDelete(true)
                  }}
                >
                  <Trash2 size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>계약서 삭제</span>
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {(c.versions?.length ?? 0) > 1 && (
        <p className="version-line muted small">
          버전{' '}
          {c.versions?.map((v, i) => (
            <span key={v.id}>
              {i > 0 && ' · '}
              <strong className={v.version_no === c.version_no ? 'is-current' : undefined}>v{v.version_no}</strong>
              {v.version_no === c.version_no ? ' (현재 화면)' : ''}
              {v.version_no === c.project_version_no ? ' (프로젝트가 쓰는 버전)' : ''}
            </span>
          ))}
        </p>
      )}

      {showTarget && (
        <div className="notice notice-row link-target" role="status">
          <p>
            <strong>{targetProject.data?.name}</strong> 프로젝트에 연결하려고 연 계약서예요.{' '}
            {isConfirmed(c.status) ? '상단의 프로젝트 생성 또는 연결 버튼에서 이어가세요.' : '조건 확인을 마치면 연결할 수 있어요.'}
          </p>
          <button
            type="button"
            className="link-button"
            onClick={() => {
              forgetLinkTarget(contractId)
              setTargetProjectId(null)
            }}
          >
            연결 안 함
          </button>
        </div>
      )}

      <div className="contract-layout">
        <div className="contract-main">
          {extracted && (
            <div className="contract-viewer-bar">
              <div className="focus-segmented" role="tablist" aria-label="원본 보기 방식">
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'pdf'}
                  className={`focus-seg-btn${view === 'pdf' ? ' is-active' : ''}`}
                  onClick={() => setView('pdf')}
                >
                  {view === 'pdf' && (
                    <motion.span
                      layoutId="contract-view-bg"
                      className="focus-seg-bg"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    />
                  )}
                  <span className="focus-seg-label contract-tab-icon-label">
                    <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span>원본 PDF</span>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={view === 'text'}
                  className={`focus-seg-btn${view === 'text' ? ' is-active' : ''}`}
                  onClick={() => setView('text')}
                >
                  {view === 'text' && (
                    <motion.span
                      layoutId="contract-view-bg"
                      className="focus-seg-bg"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    />
                  )}
                  <span className="focus-seg-label contract-tab-icon-label">
                    <AlignLeft size={13} strokeWidth={1.8} aria-hidden="true" />
                    <span>추출 텍스트</span>
                  </span>
                </button>
              </div>
              {c.page_count !== null && (
                <span className="muted small mono-num">
                  {clampPage(page, c.page_count)} / {c.page_count}쪽
                </span>
              )}
            </div>
          )}
          {view === 'text' && extracted ? (
            text.isPending ? (
              <Loading />
            ) : text.isError ? (
              <LoadError error={text.error} onRetry={() => void text.refetch()} />
            ) : (
              <ExtractedText text={text.data} onPick={showBlock} />
            )
          ) : (
            <PdfViewer
              // 같은 주소라도 버전이 바뀌면(수정본 삭제 등) PDF를 다시 읽는다
              key={c.version_id}
              url={contractFileUrl(c.id)}
              page={clampPage(page, c.page_count ?? 0)}
              onPageChange={(p) => {
                setPage(p)
                setHighlight(null)
              }}
              highlight={highlight}
            />
          )}
        </div>

        <aside className="contract-side">
          {extracting || c.status === 'failed' ? (
            <ProcessingCard contract={c} />
          ) : (
            <ContractAiWorkspace
              contract={c}
              confirmed={isConfirmed(c.status)}
              onShowBlock={showBlock}
              renderSummaryGrid={({ onToggleReanalyze }) => (
                <ReviewCard
                  key={reviewKey}
                  contract={c}
                  values={reviewValues}
                  onChangeValue={(key, value) => setReviewValues((v) => ({ ...v, [key]: value }))}
                  checked={reviewChecked}
                  onChangeChecked={setReviewChecked}
                  onShowEvidence={(field) =>
                    field.evidence && showBlock(field.evidence.page_no, field.evidence.block_key)
                  }
                  onToggleReanalyze={onToggleReanalyze}
                />
              )}
            />
          )}

          {reviewPages.length > 0 && (
            <section className="card">
              <h2 className="card-title">원문과 비교가 필요한 페이지</h2>
              <ul className="row-list">
                {reviewPages.map((p) => (
                  <li key={p.page_no}>
                    <button
                      type="button"
                      className="schedule-row"
                      onClick={() => {
                        setView('pdf')
                        setPage(p.page_no)
                        setHighlight(null)
                      }}
                    >
                      <div>
                        <strong>{p.page_no}쪽</strong>
                        <span className="muted">
                          {p.method === 'ocr' ? 'OCR로 읽음' : '텍스트 품질 낮음'}
                          {p.quality !== null && ` · 인식 품질 ${Math.round(p.quality * 100)}%`}
                        </span>
                      </div>
                      <span className="badge badge-amber">확인 필요</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {removeVersion.isError && <p className="field-error">{messageOf(removeVersion.error)}</p>}
          {remove.isError && <p className="field-error">{messageOf(remove.error)}</p>}
        </aside>
      </div>

      <ConfirmDialog
        open={confirmVersionDelete}
        title={`수정본 v${c.version_no}을 삭제할까요?`}
        message={`v${c.version_no} 수정본만 삭제되고 이전 버전(v${previousVersionNo ?? 1})으로 돌아갑니다.`}
        confirmLabel="수정본 삭제"
        danger
        pending={removeVersion.isPending}
        onClose={() => setConfirmVersionDelete(false)}
        onConfirm={() => {
          removeVersion.mutate(c.version_no, {
            onSuccess: () => {
              setConfirmVersionDelete(false)
              setPage(1)
              setHighlight(null)
              showToast(`수정본 v${c.version_no}을 삭제했어요.`, { tone: 'info' })
            },
          })
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title={`«${c.title}» 계약서를 삭제할까요?`}
        message={
          (c.versions?.length ?? 0) > 1
            ? '원본을 포함한 모든 버전과 추출·분석 결과가 함께 삭제되며 되돌릴 수 없어요.'
            : '원본 PDF와 추출·분석 결과가 함께 삭제되며 되돌릴 수 없어요.'
        }
        confirmLabel="계약서 삭제"
        danger
        pending={remove.isPending}
        onClose={() => setConfirmDelete(false)}
        onConfirm={() => {
          remove.mutate(undefined, {
            onSuccess: () => {
              showToast(`«${c.title}» 계약서를 삭제했어요.`, { tone: 'info' })
              navigate('/contracts', { replace: true })
            },
          })
        }}
      />
    </>
  )
}
