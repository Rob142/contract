import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  Clock,
  FileCheck2,
  FileClock,
  FileText,
  FileWarning,
  Search,
  ShieldCheck,
  Sparkles,
  UploadCloud,
} from 'lucide-react'

import { useMe, type JobType } from '../api/auth'
import { ApiError } from '../api/client'
import { contractKeys, uploadContract, useContracts, type StatusGroup } from '../api/contracts'
import { messageOf } from '../api/messages'
import {
  CREATION_JOB_TYPE_HINT,
  CREATION_JOB_TYPE_OPTIONS,
  DefaultJobTypeCheckbox,
  useSaveDefaultJobType,
} from '../components/CreationJobType'
import { Dialog } from '../components/Dialog'
import { SelectField } from '../components/Field'
import { EmptyState, LoadError, Loading, ProgressBar } from '../components/ui'
import { STATUS_BADGE } from '../lib/contractStatus'
import { formatFullDate, JOB_TYPE_SHORT, localDateOf } from '../lib/format'
import { showToast } from '../lib/toast'

type Filter = StatusGroup | 'all'
const FILTERS: Filter[] = ['all', 'needs_review', 'processing', 'ready', 'analyzed', 'failed']
const FILTER_LABELS: Record<Filter, string> = {
  all: '전체',
  needs_review: '확인 필요',
  processing: '처리 중',
  ready: '확인 완료',
  analyzed: '분석 완료',
  failed: '실패',
}

const MAX_MB = 20

type UploadState = { name: string; progress: number } | null

function ContractKpi({
  label,
  value,
  sub,
  icon,
  tone = 'default',
  active = false,
  onClick,
}: {
  label: string
  value: string
  sub: string
  icon: React.ReactNode
  tone?: 'default' | 'teal' | 'warn'
  active?: boolean
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className={`card kpi kpi-link kpi-button${tone !== 'default' ? ` kpi-tone-${tone}` : ''}${active ? ' is-kpi-active' : ''}`}
      onClick={onClick}
    >
      <p className="kpi-label">
        <span>{label}</span>
        <span className="kpi-icon" aria-hidden="true">
          {icon}
        </span>
      </p>
      <p className="kpi-value">{value}</p>
      <p className="kpi-sub">{sub}</p>
    </button>
  )
}

/** 04 계약서 목록과 업로드 (Stitch ai_1 톤) */
export function ContractsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = (FILTERS.find((f) => f === searchParams.get('group')) ?? 'all') as Filter
  const [search, setSearch] = useState(searchParams.get('q') ?? '')
  const [query, setQuery] = useState(search)
  const contracts = useContracts(filter, query)
  const me = useMe()
  const defaultJob = useSaveDefaultJobType()

  const inputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [upload, setUpload] = useState<UploadState>(null)
  const [pendingFile, setPendingFile] = useState<File | null>(null)
  const [jobType, setJobType] = useState<JobType | ''>('')
  const [saveAsDefault, setSaveAsDefault] = useState(false)
  const [uploadError, setUploadError] = useState<string | null>(null)

  const setFilter = (value: Filter) => {
    const next = new URLSearchParams(searchParams)
    if (value === 'all') next.delete('group')
    else next.set('group', value)
    setSearchParams(next, { replace: true })
  }

  // 검색어 입력이 멈추면 조회
  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300)
    return () => clearTimeout(timer)
  }, [search])

  const selectFile = (file: File | undefined) => {
    if (!file || upload || pendingFile) return
    setUploadError(null)
    if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
      return setUploadError('PDF 파일만 올릴 수 있어요.')
    }
    if (file.size > MAX_MB * 1024 * 1024) {
      return setUploadError(`파일이 너무 커요. ${MAX_MB}MB 이하만 올릴 수 있어요.`)
    }

    if (me.data?.job_type === null) {
      setJobType('')
      setSaveAsDefault(false)
      setPendingFile(file)
    } else {
      void startUpload(file)
    }
  }

  const startUpload = async (file: File, selectedJob?: JobType, remember = false) => {
    if (upload) return
    setUploadError(null)
    setUpload({ name: file.name, progress: 0 })
    try {
      const result = await uploadContract(
        file,
        (progress) => setUpload({ name: file.name, progress }),
        undefined,
        undefined,
        selectedJob,
      )
      const state = await defaultJob.save(remember && selectedJob ? selectedJob : false)
      setPendingFile(null)
      void qc.invalidateQueries({ queryKey: contractKeys.all })
      showToast(`«${file.name}» 업로드를 완료했어요. 텍스트 추출을 시작합니다.`)
      const projectId = searchParams.get('project')
      navigate(`/contracts/${result.contract.id}${projectId ? `?project=${projectId}` : ''}`, { state })
    } catch (err) {
      setUploadError(err instanceof ApiError ? messageOf(err) : '업로드하지 못했어요.')
    } finally {
      setUpload(null)
      if (inputRef.current) inputRef.current.value = ''
    }
  }

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault()
    setDragOver(false)
    selectFile(e.dataTransfer.files[0])
  }

  const counts = contracts.data?.counts
  const tabs = FILTERS.filter(
    (f) => f === 'all' || f === 'needs_review' || f === 'processing' || f === filter || (counts?.[f] ?? 0) > 0,
  ).map((f) => ({ value: f, label: FILTER_LABELS[f], count: counts?.[f] }))

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">계약 · AI 검토</p>
          <h1 className="page-title">계약서</h1>
          <p className="page-desc">PDF 원문 확인부터 조건 확정, AI 독소조항 검토까지 한곳에서 처리하세요.</p>
        </div>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => inputRef.current?.click()}
          disabled={!!upload}
        >
          <UploadCloud size={16} strokeWidth={2} aria-hidden="true" />
          <span>계약서 PDF 올리기</span>
        </button>
      </div>

      <div className="kpi-grid">
        <ContractKpi
          label="전체 계약서"
          value={counts ? `${counts.all}건` : '—'}
          sub="보관 중인 계약 문서"
          icon={<FileText size={17} strokeWidth={1.75} />}
          active={filter === 'all'}
          onClick={() => setFilter('all')}
        />
        <ContractKpi
          label="조건 확인 필요"
          value={counts ? `${counts.needs_review}건` : '—'}
          sub="금액·납기·지급 조건 확정 대기"
          icon={<AlertCircle size={17} strokeWidth={1.75} />}
          tone={counts && counts.needs_review > 0 ? 'warn' : 'default'}
          active={filter === 'needs_review'}
          onClick={() => setFilter('needs_review')}
        />
        <ContractKpi
          label="AI 검토 완료"
          value={counts ? `${counts.analyzed}건` : '—'}
          sub="위험 조항 분석 및 문구 준비"
          icon={<Sparkles size={17} strokeWidth={1.75} />}
          tone="teal"
          active={filter === 'analyzed'}
          onClick={() => setFilter('analyzed')}
        />
        <ContractKpi
          label="확인 완료 · 처리 중"
          value={counts ? `${counts.ready + counts.processing}건` : '—'}
          sub={counts && counts.processing > 0 ? `추출·분석 진행 ${counts.processing}건` : '프로젝트 연결 가능'}
          icon={counts && counts.processing > 0 ? <Clock size={17} strokeWidth={1.75} /> : <CheckCircle2 size={17} strokeWidth={1.75} />}
          active={filter === 'ready' || filter === 'processing'}
          onClick={() => setFilter(counts && counts.processing > 0 ? 'processing' : 'ready')}
        />
      </div>

      <input
        ref={inputRef}
        type="file"
        accept="application/pdf,.pdf"
        className="visually-hidden"
        tabIndex={-1}
        onChange={(e) => {
          selectFile(e.target.files?.[0])
          e.target.value = ''
        }}
      />

      <motion.section
        className={`contract-upload-card${dragOver ? ' is-over' : ''}`}
        animate={{ scale: dragOver ? 1.008 : 1 }}
        transition={{ duration: 0.14 }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        aria-label="계약서 업로드"
      >
        <div className="contract-upload-main">
          <div className="contract-upload-icon" aria-hidden="true">
            <UploadCloud size={22} strokeWidth={1.8} />
          </div>
          <div className="contract-upload-copy">
            {upload ? (
              <>
                <strong>{upload.name} 올리는 중…</strong>
                <ProgressBar value={Math.round(upload.progress * 100)} label="업로드 진행률" />
              </>
            ) : (
              <>
                <strong>계약서 PDF를 끌어 놓거나 파일을 선택하세요</strong>
                <span className="muted small">
                  텍스트 PDF와 스캔 PDF(OCR) 모두 지원 · 최대 {MAX_MB}MB, 50쪽
                </span>
              </>
            )}
          </div>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => inputRef.current?.click()}
            disabled={!!upload}
          >
            파일 선택
          </button>
        </div>

        <div className="contract-upload-foot">
          <div className="contract-flow-pills" aria-label="계약서 검토 순서">
            <span className="contract-flow-pill">1. PDF 업로드</span>
            <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
            <span className="contract-flow-pill">2. 금액·납기 확인</span>
            <ArrowRight size={12} strokeWidth={2} aria-hidden="true" />
            <span className="contract-flow-pill">3. AI 조항 검토 · 프로젝트 생성</span>
          </div>
          <span className="contract-privacy-note">
            <ShieldCheck size={13} strokeWidth={2} aria-hidden="true" />
            <span>비공개 저장 · 전송 전 개인정보 자동 마스킹</span>
          </span>
        </div>
      </motion.section>

      {pendingFile && (
        <Dialog
          open
          title="계약서 업무 종류 선택"
          onClose={() => {
            if (!upload) {
              setUploadError(null)
              setPendingFile(null)
            }
          }}
          footer={
            <>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!!upload}
                onClick={() => {
                  setUploadError(null)
                  setPendingFile(null)
                }}
              >
                취소
              </button>
              <button type="submit" form="contract-upload-job" className="btn btn-primary" disabled={!jobType || !!upload}>
                {upload ? '저장 중…' : '계약서 업로드'}
              </button>
            </>
          }
        >
          <form
            id="contract-upload-job"
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (jobType) void startUpload(pendingFile, jobType, saveAsDefault && me.data?.job_type === null)
            }}
          >
            <p>{pendingFile.name}</p>
            <SelectField
              label="직업군"
              options={CREATION_JOB_TYPE_OPTIONS}
              value={jobType}
              onChange={(e) => setJobType(e.target.value as JobType | '')}
              hint={!jobType ? CREATION_JOB_TYPE_HINT : undefined}
              disabled={!!upload}
              required
              autoFocus
            />
            {me.data?.job_type === null && <DefaultJobTypeCheckbox checked={saveAsDefault} onChange={setSaveAsDefault} />}
            {upload && <ProgressBar value={Math.round(upload.progress * 100)} label="계약서 파일 업로드 진행률" />}
            {uploadError && (
              <p className="alert alert-error" role="alert">
                {uploadError}
              </p>
            )}
          </form>
        </Dialog>
      )}
      {uploadError && !pendingFile && (
        <div className="alert alert-error" role="alert" style={{ marginBottom: 18 }}>
          {uploadError}
        </div>
      )}

      <div className="billing-filter-bar">
        <div className="focus-segmented billing-status-tabs" role="tablist" aria-label="계약서 상태">
          {tabs.map((tab) => {
            const active = filter === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={`focus-seg-btn${active ? ' is-active' : ''}`}
                onClick={() => setFilter(tab.value)}
              >
                {active && (
                  <motion.span
                    layoutId="contract-filter-bg"
                    className="focus-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <span className="focus-seg-label">
                  {tab.label}
                  {tab.count !== undefined && <span className="focus-seg-count"> ({tab.count})</span>}
                </span>
              </button>
            )
          })}
        </div>

        <div className="contract-search-wrap">
          <Search size={15} strokeWidth={1.8} className="contract-search-icon" aria-hidden="true" />
          <input
            className="input contract-search-input"
            type="search"
            placeholder="계약서 또는 거래처 검색"
            aria-label="계약서 또는 거래처 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <section className="card" aria-labelledby="contract-list-title">
        <div className="card-head">
          <h2 id="contract-list-title" className="card-title">
            내 계약서
          </h2>
          <span className="muted small mono-num">
            {contracts.data ? `${contracts.data.items.length}건 · 최근 업로드순` : '최근 업로드순'}
          </span>
        </div>

        {contracts.isPending ? (
          <Loading />
        ) : contracts.isError ? (
          <LoadError error={contracts.error} onRetry={() => void contracts.refetch()} />
        ) : contracts.data.items.length === 0 ? (
          <EmptyState title={query ? '검색 결과가 없어요.' : '아직 올린 계약서가 없어요.'}>
            {!query && (
              <button type="button" className="btn btn-secondary" onClick={() => inputRef.current?.click()}>
                첫 계약서 PDF 올리기
              </button>
            )}
          </EmptyState>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.ul
              key={`${filter}:${query}`}
              className="contract-card-list"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
            >
              {contracts.data.items.map((c) => {
                const badge = STATUS_BADGE[c.status]
                const iconTone =
                  c.status === 'analyzed' || c.status === 'ready'
                    ? 'is-ok'
                    : c.status === 'failed' || c.status === 'needs_review'
                      ? 'is-warn'
                      : 'is-neutral'
                return (
                  <li key={c.id} className="contract-list-item">
                    <Link to={`/contracts/${c.id}`} className="contract-item-main">
                      <span className={`contract-doc-tile ${iconTone}`} aria-hidden="true">
                        {c.status === 'analyzed' || c.status === 'ready' ? (
                          <FileCheck2 size={18} strokeWidth={1.8} />
                        ) : c.status === 'failed' || c.status === 'needs_review' ? (
                          <FileWarning size={18} strokeWidth={1.8} />
                        ) : (
                          <FileClock size={18} strokeWidth={1.8} />
                        )}
                      </span>
                      <div className="contract-item-info">
                        <div className="contract-item-title-row">
                          <strong className="contract-item-title">{c.title}</strong>
                          {c.page_count !== null && <span className="contract-page-pill">{c.page_count}쪽</span>}
                        </div>
                        <p className="contract-item-meta">
                          <span>{JOB_TYPE_SHORT[c.job_type]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{c.client?.name ?? '거래처 미지정'}</span>
                          <span aria-hidden="true">·</span>
                          <span className="mono-num">{formatFullDate(localDateOf(c.uploaded_at))}</span>
                        </p>
                      </div>
                    </Link>

                    <div className="contract-item-actions">
                      <span className={badge.className}>{badge.label}</span>
                      {c.status === 'analyzed' && (
                        <Link to={`/contracts/${c.id}/analysis`} className="focus-action-pill is-primary">
                          AI 검토 결과
                        </Link>
                      )}
                      {c.project_id ? (
                        <Link to={`/projects/${c.project_id}`} className="focus-action-pill">
                          프로젝트 보기
                        </Link>
                      ) : c.status === 'ready' || c.status === 'analyzed' ? (
                        <Link to={`/contracts/${c.id}/project`} className="focus-action-pill is-primary">
                          프로젝트 만들기
                        </Link>
                      ) : c.status === 'needs_review' ? (
                        <Link to={`/contracts/${c.id}`} className="focus-action-pill is-warn">
                          조건 확인
                        </Link>
                      ) : null}
                    </div>
                  </li>
                )
              })}
            </motion.ul>
          </AnimatePresence>
        )}
      </section>
    </>
  )
}
