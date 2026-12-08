import { useEffect, useRef, useState, type DragEvent } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import { FileUp, Search } from 'lucide-react'

import { useMe, type JobType } from '../api/auth'
import { ApiError } from '../api/client'
import { contractKeys, uploadContract, useContracts, type StatusGroup } from '../api/contracts'
import { messageOf } from '../api/messages'
import {
  CREATION_JOB_TYPE_OPTIONS,
  DefaultJobTypeCheckbox,
  useSaveDefaultJobType,
} from '../components/CreationJobType'
import { Dialog } from '../components/Dialog'
import { SelectField } from '../components/Field'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import {
  CB_EXPO,
  CorbelBadgePill,
  CorbelKpiTile,
  CorbelMiniRing,
  useDocumentTheme,
} from '@/components/ui/corbel-charts'
import { EmptyState, LoadError, Loading, ProgressBar } from '../components/ui'
import { STATUS_BADGE } from '../lib/contractStatus'
import { formatFullDate, JOB_TYPE_SHORT, localDateOf } from '../lib/format'
import { showToast } from '../lib/toast'
import { cn } from '@/lib/utils'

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

function statusTone(status: string): 'good' | 'warn' | 'danger' | 'neutral' | 'ink' {
  if (status === 'analyzed' || status === 'ready') return 'good'
  if (status === 'needs_review') return 'warn'
  if (status === 'failed') return 'danger'
  if (status === 'processing') return 'ink'
  return 'neutral'
}

/** 04 계약서 목록과 업로드 — Tailwind + shadcn + Corbel Mono */
export function ContractsPage() {
  const navigate = useNavigate()
  const qc = useQueryClient()
  const theme = useDocumentTheme()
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
  const analyzedPct = counts && counts.all > 0 ? Math.round((counts.analyzed / counts.all) * 100) : 0
  const tabs = FILTERS.filter(
    (f) => f === 'all' || f === 'needs_review' || f === 'processing' || f === filter || (counts?.[f] ?? 0) > 0,
  ).map((f) => ({ value: f, label: FILTER_LABELS[f], count: counts?.[f] }))

  return (
    <div className="cb cb-embedded flex flex-col gap-5" data-palette="mono" data-theme={theme} data-shadcn="">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-[var(--cb-text)]">
            계약서
          </h1>
          <p className="mt-1 text-[13px] text-[var(--cb-muted)]">
            PDF를 올리면 핵심 조건과 주의 조항을 검토하고 바로 프로젝트로 연결할 수 있어요.
          </p>
        </div>
        <Button variant="primary" onClick={() => inputRef.current?.click()} disabled={!!upload}>
          <FileUp size={15} strokeWidth={2} aria-hidden="true" />
          <span>계약서 PDF 올리기</span>
        </Button>
      </div>

      {/* Corbel Mono 4 KPI Bento */}
      <div className="@container">
        <section aria-label="계약서 현황" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 @[760px]:grid-cols-4">
          <CorbelKpiTile
            index={0}
            tone="sky"
            label="전체 계약서"
            valueText={counts ? `${counts.all}건` : '—'}
            numericValue={counts?.all}
            formatValue={(n) => `${Math.round(n)}건`}
            subText={counts && counts.all > 0 ? `AI 검토율 ${analyzedPct}%` : 'PDF 업로드로 시작'}
            active={filter === 'all'}
            onClick={() => setFilter('all')}
            visual={<CorbelMiniRing pct={analyzedPct} />}
          />
          <CorbelKpiTile
            index={1}
            tone="mint"
            label="조건 확인 필요"
            valueText={counts ? `${counts.needs_review}건` : '—'}
            numericValue={counts?.needs_review}
            formatValue={(n) => `${Math.round(n)}건`}
            badge={
              counts && counts.needs_review > 0 ? (
                <CorbelBadgePill text="확인 대기" tone="warn" />
              ) : undefined
            }
            subText="금액·납기·지급 조건 확정 대기"
            active={filter === 'needs_review'}
            onClick={() => setFilter('needs_review')}
          />
          <CorbelKpiTile
            index={2}
            tone="lemon"
            label="AI 검토 완료"
            valueText={counts ? `${counts.analyzed}건` : '—'}
            numericValue={counts?.analyzed}
            formatValue={(n) => `${Math.round(n)}건`}
            badge={counts && counts.analyzed > 0 ? <CorbelBadgePill text="검토됨" tone="up" /> : undefined}
            active={filter === 'analyzed'}
            onClick={() => setFilter('analyzed')}
          />
          <CorbelKpiTile
            index={3}
            tone="coral"
            label="확인 완료 · 처리 중"
            valueText={counts ? `${counts.ready + counts.processing}건` : '—'}
            numericValue={counts ? counts.ready + counts.processing : undefined}
            formatValue={(n) => `${Math.round(n)}건`}
            subText={counts && counts.processing > 0 ? `추출·분석 진행 ${counts.processing}건` : '프로젝트 연결 가능'}
            active={filter === 'ready' || filter === 'processing'}
            onClick={() => setFilter(counts && counts.processing > 0 ? 'processing' : 'ready')}
          />
        </section>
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

      {/* Corbel Dashed Dropzone */}
      <motion.section
        className={cn(
          'rounded-[22px] border border-dashed px-5 py-4 transition-colors',
          dragOver
            ? 'border-[var(--cb-text)] bg-[var(--cb-glass-3)]'
            : 'border-[var(--cb-line-2)] bg-[var(--cb-glass)]',
        )}
        animate={{ scale: dragOver ? 1.006 : 1 }}
        transition={{ duration: 0.14 }}
        onDragOver={(e) => {
          e.preventDefault()
          setDragOver(true)
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
        aria-label="계약서 업로드"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="grid min-w-0 flex-1 gap-1">
            {upload ? (
              <>
                <strong className="text-[13.5px] font-semibold text-[var(--cb-text)]">
                  {upload.name} 올리는 중…
                </strong>
                <ProgressBar value={Math.round(upload.progress * 100)} label="업로드 진행률" />
              </>
            ) : (
              <>
                <strong className="text-[14px] font-semibold text-[var(--cb-text)]">
                  계약서 PDF를 끌어 놓거나 파일을 선택하세요
                </strong>
                <span className="text-xs text-[var(--cb-faint)]">
                  PDF 파일(스캔본 포함), 최대 {MAX_MB}MB · 50쪽
                </span>
              </>
            )}
          </div>
          <Button variant="secondary" onClick={() => inputRef.current?.click()} disabled={!!upload}>
            파일 선택
          </Button>
        </div>
      </motion.section>

      {pendingFile && (
        <Dialog
          open
          title="계약서 검토 양식 선택"
          onClose={() => {
            if (!upload) {
              setUploadError(null)
              setPendingFile(null)
            }
          }}
          footer={
            <>
              <Button
                variant="secondary"
                disabled={!!upload}
                onClick={() => {
                  setUploadError(null)
                  setPendingFile(null)
                }}
              >
                취소
              </Button>
              <Button type="submit" form="contract-upload-job" variant="primary" disabled={!jobType || !!upload}>
                {upload ? '저장 중…' : '계약서 업로드'}
              </Button>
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
              label="기본 검토 양식"
              options={CREATION_JOB_TYPE_OPTIONS}
              value={jobType}
              onChange={(e) => setJobType(e.target.value as JobType | '')}
              hint="한 가지 양식으로 계약서를 검토해요. 디자인과 개발을 함께 맡았다면 프로젝트에서 작업마다 분류를 지정할 수 있어요."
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
        <div className="alert alert-error" role="alert">
          {uploadError}
        </div>
      )}

      {/* Corbel Filter Tabs + Pill Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
          role="tablist"
          aria-label="계약서 상태"
        >
          {tabs.map((tab) => {
            const active = filter === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                className={cn(
                  'fh-btn-motion relative inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold',
                  active ? 'text-[var(--cb-text)]' : 'text-[var(--cb-muted)]',
                )}
                onClick={() => setFilter(tab.value)}
              >
                {active && (
                  <motion.span
                    layoutId="contract-filter-bg"
                    className="absolute inset-0 rounded-full bg-[var(--cb-glass-3)] shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
                    transition={{ duration: 0.3, ease: CB_EXPO }}
                  />
                )}
                <span className="relative z-[1]">{tab.label}</span>
                {tab.count !== undefined && (
                  <span className="relative z-[1] mono-num text-[11px] opacity-70">({tab.count})</span>
                )}
              </button>
            )
          })}
        </div>

        <label className="relative min-w-[220px] flex-1 sm:max-w-[300px]">
          <span className="visually-hidden">계약서 또는 거래처 검색</span>
          <Search
            size={15}
            strokeWidth={1.8}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--cb-faint)]"
            aria-hidden="true"
          />
          <input
            className="h-9 w-full rounded-full border border-[var(--cb-line-2)] bg-[var(--cb-glass-2)] pl-9 pr-3.5 text-[13px] text-[var(--cb-text)] placeholder:text-[var(--cb-faint)] focus:border-[var(--cb-text)] focus:outline-none"
            type="search"
            placeholder="계약서 또는 거래처 검색"
            aria-label="계약서 또는 거래처 검색"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </label>
      </div>

      <Card aria-labelledby="contract-list-title">
        <CardHeader>
          <CardTitle id="contract-list-title">내 계약서</CardTitle>
          {contracts.data && <Badge tone="neutral" className="mono-num">{contracts.data.items.length}건</Badge>}
        </CardHeader>

        {contracts.isPending ? (
          <Loading />
        ) : contracts.isError ? (
          <LoadError error={contracts.error} onRetry={() => void contracts.refetch()} />
        ) : contracts.data.items.length === 0 ? (
          <EmptyState title={query ? '검색 결과가 없어요.' : '아직 올린 계약서가 없어요.'}>
            {!query && (
              <Button variant="secondary" onClick={() => inputRef.current?.click()}>
                첫 계약서 PDF 올리기
              </Button>
            )}
          </EmptyState>
        ) : (
          <AnimatePresence mode="wait" initial={false}>
            <motion.ul
              key={`${filter}:${query}`}
              className="m-0 grid list-none gap-2 p-0"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15 }}
            >
              {contracts.data.items.map((c) => {
                const badge = STATUS_BADGE[c.status]
                return (
                  <li
                    key={c.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-glass-2)] px-4 py-3.5 transition-colors hover:bg-[var(--cb-glass-3)]"
                  >
                    <Link to={`/contracts/${c.id}`} className="min-w-0 flex-1 no-underline">
                      <div className="flex flex-wrap items-center gap-2">
                        <strong className="truncate text-[14px] font-semibold text-[var(--cb-text)]">
                          {c.title}
                        </strong>
                        {c.page_count !== null && <Badge tone="neutral">{c.page_count}쪽</Badge>}
                      </div>
                      <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--cb-faint)]">
                        <span>{JOB_TYPE_SHORT[c.job_type]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{c.client?.name ?? '거래처 미지정'}</span>
                        <span aria-hidden="true">·</span>
                        <span className="mono-num">{formatFullDate(localDateOf(c.uploaded_at))}</span>
                      </p>
                    </Link>

                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(c.status)}>{badge.label}</Badge>
                      {c.project_id ? (
                        <Link
                          to={`/projects/${c.project_id}`}
                          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                        >
                          프로젝트 보기
                        </Link>
                      ) : c.status === 'ready' || c.status === 'analyzed' ? (
                        <Link
                          to={`/contracts/${c.id}/project`}
                          className={buttonVariants({ variant: 'primary', size: 'sm' })}
                        >
                          프로젝트 만들기
                        </Link>
                      ) : c.status === 'needs_review' ? (
                        <Link
                          to={`/contracts/${c.id}`}
                          className={buttonVariants({ variant: 'secondary', size: 'sm' })}
                        >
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
      </Card>
    </div>
  )
}
