import { useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import {
  Check,
  Copy,
  FileUp,
  Plus,
  X,
} from 'lucide-react'

import { analysisKeys, type AnalysisView } from '../api/analysis'
import type { User } from '../api/auth'
import { api } from '../api/client'
import { useCS } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { useDashboard, type Dashboard } from '../api/projects'
import { useMonthlyIncome, type MonthlyIncome } from '../api/sharing'
import { NewProjectDialog } from '../components/ProjectForm'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  CB_EXPO,
  CorbelBadgePill,
  CorbelEqualiser,
  CorbelKpiTile,
  CorbelMiniBars,
  CorbelMiniRing,
  CorbelRevenueChart,
  CorbelSparkline,
  useDocumentTheme,
  type MonthlyChartDatum,
} from '../components/ui/corbel-charts'
import { EmptyState, LoadError, Loading, ProgressBar } from '../components/ui'
import { WeeklyScheduleCard, weekStartMonday } from '../components/WeeklyScheduleCard'
import { copyTextToClipboard } from '../lib/clipboard'
import { completeScheduleTask, mergeUnifiedActions, todoPath, type InboxRow, type UnifiedActionItem } from '../lib/actionSummary'
import {
  daysBetween,
  displayName,
  formatMonthDay,
  formatWon,
  todayLine,
} from '../lib/format'
import { showToast } from '../lib/toast'

export { todoPath }

const PAYMENT_STATUS: Record<Dashboard['invoices'][number]['payment_status'], string> = {
  unpaid: '미입금',
  partial: '일부 입금',
  paid: '완납',
}

const ONBOARDING_DISMISS_KEY = 'fh-onboarding-dismissed'
function loadOnboardingDismissed(): boolean {
  try {
    return localStorage.getItem(ONBOARDING_DISMISS_KEY) === '1'
  } catch {
    return false
  }
}

function formatDday(today: string, targetDate: string): { label: string; urgent: boolean; overdue: boolean } {
  const diff = daysBetween(today, targetDate)
  if (diff < 0) return { label: `D+${Math.abs(diff)}`, urgent: true, overdue: true }
  if (diff === 0) return { label: 'D-day', urgent: true, overdue: false }
  return { label: `D-${diff}`, urgent: diff <= 3, overdue: false }
}

async function copyText(text: string, toastMessage: string) {
  if (await copyTextToClipboard(text)) {
    showToast(toastMessage, { tone: 'info' })
    return true
  }
  showToast('복사에 실패했어요. 직접 선택해 복사해 주세요.', { tone: 'warning' })
  return false
}

function buildTrailingMonths(todayIso: string, income: MonthlyIncome | undefined, dashboard: Dashboard): MonthlyChartDatum[] {
  if (income && income.months.length > 0) {
    return income.months.map((m) => {
      const mm = Number(m.month.split('-')[1] ?? 1)
      return {
        month: m.month,
        label: `${mm}월`,
        received: Number(m.received) || 0,
        billed: Number(m.billed) || 0,
      }
    })
  }

  const [yStr, mStr] = todayIso.split('-')
  const baseYear = Number(yStr) || 2026
  const baseMonth = Number(mStr) || 12
  const out: MonthlyChartDatum[] = []
  for (let offset = 11; offset >= 0; offset -= 1) {
    const dt = new Date(Date.UTC(baseYear, baseMonth - 1 - offset, 1))
    const ym = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`
    const isCurrent = offset === 0
    out.push({
      month: ym,
      label: `${dt.getUTCMonth() + 1}월`,
      received: isCurrent ? Number(dashboard.received_this_month) || 0 : 0,
      billed: isCurrent ? Number(dashboard.billed_this_month) || 0 : 0,
    })
  }
  return out
}

function computeKpiRatios(d: Dashboard) {
  const rated = d.projects.filter((p) => p.progress_pct !== null)
  const avgProgress =
    rated.length > 0
      ? Math.round(rated.reduce((sum, p) => sum + (p.progress_pct ?? 0), 0) / rated.length)
      : d.active_projects === 0
        ? 100
        : 50

  const billedMonth = Number(d.billed_this_month) || 0
  const receivedMonth = Number(d.received_this_month) || 0
  const collectionPct =
    billedMonth > 0
      ? Math.min(100, Math.round((receivedMonth / billedMonth) * 100))
      : null

  return { avgProgress, collectionPct }
}

function AiBriefingCard({ dashboard }: { dashboard: Dashboard }) {
  const [copied, setCopied] = useState(false)
  const contractBriefing = dashboard.ai_briefing
  const contractId = contractBriefing?.contract_id ?? ''
  const analysis = useQuery({
    queryKey: analysisKeys.view(contractId),
    queryFn: () => api<AnalysisView>('GET', `/contracts/${contractId}/analysis`),
    enabled: Boolean(contractId && contractBriefing?.evidence_page),
  })
  const locatingEvidence = Boolean(contractBriefing?.evidence_page && analysis.isPending)

  const briefing = (() => {
    if (contractBriefing) {
      const b = contractBriefing
      const query = new URLSearchParams()
      if (b.evidence_page) {
        query.set('page', String(b.evidence_page))
        const clause = analysis.data?.analysis?.results.find((result) =>
          result.review_level === 'caution' && result.title === b.clause_title && result.explanation === b.explanation,
        )
        const evidence = clause?.evidence.find((item) => item.valid && item.page_no === b.evidence_page && item.block_key)
        if (evidence?.block_key) query.set('block', evidence.block_key)
      }
      return {
        context: b.evidence_page ? `${b.evidence_page}쪽 원문 근거` : '계약서 AI 검토',
        headline: `${b.contract_title} 주의 조항 ${b.caution_count}건`,
        body: b.explanation,
        draft: b.draft_message,
        copyLabel: '초안 복사',
        linkLabel: '원문 근거 보기',
        href: `/contracts/${b.contract_id}${query.size ? `?${query}` : ''}`,
      }
    }

    const overdueInv = dashboard.invoices.find((inv) => inv.is_overdue)
    if (overdueInv) {
      const draft = `안녕하세요, ${overdueInv.client_name} 담당자님. ${overdueInv.invoice_no}(${overdueInv.title}) 잔액 ${formatWon(overdueInv.balance)}의 지급 기한(${formatMonthDay(overdueInv.due_date)})이 지나 확인차 연락드립니다. 입금 예정 일정을 공유해 주시면 감사하겠습니다.`
      return {
        context: '지급 기한 경과',
        headline: `${overdueInv.client_name} 연체 입금 ${formatWon(overdueInv.balance)}`,
        body: `${overdueInv.invoice_no} · ${overdueInv.title}의 지급 기한(${formatMonthDay(overdueInv.due_date)})이 지났어요. 정중한 확인 문구를 준비했어요.`,
        draft,
        copyLabel: '안내 문구 복사',
        linkLabel: '인보이스 보기',
        href: `/invoices/${overdueInv.invoice_id}`,
      }
    }

    const urgentTask = dashboard.upcoming.find((t) => daysBetween(dashboard.today, t.due_date) <= 1)
    if (urgentTask) {
      const dday = formatDday(dashboard.today, urgentTask.due_date)
      const draft = `안녕하세요, ${urgentTask.project_name} 진행 상황 공유드립니다. '${urgentTask.title}' 항목을 ${formatMonthDay(urgentTask.due_date)} 일정에 맞춰 마무리 중입니다. 전달 전 추가로 반영할 내용이 있으면 편하게 말씀해 주세요.`
      return {
        context: dday.label === 'D-day' ? '오늘 마감' : '내일 마감',
        headline: `${urgentTask.project_name} 마감 임박`,
        body: `'${urgentTask.title}' 마감이 ${formatMonthDay(urgentTask.due_date)}(${dday.label})예요. 클라이언트에 보낼 짧은 진행 공유 초안을 준비했어요.`,
        draft,
        copyLabel: '진행 공유 복사',
        linkLabel: '작업 보드 보기',
        href: `/projects/${urgentTask.project_id}?tab=schedule&task=${urgentTask.task_id}`,
      }
    }

    return null
  })()

  const handleCopy = async () => {
    if (!briefing || !await copyText(briefing.draft, '초안을 클립보드에 복사했어요.')) return
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <section
      className="ai-briefing-card flex h-80 flex-col gap-3 rounded-[22px] bg-[var(--cb-glass)] p-5 shadow-[inset_0_0_0_1px_var(--cb-rim),var(--cb-shadow)]"
      aria-labelledby="ai-briefing-title"
    >
      <h2
        id="ai-briefing-title"
        className="text-[15.5px] font-semibold leading-snug tracking-[-0.02em] text-[var(--cb-text)]"
      >
        공자 브리핑
      </h2>
      {briefing && (
        <>
          <div className="min-h-0 flex-1 space-y-3 overflow-y-auto" tabIndex={0} role="region" aria-label="브리핑 내용">
            <Badge tone="neutral">{briefing.context}</Badge>
            <h3 className="text-[15.5px] font-semibold leading-snug tracking-[-0.02em] text-[var(--cb-text)]">
              {briefing.headline}
            </h3>
            <p className="text-[13px] leading-relaxed text-[var(--cb-muted)]">{briefing.body}</p>
            <blockquote className="rounded-2xl bg-[var(--cb-well)] px-4 py-3 text-[12.5px] leading-relaxed text-[var(--cb-text)]">
              &ldquo;{briefing.draft}&rdquo;
            </blockquote>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
            <Button variant="primary" size="sm" onClick={() => void handleCopy()}>
              {copied ? (
                <>
                  <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>복사됨</span>
                </>
              ) : (
                <>
                  <Copy size={13} strokeWidth={1.9} aria-hidden="true" />
                  <span>{briefing.copyLabel}</span>
                </>
              )}
            </Button>
            {locatingEvidence ? (
              <span role="status" className="text-[13px] text-[var(--cb-muted)]">원문 위치 확인 중…</span>
            ) : (
              <Link to={briefing.href} className={buttonVariants({ variant: 'ghost', size: 'sm' })}>
                {briefing.linkLabel}
              </Link>
            )}
          </div>
        </>
      )}
    </section>
  )
}

/** 왼쪽 하단 '지금 처리할 일 / 상대방 대기' 세그먼트 탭 카드 */
function FocusActionsCard({
  today,
  mine,
  waiting,
  queuePending,
  inboxPending,
  queueError,
  inboxError,
  onRetryQueue,
  onRetryInbox,
}: {
  today: string
  mine: UnifiedActionItem[]
  waiting: UnifiedActionItem[]
  queuePending: boolean
  inboxPending: boolean
  queueError: unknown
  inboxError: unknown
  onRetryQueue: () => void
  onRetryInbox: () => void
}) {
  const qc = useQueryClient()
  const [view, setView] = useState<'mine' | 'waiting'>('mine')
  const [expanded, setExpanded] = useState(false)
  const [taskPending, setTaskPending] = useState(false)

  const activeItems = view === 'mine' ? mine : waiting
  const visible = expanded ? activeItems : activeItems.slice(0, 5)
  const hasMore = activeItems.length > 5

  const loading = inboxPending || (view === 'mine' && queuePending)
  const hasError = Boolean(inboxError || (view === 'mine' && queueError))

  const handleCompleteTask = async (item: UnifiedActionItem) => {
    if (!item.completableTask || taskPending) return
    setTaskPending(true)
    try {
      await completeScheduleTask(qc, item.completableTask, item.title)
    } finally {
      setTaskPending(false)
    }
  }

  return (
    <section id="workflow-inbox" className="card focus-actions-card" aria-labelledby="todo-title">
      <div className="focus-tabs-head">
        <h2 id="todo-title" className="visually-hidden">
          지금 처리할 일 및 상대방 대기
        </h2>
        <div className="focus-segmented" role="tablist" aria-label="할 일 구분">
          <button
            type="button"
            role="tab"
            aria-selected={view === 'mine'}
            className={`focus-seg-btn${view === 'mine' ? ' is-active' : ''}`}
            onClick={() => {
              setView('mine')
              setExpanded(false)
            }}
          >
            {view === 'mine' && (
              <motion.span
                layoutId="focus-seg-indicator"
                className="focus-seg-bg"
                transition={{ duration: 0.15, ease: 'easeOut' }}
              />
            )}
            <span className="focus-seg-label">
              지금 처리할 일 <span className="focus-seg-count">({mine.length})</span>
            </span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={view === 'waiting'}
            className={`focus-seg-btn${view === 'waiting' ? ' is-active' : ''}`}
            onClick={() => {
              setView('waiting')
              setExpanded(false)
            }}
          >
            {view === 'waiting' && (
              <motion.span
                layoutId="focus-seg-indicator"
                className="focus-seg-bg"
                transition={{ duration: 0.15, ease: 'easeOut' }}
              />
            )}
            <span className="focus-seg-label">
              상대방 대기 <span className="focus-seg-count">({waiting.length})</span>
            </span>
          </button>
        </div>
      </div>

      {view === 'mine' && Boolean(queueError) && <LoadError error={queueError} onRetry={onRetryQueue} />}
      {Boolean(inboxError) && <LoadError error={inboxError} onRetry={onRetryInbox} />}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
        >
          {loading && !hasError && <p role="status" className="focus-empty">할 일을 불러오는 중이에요.</p>}
          {visible.length === 0 && !loading && !hasError && (
            <p className="focus-empty">
              {view === 'mine'
                ? '지금 처리할 항목이 없어요.'
                : '상대방 응답을 기다리는 요청이 없어요.'}
            </p>
          )}
          {visible.length > 0 && (
            <>
              <ul className="focus-list">
                {visible.map((item) => {
                  const dday = item.dueDate ? formatDday(today, item.dueDate) : null
                  return (
                    <li key={item.key} className="focus-row">
                      {view === 'mine' && item.completableTask && (
                        <button
                          type="button"
                          className="focus-check-btn"
                          disabled={taskPending}
                          aria-label={`${item.title} 완료 처리`}
                          onClick={() => void handleCompleteTask(item)}
                        />
                      )}

                      <Link to={item.href} className="focus-row-main">
                        <strong className="focus-row-title">{item.title}</strong>
                        {item.meta && <span className="focus-row-meta">{item.meta}</span>}
                      </Link>

                      <div className="focus-row-right">
                        {view === 'waiting' ? (
                          <button
                            type="button"
                            className="focus-remind-btn"
                            onClick={() => {
                              const projectPrefix = item.projectName ? `${item.projectName}의 ` : ''
                              const text = `안녕하세요, ${projectPrefix}'${item.title}' 항목 확인 부탁드립니다. 편하실 때 회신 주시면 다음 단계로 바로 진행하겠습니다.`
                              void copyText(text, '정중한 리마인드 문구를 복사했어요.')
                            }}
                          >
                            <Copy size={12} strokeWidth={1.8} aria-hidden="true" />
                            <span>리마인드 복사</span>
                          </button>
                        ) : dday && item.completableTask ? (
                          <Link
                            to={item.href}
                            className={`focus-action-pill${dday.overdue ? ' is-danger' : dday.urgent ? ' is-warn' : ''}`}
                          >
                            {dday.label}
                          </Link>
                        ) : (
                          <Link
                            to={item.href}
                            className={`focus-action-pill${
                              item.actionTone === 'danger'
                                ? ' is-danger'
                                : item.actionTone === 'primary'
                                  ? ' is-primary'
                                  : ''
                            }`}
                          >
                            {item.actionLabel ?? item.badgeLabel}
                          </Link>
                        )}
                      </div>
                    </li>
                  )
                })}
              </ul>
              {hasMore && (
                <div className="focus-more-wrap">
                  <button
                    type="button"
                    className="link-button small"
                    onClick={() => setExpanded((prev) => !prev)}
                  >
                    {expanded ? '접기' : `나머지 ${activeItems.length - 5}건 더 보기`}
                  </button>
                </div>
              )}
            </>
          )}
        </motion.div>
      </AnimatePresence>
    </section>
  )
}

/** 03 통합 대시보드 — Corbel Mono 벤토 분석 + 실데이터 운영 카드 */
export function DashboardPage() {
  const user = useOutletContext<User>()
  const theme = useDocumentTheme()
  const dashboard = useDashboard()
  const monthlyIncome = useMonthlyIncome({ months: 12 })
  const queue = useActionQueue()
  const inbox = useCS<InboxRow[]>('/inbox')
  const [creating, setCreating] = useState(false)
  const [calendarOpen, setCalendarOpen] = useState(false)
  const [onboardingDismissed, setOnboardingDismissed] = useState(loadOnboardingDismissed)

  const dismissOnboarding = () => {
    setOnboardingDismissed(true)
    try {
      localStorage.setItem(ONBOARDING_DISMISS_KEY, '1')
    } catch {
      /* ignore */
    }
  }

  const unified = mergeUnifiedActions(
    queue.data ?? [],
    inbox.data ?? [],
    dashboard.data?.todos ?? [],
    dashboard.data?.upcoming ?? [],
  )

  const summaryLine = !dashboard.isSuccess
    ? null
    : unified.mine.length > 0
      ? `오늘 확인할 항목 ${unified.mine.length}건이 있어요.`
      : dashboard.data.tasks_due_this_week > 0
        ? `이번 주 마감 작업 ${dashboard.data.tasks_due_this_week}건이 예정되어 있어요.`
        : queue.isPending || inbox.isPending || queue.isError || inbox.isError
          ? null
          : '오늘 급하게 처리할 항목이 없어요.'

  const head = (
    <div className="page-head dashboard-head">
      <div>
        <p className="page-eyebrow dashboard-date">{todayLine()}</p>
        <h1 className="page-title">안녕하세요, {displayName(user.name)}님</h1>
        {summaryLine && <p className="page-desc dashboard-summary-line">{summaryLine}</p>}
      </div>
      <div className="head-actions">
        <Link to="/contracts" className="cb-btn">
          <FileUp size={15} strokeWidth={1.8} aria-hidden="true" />
          <span>계약서 PDF 올리기</span>
        </Link>
        <button type="button" className="cb-btn cb-btn-ink" onClick={() => setCreating(true)}>
          <Plus size={15} strokeWidth={2.1} aria-hidden="true" />
          <span>새 프로젝트</span>
        </button>
      </div>
    </div>
  )

  const dialog = creating && <NewProjectDialog defaultJobType={user.job_type} onClose={() => setCreating(false)} />

  const d = dashboard.data
  const chartMonths = useMemo(
    () => (d ? buildTrailingMonths(d.today, monthlyIncome.data, d) : []),
    [d, monthlyIncome.data],
  )

  if (!dashboard.isSuccess || !d) {
    return (
      <div className="cb cb-embedded" data-palette="mono" data-theme={theme}>
        {head}
        {dashboard.isError ? (
          <LoadError error={dashboard.error} onRetry={() => void dashboard.refetch()} />
        ) : (
          <Loading />
        )}
        {dialog}
      </div>
    )
  }

  const issuerContact = user.issuer_email || user.issuer_phone || user.issuer_contact
  const issuerReady = Boolean(user.issuer_name && user.bank_name && user.bank_account && issuerContact)
  const hasProject = d.active_projects > 0 || d.projects.length > 0
  const showSetupBar = !onboardingDismissed && (!issuerReady || !hasProject)

  const ratios = computeKpiRatios(d)
  const receivedNum = Number(d.received_this_month) || 0
  const outstandingNum = Number(d.outstanding_total) || 0
  const last3Received = chartMonths.slice(-3).map((m) => m.received)
  const sparkValues = chartMonths.slice(-8).map((m) => m.received)

  const weekStart = weekStartMonday(d.today)
  const deadlineBuckets = [0, 1, 2, 3, 4, 5, 6].map((offset) =>
    d.upcoming.filter((t) => daysBetween(weekStart, t.due_date) === offset).length,
  )

  return (
    <div className="cb cb-embedded" data-palette="mono" data-theme={theme} data-shadcn="">
      {head}

      {showSetupBar && (
        <section className="dashboard-setup-strip" aria-label="초기 설정 안내">
          <div className="dashboard-setup-text">
            {!issuerReady ? (
              <span>
                인보이스 발행을 위해 <strong>발행자·입금 계좌 정보</strong>를 등록하면 초기 설정이 끝나요.
              </span>
            ) : (
              <span>아직 등록한 프로젝트가 없어요.</span>
            )}
          </div>
          <div className="dashboard-setup-actions">
            {!issuerReady ? (
              <Link to="/settings" className="btn btn-secondary btn-sm">
                설정하러 가기
              </Link>
            ) : (
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setCreating(true)}>
                첫 프로젝트 만들기
              </button>
            )}
            <button
              type="button"
              className="icon-button"
              aria-label="초기 설정 안내 닫기"
              onClick={dismissOnboarding}
            >
              <X size={15} strokeWidth={1.8} aria-hidden="true" />
            </button>
          </div>
        </section>
      )}

      <WeeklyScheduleCard today={d.today} fullOpen={calendarOpen} onFullOpenChange={setCalendarOpen} />

      <div className="@container my-5">
        <section aria-label="핵심 지표" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 @[760px]:grid-cols-4">
          <CorbelKpiTile
            index={0}
            tone="sky"
            label="이번 달 수입"
            valueText={formatWon(d.received_this_month)}
            numericValue={receivedNum}
            formatValue={(n) => formatWon(Math.round(n))}
            badge={
              ratios.collectionPct !== null && (
                <CorbelBadgePill
                  text={`수금률 ${ratios.collectionPct}%`}
                  tone={ratios.collectionPct >= 70 ? 'up' : 'warn'}
                />
              )
            }
            subText={ratios.collectionPct === null ? '이번 달 청구 없음' : `청구 ${formatWon(d.billed_this_month)}`}
            linkLabel="정산 내역 보기"
            to="/settlement"
            visual={<CorbelMiniBars values={last3Received} />}
          />

          <CorbelKpiTile
            index={1}
            tone="mint"
            label="미수금"
            valueText={formatWon(d.outstanding_total)}
            numericValue={outstandingNum}
            formatValue={(n) => formatWon(Math.round(n))}
            badge={
              d.overdue_invoice_count > 0 ? (
                <CorbelBadgePill text={`연체 ${d.overdue_invoice_count}건`} tone="down" />
              ) : d.unpaid_invoice_count > 0 ? (
                <CorbelBadgePill text={`미수 ${d.unpaid_invoice_count}건`} tone="warn" />
              ) : (
                <CorbelBadgePill text="미수금 없음" tone="neutral" />
              )
            }
            subText={`누적 ${formatWon(d.paid_total)}`}
            linkLabel="인보이스 보기"
            to="/invoices?group=outstanding"
            visual={<CorbelSparkline values={sparkValues} />}
          />

          <CorbelKpiTile
            index={2}
            tone="lemon"
            label="진행 중 프로젝트"
            valueText={`${d.active_projects}건`}
            numericValue={d.active_projects}
            formatValue={(n) => `${Math.round(n)}건`}
            subText={`이번 달 완료 작업 ${d.tasks_completed_this_month}개`}
            linkLabel="프로젝트 보기"
            to="/projects?status=active"
            visual={<CorbelMiniRing pct={ratios.avgProgress} />}
          />

          <CorbelKpiTile
            index={3}
            tone="coral"
            label="이번 주 마감"
            valueText={`${d.tasks_due_this_week}건`}
            numericValue={d.tasks_due_this_week}
            formatValue={(n) => `${Math.round(n)}건`}
            subText={d.nearest_due_date ? `가장 가까운 마감 ${formatMonthDay(d.nearest_due_date)}` : '예정된 마감 없음'}
            linkLabel="일정 보드 보기"
            onClick={() => setCalendarOpen(true)}
            visual={<CorbelEqualiser values={deadlineBuckets} />}
          />
        </section>
      </div>

      <div className="dashboard-stitch-grid">
        <div className="dashboard-main-col">
          <FocusActionsCard
            today={d.today}
            mine={unified.mine}
            waiting={unified.waiting}
            queuePending={queue.isPending}
            inboxPending={inbox.isPending}
            queueError={queue.isError ? queue.error : null}
            inboxError={inbox.isError ? inbox.error : null}
            onRetryQueue={() => void queue.refetch()}
            onRetryInbox={() => void inbox.refetch()}
          />
          <motion.section
            aria-label="월별 수입 추이"
            className="cb-pane p-5 max-sm:p-4"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.55, ease: CB_EXPO, delay: 0.14 }}
          >
            <CorbelRevenueChart months={chartMonths} loading={monthlyIncome.isPending} />
          </motion.section>
        </div>

        <div className="dashboard-side-col">
          <AiBriefingCard dashboard={d} />

          <section className="card active-projects-card" aria-labelledby="active-projects">
            <div className="card-head">
              <h2 id="active-projects" className="card-title">
                진행 프로젝트 현황
              </h2>
              <Link to="/projects" className="link-strong small">
                전체 {d.active_projects}건 보기
              </Link>
            </div>
            {d.projects.length === 0 ? (
              <EmptyState title="진행 중인 프로젝트가 없어요.">
                <button type="button" className="btn btn-secondary" onClick={() => setCreating(true)}>
                  새 프로젝트 만들기
                </button>
              </EmptyState>
            ) : (
              <ul className="dash-project-list">
                {d.projects.map((p) => {
                  const dday = p.due_date ? formatDday(d.today, p.due_date) : null
                  const unpaid = Number(p.outstanding_amount) > 0
                  return (
                    <li key={p.id} className="dash-project-card">
                      <Link to={`/projects/${p.id}`} className="dash-project-link">
                        <div className="dash-project-top">
                          <strong className="dash-project-name">{p.name}</strong>
                          {dday && (
                            <span
                              className={`dash-project-dday${
                                dday.overdue ? ' is-overdue' : dday.urgent ? ' is-urgent' : ''
                              }`}
                            >
                              {dday.label}
                            </span>
                          )}
                        </div>
                        <p className="dash-project-meta">
                          <span>{p.client.name}</span>
                          {unpaid && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="dash-project-unpaid">미수 {formatWon(p.outstanding_amount)}</span>
                            </>
                          )}
                        </p>
                        <div className="dash-project-progress">
                          <ProgressBar value={p.progress_pct} label={`${p.name} 진행률`} />
                          <span className="dash-project-pct">
                            {p.progress_pct === null ? '—' : `${p.progress_pct}%`}
                          </span>
                        </div>
                      </Link>
                      <div className="dash-project-quick" aria-label={`${p.name} 빠른 이동`}>
                        <Link to={`/projects/${p.id}?tab=schedule`} className="dash-quick-chip">
                          보드
                        </Link>
                        <Link to={`/invoices/new?project=${p.id}`} className="dash-quick-chip">
                          청구
                        </Link>
                      </div>
                    </li>
                  )
                })}
              </ul>
            )}
          </section>
        </div>
      </div>

      {d.invoices.length > 0 && (
        <section className="card" aria-labelledby="billing" style={{ marginTop: 20 }}>
          <div className="card-head">
            <h2 id="billing" className="card-title">
              미수 인보이스
            </h2>
            <Link to="/invoices" className="link-strong small">
              전체 보기
            </Link>
          </div>
          <div className="table-wrap">
            <table className="table table-links">
              <thead>
                <tr>
                  <th>인보이스</th>
                  <th>거래처</th>
                  <th className="num">청구 금액</th>
                  <th className="num">입금 금액</th>
                  <th>상태</th>
                </tr>
              </thead>
              <tbody>
                {d.invoices.map((inv) => (
                  <tr key={inv.invoice_id}>
                    <td>
                      <Link to={`/invoices/${inv.invoice_id}`} className="row-link">
                        {inv.invoice_no} · {inv.title}
                      </Link>
                    </td>
                    <td>
                      <Link to={`/projects/${inv.project_id}`} className="muted-link">
                        {inv.client_name}
                      </Link>
                    </td>
                    <td className="num">{formatWon(inv.total)}</td>
                    <td className="num">{formatWon(inv.paid_amount)}</td>
                    <td>
                      {inv.is_overdue ? (
                        <span className="badge badge-red">연체</span>
                      ) : (
                        <span className={inv.payment_status === 'partial' ? 'badge badge-amber' : 'badge badge-gray'}>
                          {PAYMENT_STATUS[inv.payment_status]}
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {dialog}
    </div>
  )
}
