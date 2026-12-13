import { useEffect, useState } from 'react'
import { ArrowUpRight, Plus } from 'lucide-react'
import { motion } from 'motion/react'
import { Link, useOutletContext, useSearchParams } from 'react-router'

import type { User } from '../api/auth'
import { useProjects, type ProjectStatus, type ProjectSummary } from '../api/projects'
import { NewProjectDialog } from '../components/ProjectForm'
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
import { CustomSelect } from '@/components/ui/custom-select'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatMonthDay, formatShortDate, formatWon, JOB_TYPE_SHORT, todayIso } from '../lib/format'
import { parseWonBigInt } from '../lib/invoiceCalc'
import { cn } from '@/lib/utils'

type Filter = ProjectStatus | 'all'
const FILTERS: Filter[] = ['all', 'active', 'completed', 'archived']
const FILTER_LABELS: Record<Filter, string> = { all: '전체', active: '진행 중', completed: '완료', archived: '보관' }

function ProjectCard({ project, index }: { project: ProjectSummary; index: number }) {
  const unpaidPositive = Number(project.outstanding_amount) > 0
  const pct = project.progress_pct ?? 0

  return (
    <motion.article
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: CB_EXPO, delay: Math.min(index, 8) * 0.035 }}
      className="flex min-w-0 flex-col justify-between gap-4 rounded-[22px] bg-[var(--cb-glass)] p-5 shadow-[inset_0_0_0_1px_var(--cb-rim),var(--cb-shadow)] transition-colors hover:bg-[var(--cb-glass-2)]"
    >
      <div className="grid gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <Badge tone="neutral">{JOB_TYPE_SHORT[project.job_type]}</Badge>
          <Badge tone={project.status === 'completed' ? 'good' : project.status === 'active' ? 'ink' : 'neutral'}>
            {FILTER_LABELS[project.status]}
          </Badge>
        </div>

        <div className="min-w-0">
          <h2 className="truncate text-[16px] font-semibold tracking-[-0.015em] text-[var(--cb-text)]">
            {project.name}
          </h2>
          <p className="mt-0.5 truncate text-[12.5px] text-[var(--cb-muted)]">{project.client.name}</p>
        </div>

        <div className="grid gap-2">
          <div
            className="h-2 w-full overflow-hidden rounded-full bg-[var(--cb-well)]"
            role="progressbar"
            aria-label={`${project.name} 진행률`}
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <motion.div
              className="h-full rounded-full bg-[var(--cb-pill)]"
              initial={{ width: 0 }}
              animate={{ width: `${Math.max(0, Math.min(100, pct))}%` }}
              transition={{ duration: 0.6, ease: CB_EXPO }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-[var(--cb-faint)]">
            <span className="mono-num font-medium">
              완료 {project.done_tasks} / {project.total_tasks}
            </span>
            <span>{project.due_date ? `마감 ${formatMonthDay(project.due_date)}` : '마감일 미정'}</span>
          </div>
        </div>

        <dl className="grid grid-cols-2 gap-2.5 rounded-[14px] bg-[var(--cb-well)] px-3.5 py-2.5">
          <div>
            <dt className="text-[11px] font-medium text-[var(--cb-faint)]">계약 금액</dt>
            <dd className="mono-num mt-0.5 text-[13.5px] font-semibold text-[var(--cb-text)]">
              {formatWon(project.contract_amount)}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-medium text-[var(--cb-faint)]">미수액</dt>
            <dd
              className={cn(
                'mono-num mt-0.5 text-[13.5px] font-semibold',
                unpaidPositive ? 'text-[var(--cb-warn)]' : 'text-[var(--cb-up)]',
              )}
            >
              {formatWon(project.outstanding_amount)}
            </dd>
          </div>
        </dl>
      </div>

      <div className="flex items-center gap-2 pt-0.5">
        <Link
          to={`/projects/${project.id}`}
          className={cn(buttonVariants({ variant: 'secondary', size: 'sm' }), 'flex-1')}
        >
          <span>프로젝트 열기</span>
          <ArrowUpRight size={14} strokeWidth={2} aria-hidden="true" />
        </Link>
        <Link
          to={`/projects/${project.id}`}
          className={buttonVariants({ variant: 'ghost', size: 'sm' })}
        >
          보드
        </Link>
      </div>
    </motion.article>
  )
}

/** 이번 달 일정: 진행 중 프로젝트의 시작일~납기를 이번 달 범위로 잘라 막대로 그린다. */
function MonthTimeline({ projects }: { projects: ProjectSummary[] }) {
  const today = todayIso()
  const [y, m] = today.split('-').map(Number) as [number, number]
  const daysInMonth = new Date(y, m, 0).getDate()
  const monthStart = `${today.slice(0, 7)}-01`
  const monthEnd = `${today.slice(0, 7)}-${String(daysInMonth).padStart(2, '0')}`
  const ticks = [1, 8, 15, 22, 29].filter((d) => d <= daysInMonth)
  const pos = (iso: string) => ((Number(iso.slice(8, 10)) - 1) / daysInMonth) * 100

  const rows = projects
    .filter((p) => p.status === 'active' && (p.start_date || p.due_date))
    .map((p) => ({ p, start: p.start_date ?? p.due_date!, end: p.due_date ?? p.start_date! }))
    .filter(({ start, end }) => start <= monthEnd && end >= monthStart)

  return (
    <Card className="mt-5" aria-labelledby="timeline-title">
      <CardHeader>
        <CardTitle id="timeline-title">이번 달 프로젝트 일정</CardTitle>
        <Badge tone="neutral">
          {y}년 {m}월
        </Badge>
      </CardHeader>
      {rows.length === 0 ? (
        <EmptyState title="이번 달에 걸친 진행 중 프로젝트가 없어요." />
      ) : (
        <div className="grid gap-3">
          <div className="grid grid-cols-[150px_1fr] items-center gap-4 max-sm:grid-cols-[100px_1fr]" aria-hidden="true">
            <span className="text-xs font-semibold text-[var(--cb-faint)]">프로젝트</span>
            <div className="relative h-6 border-b border-dashed border-[var(--cb-line-2)]">
              {ticks.map((d) => (
                <span
                  key={d}
                  className="absolute top-1/2 text-[11px] text-[var(--cb-faint)]"
                  style={{
                    left: `${((d - 1) / daysInMonth) * 100}%`,
                    transform:
                      d === 1
                        ? 'translateY(-50%)'
                        : d >= 28
                          ? 'translate(-100%, -50%)'
                          : 'translate(-50%, -50%)',
                  }}
                >
                  {d}일
                </span>
              ))}
              <span
                className="absolute bottom-0 top-0 w-0.5 bg-[var(--cb-pill)]"
                style={{ left: `${pos(today)}%` }}
              />
            </div>
          </div>
          {rows.map(({ p, start, end }, i) => {
            const from = start < monthStart ? monthStart : start
            const to = end > monthEnd ? monthEnd : end
            const left = pos(from)
            const width = Math.max(pos(to) - left + 100 / daysInMonth, 100 / daysInMonth)
            const toneClass =
              i % 3 === 0
                ? 'bg-[var(--cb-pill)] text-[var(--cb-on-pill)]'
                : i % 3 === 1
                  ? 'bg-[var(--cb-c3)] text-[#ffffff]'
                  : 'cb-hatch border border-[var(--cb-line-2)] text-[var(--cb-text)]'
            return (
              <div key={p.id} className="grid grid-cols-[150px_1fr] items-center gap-4 max-sm:grid-cols-[100px_1fr]">
                <Link
                  to={`/projects/${p.id}`}
                  className="truncate text-[13px] font-semibold text-[var(--cb-text)] no-underline hover:underline"
                >
                  {p.name}
                </Link>
                <div className="relative h-8 rounded-full bg-[var(--cb-well)]">
                  <span
                    className={cn(
                      'absolute inset-y-1 flex items-center overflow-hidden whitespace-nowrap rounded-full px-2.5 text-[11px] font-semibold',
                      toneClass,
                    )}
                    style={{ left: `${left}%`, width: `${width}%` }}
                    title={`${start} ~ ${end}`}
                  >
                    {formatShortDate(start)} ~ {formatShortDate(end)}
                  </span>
                </div>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

/** 08 프로젝트 목록 — Tailwind + shadcn + Corbel Mono */
export function ProjectsPage() {
  const user = useOutletContext<User>()
  const theme = useDocumentTheme()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = (FILTERS.find((f) => f === searchParams.get('status')) ?? 'active') as Filter
  const projects = useProjects(filter)
  const [creating, setCreating] = useState(false)

  const counts = projects.data?.counts
  const statusItems = projects.data?.items ?? []
  const jobCounts = new Map<ProjectSummary['job_type'], number>()
  for (const { job_type } of statusItems) {
    jobCounts.set(job_type, (jobCounts.get(job_type) ?? 0) + 1)
  }
  const requestedJobType = searchParams.get('job_type')
  const jobFilter = [...jobCounts.keys()].find((jobType) => jobType === requestedJobType) ?? 'all'
  const items = jobFilter === 'all' ? statusItems : statusItems.filter((project) => project.job_type === jobFilter)

  useEffect(() => {
    if (projects.isSuccess && !projects.isFetching && requestedJobType !== null && jobFilter === 'all') {
      const next = new URLSearchParams(searchParams)
      next.delete('job_type')
      setSearchParams(next, { replace: true })
    }
  }, [jobFilter, projects.isSuccess, projects.isFetching, requestedJobType, searchParams, setSearchParams])

  function selectStatus(status: Filter) {
    const next = new URLSearchParams(searchParams)
    if (status === 'active') next.delete('status')
    else next.set('status', status)
    setSearchParams(next, { replace: true })
  }

  const rated = items.filter((p) => p.progress_pct !== null)
  const avgProgress =
    rated.length > 0
      ? Math.round(rated.reduce((sum, p) => sum + (p.progress_pct ?? 0), 0) / rated.length)
      : 0
  const totalContract = items.reduce((sum, p) => sum + parseWonBigInt(p.contract_amount), 0n)
  const totalOutstanding = items.reduce((sum, p) => sum + parseWonBigInt(p.outstanding_amount), 0n)

  const tabs = FILTERS.filter((f) => f !== 'archived' || (counts?.archived ?? 0) > 0).map((f) => ({
    value: f,
    label: FILTER_LABELS[f],
    count: counts?.[f],
  }))

  return (
    <div className="cb cb-embedded flex flex-col gap-5" data-palette="mono" data-theme={theme} data-shadcn="">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-[var(--cb-text)]">
            프로젝트
          </h1>
          <p className="mt-1 text-[13px] text-[var(--cb-muted)]">
            진행 중인 작업 보드와 계약 금액, 마감 일정을 한눈에 관리하세요.
          </p>
        </div>
        <Button variant="primary" onClick={() => setCreating(true)}>
          <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
          <span>새 프로젝트</span>
        </Button>
      </div>

      {counts && counts.active >= 5 && <p className="small" role="status">
        진행 중 {counts.active}개 · 무료 요금제 기준은 5개예요. 현재는 계속 등록할 수 있어요.{' '}
        <Link to="/plans?view=compare" className="link-strong">요금제 비교</Link>
      </p>}
      {/* Corbel Mono 4 KPI Bento */}
      <div className="@container">
        <section aria-label="프로젝트 요약" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 @[760px]:grid-cols-4">
          <CorbelKpiTile
            index={0}
            tone="sky"
            label="진행 중 프로젝트"
            valueText={counts ? `${counts.active}건` : '—'}
            numericValue={counts?.active}
            formatValue={(n) => `${Math.round(n)}건`}
            subText={counts ? `전체 ${counts.all}건` : undefined}
            active={filter === 'active'}
            onClick={() => selectStatus('active')}
            visual={<CorbelMiniRing pct={avgProgress} />}
          />
          <CorbelKpiTile
            index={1}
            tone="mint"
            label="완료 프로젝트"
            valueText={counts ? `${counts.completed}건` : '—'}
            numericValue={counts?.completed}
            formatValue={(n) => `${Math.round(n)}건`}
            subText="포트폴리오 연결 가능"
            active={filter === 'completed'}
            onClick={() => selectStatus('completed')}
          />
          <CorbelKpiTile
            index={2}
            tone="lemon"
            label="현재 목록 계약액"
            valueText={formatWon(totalContract.toString())}
            subText={`${items.length}개 프로젝트 합계`}
          />
          <CorbelKpiTile
            index={3}
            tone="coral"
            label="현재 목록 미수액"
            valueText={formatWon(totalOutstanding.toString())}
            badge={
              items.length === 0 ? (
                <CorbelBadgePill text="항목 없음" tone="neutral" />
              ) : totalOutstanding > 0n ? (
                <CorbelBadgePill text="정산 대기" tone="warn" />
              ) : (
                <CorbelBadgePill text="완납" tone="up" />
              )
            }
          />
        </section>
      </div>

      {/* Corbel Pill Status Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          className="inline-flex flex-wrap gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
          role="tablist"
          aria-label="프로젝트 상태"
        >
          {tabs.map((tab) => {
            const active = filter === tab.value
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => selectStatus(tab.value)}
                className={cn(
                  'fh-btn-motion relative inline-flex h-8 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-semibold',
                  active ? 'text-[var(--cb-text)]' : 'text-[var(--cb-muted)]',
                )}
              >
                {active && (
                  <motion.span
                    layoutId="projects-filter-pill"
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
        <CustomSelect
          aria-label="직군 필터"
          size="pill"
          className="ml-auto max-w-full"
          value={jobFilter}
          disabled={projects.isPending || projects.isError}
          onChange={(event) => {
            const next = new URLSearchParams(searchParams)
            const value = event.target.value
            if (value === 'all') next.delete('job_type')
            else next.set('job_type', value)
            setSearchParams(next, { replace: true })
          }}
        >
          <option value="all">전체 직군{projects.data ? ` (${statusItems.length})` : ''}</option>
          {[...jobCounts].map(([jobType, count]) => (
            <option key={jobType} value={jobType}>{JOB_TYPE_SHORT[jobType]} ({count})</option>
          ))}
        </CustomSelect>
      </div>

      {projects.isPending ? (
        <Loading />
      ) : projects.isError ? (
        <LoadError error={projects.error} onRetry={() => void projects.refetch()} />
      ) : items.length === 0 ? (
        <Card>
          {filter === 'completed' ? (
            <EmptyState title="아직 완료한 프로젝트가 없어요.">
              <p className="m-0 text-[13px] text-[var(--cb-muted)]">
                {(counts?.active ?? 0) > 0
                  ? '진행 중인 프로젝트를 완료하면 여기에 정리돼요.'
                  : '프로젝트를 진행하고 완료하면 여기에 기록돼요.'}
              </p>
              {(counts?.active ?? 0) > 0 && (
                <Button variant="secondary" onClick={() => selectStatus('active')}>
                  진행 중 프로젝트 보기 ({counts?.active})
                </Button>
              )}
            </EmptyState>
          ) : filter === 'archived' ? (
            <EmptyState title="보관한 프로젝트가 없어요.">
              {(counts?.active ?? 0) > 0 ? (
                <Button variant="secondary" onClick={() => selectStatus('active')}>
                  진행 중 프로젝트 보기 ({counts?.active})
                </Button>
              ) : (counts?.all ?? 0) > 0 ? (
                <Button variant="secondary" onClick={() => selectStatus('all')}>
                  전체 프로젝트 보기
                </Button>
              ) : null}
            </EmptyState>
          ) : (
            <EmptyState title={filter === 'active' ? '진행 중인 프로젝트가 없어요.' : '아직 등록한 프로젝트가 없어요.'}>
              <Button variant="secondary" onClick={() => setCreating(true)}>
                새 프로젝트 만들기
              </Button>
            </EmptyState>
          )}
        </Card>
      ) : (
        <div className="@container">
          <div className="grid grid-cols-1 gap-4 @[680px]:grid-cols-2 @[1060px]:grid-cols-3">
            {items.map((p, idx) => (
              <ProjectCard key={p.id} project={p} index={idx} />
            ))}
          </div>
          {(filter === 'active' || filter === 'all') && <MonthTimeline projects={items} />}
        </div>
      )}

      {creating && <NewProjectDialog defaultJobType={user.job_type} onClose={() => setCreating(false)} />}
    </div>
  )
}
