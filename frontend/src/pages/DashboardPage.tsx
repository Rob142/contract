import { CollaborationInbox } from '../components/CollaborationInbox'
import { useState } from 'react'
import { Link, useOutletContext } from 'react-router'

import type { User } from '../api/auth'
import { useCS } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { useInvoices } from '../api/invoices'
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

function TodoCard({ todos }: { todos: Todo[] }) {
  return (
    <section className="card todo-card" aria-labelledby="todo-title">
      <div className="card-head">
        <h2 id="todo-title" className="card-title">
          지금 할 일
        </h2>
        {todos.length > 0 && <span className="muted small">{todos.length}건</span>}
      </div>
      {todos.length === 0 ? (
        <EmptyState title="밀린 일이 없어요.">
          <Link to="/contracts" className="btn btn-secondary">
            새 계약서 올리기
          </Link>
        </EmptyState>
      ) : (
        <ul className="row-list">
          {todos.map((t) => (
            <li key={`${t.kind}-${t.target_id}-${t.title}`}>
              <Link to={todoPath(t)} className="todo-row">
                <span className={TODO_BADGE[t.tone]}>{TODO_LABEL[t.tone]}</span>
                <div>
                  <strong>{t.title}</strong>
                  <span className="muted">
                    {t.detail}
                    {t.due_date && ` · ${formatShortDate(t.due_date)}`}
                  </span>
                </div>
                <span className="todo-arrow" aria-hidden="true">
                  →
                </span>
              </Link>
            </li>
          ))}
        </ul>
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

function ActionQueueCard() {
  const queue = useActionQueue()
  const items = queue.data ?? []
  if (queue.isPending || queue.error || items.length === 0) return null
  return (
    <section className="card de-queue-card" aria-label="오늘 내가 처리할 일">
      <div className="card-head">
        <h2 className="card-title">오늘 내가 처리할 일 (통합 큐)</h2>
        <span className="de-pill de-pill-ok">{items.length}건</span>
      </div>
      <ul className="row-list">
        {items.slice(0, 6).map((item) => (
          <li key={item.key}>
            <Link to={item.href} className="todo-row">
              <span className={item.is_overdue ? 'badge badge-red' : item.side === 'client' ? 'badge badge-info' : 'badge badge-green'}>
                {item.is_overdue ? '기한 경과' : item.side === 'client' ? '의뢰 공간' : '내 차례'}
              </span>
              <div>
                <strong>{item.title}</strong>
                <span className="muted">
                  {item.project_name} · {item.detail}
                </span>
              </div>
              <span className="todo-arrow" aria-hidden="true">→</span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}

function WorkflowOverview() {
  const inbox = useCS<{ project_id: string; kind: string; bucket: string; side: string; title: string }[]>('/inbox')
  const drafts = useInvoices('draft', '')
  const mine = (inbox.data ?? []).filter((item) => item.side === 'freelancer' && item.bucket === 'mine')
  const revisions = (inbox.data ?? []).filter((item) => item.side === 'freelancer' && item.kind === 'schedule' && item.title === '일정 변경안 확인')
  const invoiceDrafts = drafts.data?.items ?? []
  return (
    <section className="card" aria-label="업무 흐름 현황">
      <div className="card-head"><h2 className="card-title">업무 흐름 현황</h2><span className="muted small">숫자를 누르면 원본 기록으로 이동합니다.</span></div>
      {inbox.error && <LoadError error={inbox.error} onRetry={() => void inbox.refetch()} />}
      {drafts.error && <LoadError error={drafts.error} onRetry={() => void drafts.refetch()} />}
      <div className="kpi-grid">
        <Kpi label="내 차례 요청" value={inbox.isPending ? '…' : `${mine.length}건`} sub="검수·자료·일정·대화" to="/dashboard#workflow-inbox" />
        <Kpi label="고객 확인 중인 일정 변경안" value={inbox.isPending ? '…' : `${revisions.length}건`} sub="기존 확정 일정은 유지" to={revisions[0] ? `/projects/${revisions[0].project_id}?tab=schedule` : '/projects'} />
        <Kpi label="청구 초안" value={drafts.isPending ? '…' : `${invoiceDrafts.length}건`} sub="발행 전 금액·근거 확인" to="/invoices?group=draft" />
      </div>
    </section>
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

      <ActionQueueCard />
      <CollaborationInbox />
      <WorkflowOverview />
      <TodoCard todos={d.todos} />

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
