import { useState } from 'react'
import { Link, useOutletContext } from 'react-router'

import type { User } from '../api/auth'
import { useCS } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { useDashboard, type Dashboard } from '../api/projects'
import { PersonalCalendar } from '../components/PersonalCalendar'
import { NewProjectDialog } from '../components/ProjectForm'
import { EmptyState, LoadError, Loading, ProgressBar } from '../components/ui'
import { displayName, formatMonthDay, formatShortDate, formatWon, todayLine } from '../lib/format'

const PAYMENT_STATUS: Record<Dashboard['invoices'][number]['payment_status'], string> = {
  unpaid: '미입금',
  partial: '일부 입금',
  paid: '완납',
}

type Todo = Dashboard['todos'][number]

/** 할 일의 target을 실제 화면 경로로 바꾼다 */
export function todoPath(t: Todo): string {
  switch (t.target) {
    case 'contract':
      return `/contracts/${t.target_id}`
    case 'contract_project':
      return `/contracts/${t.target_id}/project`
    case 'invoice':
      return `/invoices/${t.target_id}`
    case 'invoice_new':
      return `/invoices/new?project=${t.target_id}`
    case 'project':
      return t.kind === 'client_revision' || t.kind === 'client_feedback'
        ? `/projects/${t.target_id}?section=share`
        : `/projects/${t.target_id}`
    case 'project_revision':
      return `/projects/${t.target_id}/revise`
  }
}

const TODO_BADGE: Record<Todo['tone'], string> = {
  warning: 'badge badge-red',
  action: 'badge badge-green',
  info: 'badge badge-gray',
}
const TODO_LABEL: Record<Todo['tone'], string> = { warning: '급해요', action: '할 일', info: '추천' }

type InboxRow = {
  project_id: string
  project_name: string
  event_id: string
  kind: 'conversation' | 'deliveries' | 'schedule' | 'professional' | 'tasks'
  title: string
  detail: string
  bucket: 'mine' | 'waiting'
  side: 'freelancer' | 'client'
}

const INBOX_KIND_LABEL: Record<InboxRow['kind'], string> = {
  conversation: '대화',
  deliveries: '검수',
  schedule: '일정',
  professional: '자료',
  tasks: '고객 자료',
}

const inboxTabFor = (kind: InboxRow['kind']) =>
  kind === 'tasks' ? 'schedule' : kind === 'professional' ? 'professional' : kind

type UnifiedItem = {
  key: string
  href: string
  badgeClass: string
  badgeLabel: string
  title: string
  meta: string
  priority: number
}

/** 대시보드 통합 액션 큐: 거래 엔진 큐 + 협업 요청함 + 계약/청구 할 일을 중복 없이 하나로 묶는다 */
function UnifiedActionCard({ todos }: { todos: Todo[] }) {
  const queue = useActionQueue()
  const inbox = useCS<InboxRow[]>('/inbox')
  const [view, setView] = useState<'mine' | 'waiting'>('mine')
  const [expanded, setExpanded] = useState(false)

  const queueItems = queue.data ?? []
  const inboxRows = (inbox.data ?? []).filter((item) => item.side === 'freelancer')
  const waitingRows = inboxRows.filter((item) => item.bucket === 'waiting')

  const mergedMine: UnifiedItem[] = []
  const coveredProjectCats = new Set<string>()

  for (const item of queueItems) {
    if (item.project_id) {
      coveredProjectCats.add(`${item.project_id}:${item.category}`)
    }
    mergedMine.push({
      key: `aq:${item.key}`,
      href: item.href,
      badgeClass: item.is_overdue
        ? 'badge badge-red'
        : item.side === 'client'
          ? 'badge badge-info'
          : 'badge badge-green',
      badgeLabel: item.is_overdue ? '기한 경과' : item.side === 'client' ? '의뢰 공간' : '내 차례',
      title: item.title,
      meta: [item.project_name, item.detail].filter(Boolean).join(' · '),
      priority: item.is_overdue ? 200 : 100 + item.priority,
    })
  }

  for (const row of inboxRows) {
    if (row.bucket !== 'mine') continue
    // 검수·자료는 action-queue와 겹치므로 대화·일정·미포함 항목만 보강한다
    if (row.kind === 'deliveries' && coveredProjectCats.has(`${row.project_id}:delivery_review`)) continue
    if (
      row.kind === 'tasks' &&
      (coveredProjectCats.has(`${row.project_id}:material_request`) ||
        coveredProjectCats.has(`${row.project_id}:material_sufficiency`))
    ) {
      continue
    }
    mergedMine.push({
      key: `inbox:${row.kind}:${row.event_id}`,
      href: `/projects/${row.project_id}?tab=${inboxTabFor(row.kind)}`,
      badgeClass: 'badge badge-info',
      badgeLabel: INBOX_KIND_LABEL[row.kind],
      title: row.title,
      meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
      priority: 120,
    })
  }

  for (const t of todos) {
    if (
      (t.kind === 'client_revision' || t.kind === 'client_feedback') &&
      coveredProjectCats.has(`${t.target_id}:delivery_review`)
    ) {
      continue
    }
    mergedMine.push({
      key: `todo:${t.kind}:${t.target_id}:${t.title}`,
      href: todoPath(t),
      badgeClass: TODO_BADGE[t.tone],
      badgeLabel: TODO_LABEL[t.tone],
      title: t.title,
      meta: `${t.detail}${t.due_date ? ` · ${formatShortDate(t.due_date)}` : ''}`,
      priority: t.tone === 'warning' ? 180 : t.tone === 'action' ? 90 : 50,
    })
  }

  mergedMine.sort((a, b) => b.priority - a.priority)

  const activeItems: UnifiedItem[] =
    view === 'mine'
      ? mergedMine
      : waitingRows.map((row) => ({
          key: `wait:${row.kind}:${row.event_id}`,
          href: `/projects/${row.project_id}?tab=${inboxTabFor(row.kind)}`,
          badgeClass: 'badge badge-gray',
          badgeLabel: INBOX_KIND_LABEL[row.kind],
          title: row.title,
          meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
          priority: 0,
        }))

  const visible = expanded ? activeItems : activeItems.slice(0, 6)
  const hasMore = activeItems.length > 6

  return (
    <section id="workflow-inbox" className="card todo-card" aria-labelledby="todo-title">
      <div className="card-head">
        <div>
          <h2 id="todo-title" className="card-title">
            오늘 내가 처리할 일
          </h2>
          <p className="muted small" style={{ margin: '4px 0 0' }}>
            계약·청구·검수·자료·일정 요청을 한곳에 모았습니다. 실제 처리를 마치면 자동으로 정리됩니다.
          </p>
        </div>
        <div className="head-actions" role="group" aria-label="할 일 보기 전환">
          <button
            type="button"
            className={view === 'mine' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
            aria-pressed={view === 'mine'}
            onClick={() => {
              setView('mine')
              setExpanded(false)
            }}
          >
            내 차례 {mergedMine.length}
          </button>
          <button
            type="button"
            className={view === 'waiting' ? 'btn btn-primary btn-sm' : 'btn btn-secondary btn-sm'}
            aria-pressed={view === 'waiting'}
            onClick={() => {
              setView('waiting')
              setExpanded(false)
            }}
          >
            상대방 대기 {waitingRows.length}
          </button>
        </div>
      </div>

      {queue.error && <LoadError error={queue.error} onRetry={() => void queue.refetch()} />}
      {inbox.error && <LoadError error={inbox.error} onRetry={() => void inbox.refetch()} />}

      {visible.length === 0 ? (
        view === 'mine' ? (
          <EmptyState title="지금 밀린 일이 없어요.">
            <Link to="/contracts" className="btn btn-secondary">
              새 계약서 올리기
            </Link>
          </EmptyState>
        ) : (
          <EmptyState title="상대방 응답을 기다리는 요청이 없어요." />
        )
      ) : (
        <>
          <ul className="row-list">
            {visible.map((item) => (
              <li key={item.key}>
                <Link to={item.href} className="todo-row">
                  <span className={item.badgeClass}>{item.badgeLabel}</span>
                  <div>
                    <strong>{item.title}</strong>
                    <span className="muted">{item.meta}</span>
                  </div>
                  <span className="todo-arrow" aria-hidden="true">
                    →
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {hasMore && (
            <div style={{ marginTop: 12, textAlign: 'center' }}>
              <button
                type="button"
                className="link-button small"
                onClick={() => setExpanded((prev) => !prev)}
              >
                {expanded ? '접기 ▴' : `나머지 ${activeItems.length - 6}건 더 보기 ▾`}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** 누르면 숫자의 근거가 되는 목록으로 이동한다 */
function Kpi({ label, value, sub, to }: { label: string; value: string; sub: string; to: string }) {
  return (
    <Link to={to} className="card kpi kpi-link" aria-label={`${label} ${value} — 자세히 보기`}>
      <p className="kpi-label">
        {label}
        <span className="kpi-arrow" aria-hidden="true">
          →
        </span>
      </p>
      <p className="kpi-value">{value}</p>
      <p className="kpi-sub">{sub}</p>
    </Link>
  )
}

/** 03 통합 대시보드 */
export function DashboardPage() {
  const user = useOutletContext<User>()
  const dashboard = useDashboard()
  const [creating, setCreating] = useState(false)

  const head = (
    <div className="page-head">
      <div>
        <p className="page-eyebrow">나의 워크스페이스</p>
        <h1 className="page-title">안녕하세요, {displayName(user.name)}님</h1>
        <p className="page-desc">{todayLine()} 이번 주 업무를 확인하세요.</p>
      </div>
      <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
        새 프로젝트
      </button>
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
  const issuerReady = Boolean(user.issuer_name && user.bank_name && user.bank_account && user.issuer_contact)
  const hasProject = d.active_projects > 0 || d.projects.length > 0
  const showOnboarding = !issuerReady || !hasProject

  return (
    <>
      {head}
      {!user.job_type && (
        <section className="notice" aria-label="프리랜서 시작 안내" style={{ marginBottom: 20 }}>
          <p>프리랜서로 일을 받으려면 먼저 기본 직업군을 선택해 주세요.</p>
          <Link to="/settings#profile" className="link-strong">직업군 설정하기 →</Link>
        </section>
      )}
      {showOnboarding && (
        <section className="card" aria-label="시작 가이드" style={{ marginBottom: 20 }}>
          <div className="card-head">
            <h2 className="card-title">처음 시작하기</h2>
            <span className="muted small">필수 설정을 마치면 계약부터 청구까지 한 번에 이어져요</span>
          </div>
          <ul className="row-list">
            <li>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span>
                  <span className={issuerReady ? 'badge badge-green' : 'badge badge-amber'}>
                    {issuerReady ? '완료' : '1단계'}
                  </span>{' '}
                  <strong>발행자·입금 계좌 정보 등록</strong>
                  <span className="muted small"> · 인보이스 발행에 필요해요</span>
                </span>
                {!issuerReady && (
                  <Link to="/settings" className="link-strong small">
                    설정하러 가기 →
                  </Link>
                )}
              </div>
            </li>
            <li>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span>
                  <span className="badge badge-gray">2단계</span> <strong>계약서 PDF 올리기 (선택)</strong>
                  <span className="muted small"> · 금액·지급 조건을 자동 추출해요</span>
                </span>
                <Link to="/contracts" className="link-strong small">
                  계약서 올리기 →
                </Link>
              </div>
            </li>
            <li>
              <div className="row" style={{ justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
                <span>
                  <span className={hasProject ? 'badge badge-green' : 'badge badge-amber'}>
                    {hasProject ? '완료' : '3단계'}
                  </span>{' '}
                  <strong>첫 프로젝트 시작하기</strong>
                </span>
                {!hasProject && (
                  <button type="button" className="link-button small" onClick={() => setCreating(true)}>
                    새 프로젝트 만들기 →
                  </button>
                )}
              </div>
            </li>
          </ul>
        </section>
      )}

      <UnifiedActionCard todos={d.todos} />

      <div className="kpi-grid">
        <Kpi
          label="진행 중 프로젝트"
          value={`${d.active_projects}개`}
          sub={`이번 달 완료 작업 ${d.tasks_completed_this_month}개`}
          to="/projects?status=active"
        />
        <Kpi
          label="이번 주 마감 작업"
          value={`${d.tasks_due_this_week}개`}
          sub={d.nearest_due_date ? `가장 가까운 마감 ${formatMonthDay(d.nearest_due_date)}` : '예정된 마감이 없어요'}
          to={d.upcoming[0] ? `/projects/${d.upcoming[0].project_id}?tab=schedule` : '/projects?status=active'}
        />
        <Kpi
          label="이번 달 수입"
          value={formatWon(d.received_this_month)}
          sub={`입금일 기준 · 발행 청구액 ${formatWon(d.billed_this_month)}`}
          to="/settlement"
        />
        <Kpi
          label="미수액"
          value={formatWon(d.outstanding_total)}
          sub={`누적 입금액 ${formatWon(d.paid_total)}`}
          to="/invoices?group=outstanding"
        />
      </div>

      <div className="dashboard-calendar-layout">
        <section className="card" aria-labelledby="active-projects">
          <div className="card-head">
            <h2 id="active-projects" className="card-title">
              진행 중인 프로젝트
            </h2>
            <Link to="/projects" className="link-strong">
              전체 보기 →
            </Link>
          </div>
          {d.projects.length === 0 ? (
            <EmptyState title="진행 중인 프로젝트가 없어요.">
              <button type="button" className="btn btn-secondary" onClick={() => setCreating(true)}>
                새 프로젝트 만들기
              </button>
            </EmptyState>
          ) : (
            <ul className="row-list">
              {d.projects.map((p) => (
                <li key={p.id}>
                  <Link to={`/projects/${p.id}`} className="project-row">
                    <div className="project-row-head">
                      <div>
                        <strong>{p.name}</strong>
                        <span className="muted">
                          {p.client.name} · 계약 금액 {formatWon(p.contract_amount)}
                        </span>
                      </div>
                      {p.due_date && <span className="badge badge-gray">{formatMonthDay(p.due_date)} 마감</span>}
                    </div>
                    <div className="progress-row">
                      <ProgressBar value={p.progress_pct} label={`${p.name} 진행률`} />
                      <span className="muted">{p.progress_pct === null ? '산정 전' : `${p.progress_pct}%`}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="card" aria-labelledby="upcoming">
          <h2 id="upcoming" className="card-title">
            나만의 일정
          </h2>
          <PersonalCalendar today={d.today} />
          <div className="notice" style={{ marginTop: 16 }}>
            <p>
              {d.tasks_due_today > 0
                ? `별도로, 오늘 마감인 프로젝트 작업이 ${d.tasks_due_today}개 있어요.`
                : '오늘 마감인 프로젝트 작업은 없어요.'}
            </p>
          </div>
        </section>
      </div>

      <section className="card" aria-labelledby="billing" style={{ marginTop: 24 }}>
        <div className="card-head">
          <h2 id="billing" className="card-title">
            청구와 입금 현황
          </h2>
          <Link to="/invoices" className="link-strong">
            전체 보기 →
          </Link>
        </div>
        {d.invoices.length === 0 ? (
          <EmptyState title="미수금이 남은 인보이스가 없어요." />
        ) : (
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
        )}
      </section>

      {dialog}
    </>
  )
}
