import { useState } from 'react'
import { Link, useOutletContext } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertCircle,
  ArrowRight,
  Check,
  ChevronRight,
  Clock,
  Copy,
  FileUp,
  FolderKanban,
  Plus,
  Sparkles,
  Wallet,
  X,
} from 'lucide-react'

import type { User } from '../api/auth'
import { api } from '../api/client'
import { useCS } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { keys, useDashboard, type Dashboard } from '../api/projects'
import { NewProjectDialog } from '../components/ProjectForm'
import { EmptyState, LoadError, Loading, ProgressBar } from '../components/ui'
import { WeeklyScheduleCard } from '../components/WeeklyScheduleCard'
import { mergeUnifiedActions, todoPath, type InboxRow, type UnifiedActionItem } from '../lib/actionSummary'
import {
  JOB_TYPE_LABELS,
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
  try {
    await navigator.clipboard.writeText(text)
    showToast(toastMessage, { tone: 'info' })
  } catch {
    showToast('복사에 실패했어요. 직접 선택해 복사해 주세요.', { tone: 'warning' })
  }
}

/** 3단계 실데이터 우선순위 AI 매니저 브리핑 (실제 주의 항목이 0건이면 숨김) */
function AiBriefingCard({ dashboard }: { dashboard: Dashboard }) {
  const [copied, setCopied] = useState(false)

  const briefing = (() => {
    if (dashboard.ai_briefing) {
      const b = dashboard.ai_briefing
      return {
        context: b.evidence_page ? `${b.evidence_page}쪽 원문 근거` : '계약서 AI 검토',
        headline: `${b.contract_title} 주의 조항 ${b.caution_count}건`,
        body: b.explanation,
        draft: b.draft_message,
        copyLabel: '초안 복사',
        linkLabel: '원문 근거 보기',
        href: `/contracts/${b.contract_id}/analysis`,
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

  if (!briefing) return null

  const handleCopy = async () => {
    await copyText(briefing.draft, '초안을 클립보드에 복사했어요.')
    setCopied(true)
    window.setTimeout(() => setCopied(false), 1800)
  }

  return (
    <motion.section
      className="card ai-briefing-card"
      aria-labelledby="ai-briefing-title"
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      <div className="ai-briefing-top">
        <span className="ai-briefing-badge">
          <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
          <span>AI 매니저 브리핑</span>
        </span>
        <span className="ai-briefing-context">{briefing.context}</span>
      </div>

      <h2 id="ai-briefing-title" className="ai-briefing-headline">
        {briefing.headline}
      </h2>
      <p className="ai-briefing-body">{briefing.body}</p>

      <blockquote className="ai-briefing-quote">&ldquo;{briefing.draft}&rdquo;</blockquote>

      <div className="ai-briefing-actions">
        <button type="button" className="btn btn-primary btn-sm" onClick={() => void handleCopy()}>
          {copied ? (
            <>
              <Check size={14} strokeWidth={2.2} aria-hidden="true" />
              <span>복사됨</span>
            </>
          ) : (
            <>
              <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
              <span>{briefing.copyLabel}</span>
            </>
          )}
        </button>
        <Link to={briefing.href} className="ai-briefing-link">
          <span>{briefing.linkLabel}</span>
          <ChevronRight size={15} strokeWidth={1.8} aria-hidden="true" />
        </Link>
      </div>
    </motion.section>
  )
}

/** 왼쪽 하단 '지금 처리할 일 / 상대방 대기' 세그먼트 탭 카드 (헤더 '내 차례'와 숫자 100% 일치) */
function FocusActionsCard({
  today,
  mine,
  waiting,
  queueError,
  inboxError,
  onRetryQueue,
  onRetryInbox,
}: {
  today: string
  mine: UnifiedActionItem[]
  waiting: UnifiedActionItem[]
  queueError: unknown
  inboxError: unknown
  onRetryQueue: () => void
  onRetryInbox: () => void
}) {
  const qc = useQueryClient()
  const [view, setView] = useState<'mine' | 'waiting'>('mine')
  const [expanded, setExpanded] = useState(false)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  const activeItems = view === 'mine' ? mine : waiting
  const visible = expanded ? activeItems : activeItems.slice(0, 5)
  const hasMore = activeItems.length > 5

  const handleCompleteTask = async (item: UnifiedActionItem) => {
    if (!item.completableTaskId || !item.completableProjectId) return
    setBusyKey(item.key)
    try {
      await api('POST', `/tasks/${item.completableTaskId}/move`, { status: 'done', index: 0 })
      await Promise.all([
        qc.invalidateQueries({ queryKey: keys.dashboard }),
        qc.invalidateQueries({ queryKey: keys.projects }),
        qc.invalidateQueries({ queryKey: keys.tasks(item.completableProjectId) }),
      ])
      showToast(`«${item.title}» 작업을 완료했어요.`, {
        action: {
          label: '되돌리기',
          onClick: () => {
            void api('POST', `/tasks/${item.completableTaskId}/move`, { status: 'todo', index: 0 }).then(() =>
              Promise.all([
                qc.invalidateQueries({ queryKey: keys.dashboard }),
                qc.invalidateQueries({ queryKey: keys.projects }),
                qc.invalidateQueries({ queryKey: keys.tasks(item.completableProjectId!) }),
              ]),
            )
          },
        },
      })
    } finally {
      setBusyKey(null)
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
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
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
                transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              />
            )}
            <span className="focus-seg-label">
              상대방 대기 <span className="focus-seg-count">({waiting.length})</span>
            </span>
          </button>
        </div>
      </div>

      {Boolean(queueError) && <LoadError error={queueError} onRetry={onRetryQueue} />}
      {Boolean(inboxError) && <LoadError error={inboxError} onRetry={onRetryInbox} />}

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={view}
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.15, ease: 'easeOut' }}
        >
          {visible.length === 0 ? (
            <p className="focus-empty">
              {view === 'mine'
                ? '지금 바로 처리할 항목이 없어요. 여유 있게 다음 일정을 준비해 보세요.'
                : '상대방 응답을 기다리는 요청이 없어요.'}
            </p>
          ) : (
            <>
              <ul className="focus-list">
                {visible.map((item) => {
                  const dday = item.dueDate ? formatDday(today, item.dueDate) : null
                  const isBusy = busyKey === item.key
                  return (
                    <li key={item.key} className="focus-row">
                      {view === 'mine' && item.completableTaskId ? (
                        <button
                          type="button"
                          className="focus-check-btn"
                          disabled={isBusy}
                          aria-label={`${item.title} 완료 처리`}
                          onClick={() => void handleCompleteTask(item)}
                        />
                      ) : (
                        <span
                          className={`focus-status-dot${
                            item.isOverdue
                              ? ' is-danger'
                              : view === 'waiting'
                                ? ' is-waiting'
                                : ' is-active'
                          }`}
                          aria-hidden="true"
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
                        ) : dday && item.completableTaskId ? (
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

/** 누르면 숫자의 근거가 되는 목록으로 이동한다 */
function Kpi({
  label,
  value,
  sub,
  to,
  icon,
  tone = 'default',
}: {
  label: string
  value: string
  sub: string
  to: string
  icon: React.ReactNode
  tone?: 'default' | 'teal' | 'warn'
}) {
  return (
    <Link
      to={to}
      className={`card kpi kpi-link${tone !== 'default' ? ` kpi-tone-${tone}` : ''}`}
      aria-label={`${label} ${value} — 자세히 보기`}
    >
      <p className="kpi-label">
        <span>{label}</span>
        <span className="kpi-icon" aria-hidden="true">
          {icon}
        </span>
      </p>
      <p className="kpi-value">{value}</p>
      <p className="kpi-sub">{sub}</p>
    </Link>
  )
}

/** 03 통합 대시보드 (Stitch _13 고도화 4카드 구조) */
export function DashboardPage() {
  const user = useOutletContext<User>()
  const dashboard = useDashboard()
  const queue = useActionQueue()
  const inbox = useCS<InboxRow[]>('/inbox')
  const [creating, setCreating] = useState(false)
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
        : '오늘 급하게 처리할 항목이 없어요.'

  const head = (
    <div className="page-head dashboard-head">
      <div>
        <p className="page-eyebrow dashboard-date">{todayLine()}</p>
        <h1 className="page-title">안녕하세요, {displayName(user.name)}님</h1>
        {summaryLine && <p className="page-desc dashboard-summary-line">{summaryLine}</p>}
      </div>
      <div className="head-actions">
        <Link to="/contracts" className="btn btn-secondary">
          <FileUp size={16} strokeWidth={1.75} aria-hidden="true" />
          <span>계약서 PDF 올리기</span>
        </Link>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          <Plus size={16} strokeWidth={2} aria-hidden="true" />
          <span>새 프로젝트</span>
        </button>
      </div>
    </div>
  )

  const dialog = creating && <NewProjectDialog defaultJobType={user.job_type} onClose={() => setCreating(false)} />

  if (!dashboard.isSuccess) {
    return (
      <>
        {head}
        {dashboard.isError ? (
          <LoadError error={dashboard.error} onRetry={() => void dashboard.refetch()} />
        ) : (
          <Loading />
        )}
        {dialog}
      </>
    )
  }

  const d = dashboard.data
  const issuerContact = user.issuer_email || user.issuer_phone || user.issuer_contact
  const issuerReady = Boolean(user.issuer_name && user.bank_name && user.bank_account && issuerContact)
  const hasProject = d.active_projects > 0 || d.projects.length > 0
  const showSetupBar = !onboardingDismissed && (!issuerReady || !hasProject)

  return (
    <>
      {head}

      {showSetupBar && (
        <section className="dashboard-setup-strip" aria-label="초기 설정 안내">
          <div className="dashboard-setup-text">
            <span className="dashboard-setup-dot" aria-hidden="true" />
            {!issuerReady ? (
              <span>
                인보이스 발행을 위해 <strong>발행자·입금 계좌 정보</strong>를 등록하면 초기 설정이 끝나요.
              </span>
            ) : (
              <span>첫 프로젝트를 만들면 일정·작업·정산이 한곳에서 이어져요.</span>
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

      <div className="kpi-grid dashboard-kpis">
        <Kpi
          label="진행 중 프로젝트"
          value={`${d.active_projects}건`}
          sub={`이번 달 완료 작업 ${d.tasks_completed_this_month}개`}
          to="/projects?status=active"
          icon={<FolderKanban size={17} strokeWidth={1.75} />}
        />
        <Kpi
          label="이번 주 마감"
          value={`${d.tasks_due_this_week}건`}
          sub={d.nearest_due_date ? `가장 가까운 마감 ${formatMonthDay(d.nearest_due_date)}` : '예정된 마감 없음'}
          to={d.upcoming[0] ? `/projects/${d.upcoming[0].project_id}?tab=schedule` : '/projects?status=active'}
          icon={<Clock size={17} strokeWidth={1.75} />}
        />
        <Kpi
          label="이번 달 수입"
          value={formatWon(d.received_this_month)}
          sub={`발행 청구액 ${formatWon(d.billed_this_month)}`}
          to="/settlement"
          icon={<Wallet size={17} strokeWidth={1.75} />}
          tone="teal"
        />
        <Kpi
          label="미수금"
          value={formatWon(d.outstanding_total)}
          sub={`누적 입금액 ${formatWon(d.paid_total)}`}
          to="/invoices?group=outstanding"
          icon={<AlertCircle size={17} strokeWidth={1.75} />}
          tone={Number(d.outstanding_total) > 0 ? 'warn' : 'default'}
        />
      </div>

      <div className="dashboard-stitch-grid">
        <div className="dashboard-main-col">
          <WeeklyScheduleCard today={d.today} />

          <FocusActionsCard
            today={d.today}
            mine={unified.mine}
            waiting={unified.waiting}
            queueError={queue.error}
            inboxError={inbox.error}
            onRetryQueue={() => void queue.refetch()}
            onRetryInbox={() => void inbox.refetch()}
          />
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
                          <span>{JOB_TYPE_LABELS[p.job_type]}</span>
                          <span aria-hidden="true">·</span>
                          <span>{p.client.name}</span>
                          <span aria-hidden="true">·</span>
                          <span>
                            작업 {p.done_tasks}/{p.total_tasks}
                          </span>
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
              <span>전체 보기</span>
              <ArrowRight size={13} strokeWidth={1.8} style={{ display: 'inline', marginLeft: 3 }} aria-hidden="true" />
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
    </>
  )
}
