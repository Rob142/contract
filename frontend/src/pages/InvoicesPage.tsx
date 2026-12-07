import { Link, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  ChevronRight,
  Clock,
  Download,
  FileCheck2,
  FileText,
  Plus,
  ReceiptText,
  Wallet,
  X,
} from 'lucide-react'

import { useInvoices, type InvoiceGroup } from '../api/invoices'
import { useEvidence, useMonthlyIncome, usePaymentSchedule } from '../api/sharing'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatMonthDay, formatShortDate, formatWon, todayIso } from '../lib/format'
import { invoiceBadge } from '../lib/invoiceStatus'
import { showToast } from '../lib/toast'

type Filter = InvoiceGroup | 'all'
const FILTERS: Filter[] = ['all', 'outstanding', 'draft', 'unpaid', 'partial', 'paid', 'overdue', 'cancelled']
const FILTER_LABELS: Record<Filter, string> = {
  all: '전체',
  draft: '초안',
  unpaid: '미입금',
  partial: '일부 입금',
  paid: '완납',
  overdue: '연체',
  outstanding: '미수',
  cancelled: '취소',
}

function monthOptions(): { value: string; label: string }[] {
  const [y = 0, m = 1] = todayIso().split('-').map(Number)
  const prev = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`
  return [
    { value: '', label: '전체 기간' },
    { value: `${y}-${String(m).padStart(2, '0')}`, label: '이번 달' },
    { value: prev, label: '지난 달' },
  ]
}

function BillingKpi({
  label,
  value,
  sub,
  icon,
  tone = 'default',
  active = false,
  to,
  onClick,
}: {
  label: string
  value: string
  sub: string
  icon: React.ReactNode
  tone?: 'default' | 'teal' | 'warn' | 'danger'
  active?: boolean
  to?: string
  onClick?: () => void
}) {
  const cls = `card kpi kpi-link${tone !== 'default' ? ` kpi-tone-${tone}` : ''}${active ? ' is-kpi-active' : ''}`
  const body = (
    <>
      <p className="kpi-label">
        <span>{label}</span>
        <span className="kpi-icon" aria-hidden="true">
          {icon}
        </span>
      </p>
      <p className="kpi-value">{value}</p>
      <p className="kpi-sub">{sub}</p>
    </>
  )
  if (to) {
    return (
      <Link to={to} className={cls}>
        {body}
      </Link>
    )
  }
  if (onClick) {
    return (
      <button type="button" className={`${cls} kpi-button`} onClick={onClick}>
        {body}
      </button>
    )
  }
  return <div className={cls}>{body}</div>
}

/** 우측 5열: 최근 6개월 수입 미니 막대 차트 (Stitch _3) */
function MiniMonthlyIncomeCard() {
  const income = useMonthlyIncome({ months: 6 })
  const months = income.data?.months ?? []
  const max = Math.max(...months.map((m) => Number(m.received)), 1)

  return (
    <section className="card billing-side-card" aria-labelledby="mini-income-title">
      <div className="card-head">
        <div>
          <h2 id="mini-income-title" className="card-title settlement-card-title">
            <BarChart3 size={16} strokeWidth={1.8} aria-hidden="true" />
            <span>최근 6개월 수입</span>
          </h2>
          {income.data && (
            <span className="muted small">
              합계 <strong className="mono-num">{formatWon(income.data.received_total)}</strong>
            </span>
          )}
        </div>
        <Link to="/settlement" className="link-strong small settlement-head-link">
          <span>정산 상세</span>
          <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>

      {income.isPending ? (
        <Loading />
      ) : income.isError ? (
        <p className="muted small" style={{ margin: 0 }}>
          월별 수입 정보를 불러오지 못했어요.
        </p>
      ) : (
        <div className="billing-mini-chart" role="img" aria-label="최근 6개월 월별 수입 추이">
          {months.map((m) => {
            const amount = Number(m.received)
            const heightPct = amount > 0 ? Math.max(10, Math.round((amount / max) * 100)) : 4
            const shortMonth = `${Number(m.month.slice(5))}월`
            return (
              <div
                key={m.month}
                className={`billing-mini-col${amount === 0 ? ' is-zero' : ''}`}
                title={`${m.month} · 입금 ${formatWon(m.received)}`}
              >
                <div className="billing-mini-track">
                  <motion.span
                    className="billing-mini-bar"
                    initial={{ height: 0 }}
                    animate={{ height: `${heightPct}%` }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                  />
                </div>
                <span className="billing-mini-label">{shortMonth}</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}

/** 우측 5열: 지급 예정일 & 증빙 자료 요약 (Stitch _3) */
function BillingCompanionCard() {
  const schedule = usePaymentSchedule()
  const evidence = useEvidence({})
  const upcomingPayments = (schedule.data ?? []).slice(0, 3)
  const evidenceList = (evidence.data ?? []).slice(0, 3)

  return (
    <section className="card billing-side-card" aria-labelledby="billing-companion-title">
      <div className="card-head">
        <h2 id="billing-companion-title" className="card-title settlement-card-title">
          <FileCheck2 size={16} strokeWidth={1.8} aria-hidden="true" />
          <span>지급 예정 · 정산 증빙</span>
        </h2>
        <Link to="/settlement" className="link-strong small">
          전체 보기
        </Link>
      </div>

      <div className="billing-companion-block">
        <div className="billing-companion-label">
          <CalendarClock size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>계약 대금 지급 예정</span>
        </div>
        {upcomingPayments.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            예정된 계약 대금 일정이 없어요.
          </p>
        ) : (
          <ul className="billing-mini-list">
            {upcomingPayments.map((item) => (
              <li key={item.project_id}>
                <Link to={`/projects/${item.project_id}`} className="billing-mini-row">
                  <span className="billing-mini-title">{item.name}</span>
                  <span className="billing-mini-meta mono-num">
                    {formatMonthDay(item.payment_expected_date)}
                    {item.contract_amount !== '0' ? ` · ${formatWon(item.contract_amount)}` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="billing-companion-block">
        <div className="billing-companion-label">
          <FileText size={13} strokeWidth={1.8} aria-hidden="true" />
          <span>최근 증빙 자료 ({evidence.data?.length ?? 0}건)</span>
        </div>
        {evidenceList.length === 0 ? (
          <p className="muted small" style={{ margin: 0 }}>
            프로젝트의 납품·검수 탭에서 세금계산서·영수증을 올려 모아둘 수 있어요.
          </p>
        ) : (
          <ul className="billing-mini-list">
            {evidenceList.map((e) => (
              <li key={e.id}>
                <Link to={`/projects/${e.project_id}`} className="billing-mini-row">
                  <span className="billing-mini-title">{e.title}</span>
                  <span className="billing-mini-meta mono-num">
                    {e.amount ? formatWon(e.amount) : e.project_name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  )
}

/** 10 인보이스 목록 (Stitch _3 12열 재무 대시보드 톤) */
export function InvoicesPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = (FILTERS.find((f) => f === searchParams.get('group')) ?? 'all') as Filter
  const month = searchParams.get('month') ?? ''
  const projectId = searchParams.get('project') ?? ''
  const invoices = useInvoices(filter, month, projectId)
  const projectName = projectId ? invoices.data?.items[0]?.project_name : undefined

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  const exportInvoicesCsv = () => {
    const rows = invoices.data?.items ?? []
    if (rows.length === 0) {
      showToast('내보낼 인보이스가 없어요.', { tone: 'info' })
      return
    }
    const header = '번호,제목,프로젝트,청구액(원),입금액(원),지급기한,상태'
    const lines = rows.map((inv) =>
      [
        inv.invoice_no ?? '초안',
        `"${inv.title.replace(/"/g, '""')}"`,
        `"${inv.project_name.replace(/"/g, '""')}"`,
        inv.total,
        inv.status === 'draft' ? '0' : inv.paid_amount,
        inv.due_date ?? '',
        invoiceBadge(inv).label,
      ].join(','),
    )
    const csv = '\uFEFF' + [header, ...lines].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `freelance-hub-invoices-${todayIso()}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    showToast(`인보이스 ${rows.length}건을 CSV로 내려받았어요.`, { tone: 'info' })
  }

  const counts = invoices.data?.counts
  const k = invoices.data?.kpis
  const tabs = FILTERS.filter((f) =>
    f === 'outstanding'
      ? filter === 'outstanding'
      : !['overdue', 'cancelled'].includes(f) || (counts?.[f] ?? 0) > 0,
  ).map((f) => ({
    value: f,
    label: FILTER_LABELS[f],
    count: counts?.[f],
  }))

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">청구 · 정산</p>
          <h1 className="page-title">인보이스</h1>
          <p className="page-desc">발행한 청구와 입금 기록, 최근 수입 흐름을 한 화면에서 관리하세요.</p>
        </div>
        <div className="head-actions">
          <button type="button" className="btn btn-secondary" onClick={exportInvoicesCsv}>
            <Download size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>CSV 내보내기</span>
          </button>
          <Link to={projectId ? `/invoices/new?project=${projectId}` : '/invoices/new'} className="btn btn-primary">
            <Plus size={16} strokeWidth={2} aria-hidden="true" />
            <span>인보이스 작성</span>
          </Link>
        </div>
      </div>

      <nav className="period-segmented section-subnav billing-subnav" aria-label="청구·정산 메뉴">
        <Link to="/invoices" className="period-tab is-active" aria-current="page">
          <ReceiptText size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>인보이스</span>
        </Link>
        <Link to="/settlement" className="period-tab">
          <BarChart3 size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>서류·정산</span>
        </Link>
      </nav>

      <div className="kpi-grid">
        <BillingKpi
          label="이번 달 청구액"
          value={k ? formatWon(k.billed_this_month) : '—'}
          sub="발행된 인보이스 기준"
          icon={<FileText size={17} strokeWidth={1.75} />}
          active={filter === 'all'}
          onClick={() => setParam('group', '')}
        />
        <BillingKpi
          label="누적 입금액"
          value={k ? formatWon(k.paid_total) : '—'}
          sub="직접 확인한 입금 기록"
          icon={<Wallet size={17} strokeWidth={1.75} />}
          tone="teal"
          to="/settlement"
        />
        <BillingKpi
          label="미수액"
          value={k ? formatWon(k.outstanding_total) : '—'}
          sub="청구액 − 유효 입금액"
          icon={<Clock size={17} strokeWidth={1.75} />}
          tone={k && Number(k.outstanding_total) > 0 ? 'warn' : 'default'}
          active={filter === 'outstanding'}
          onClick={() => setParam('group', 'outstanding')}
        />
        <BillingKpi
          label="지급 기한 경과"
          value={k ? `${k.overdue_count}건` : '—'}
          sub={k && k.overdue_count > 0 ? `잔액 ${formatWon(k.overdue_balance)}` : '기한이 지난 청구가 없어요'}
          icon={<AlertTriangle size={17} strokeWidth={1.75} />}
          tone={k && k.overdue_count > 0 ? 'danger' : 'default'}
          active={filter === 'overdue'}
          onClick={k && k.overdue_count > 0 ? () => setParam('group', 'overdue') : undefined}
        />
      </div>

      <div className="billing-stitch-grid">
        <section className="card billing-main-card" aria-labelledby="invoice-list-title">
          <div className="card-head">
            <h2 id="invoice-list-title" className="card-title">
              청구 내역
            </h2>
            <div className="billing-filter-right">
              {projectId && (
                <span className="filter-chip">
                  프로젝트: {projectName ?? '선택됨'}
                  <button type="button" aria-label="프로젝트 필터 해제" onClick={() => setParam('project', '')}>
                    <X size={13} strokeWidth={2} aria-hidden="true" />
                  </button>
                </span>
              )}
              <select
                className="input month-select"
                aria-label="기간"
                value={month}
                onChange={(e) => setParam('month', e.target.value)}
              >
                {monthOptions().map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="focus-segmented billing-status-tabs" role="tablist" aria-label="입금 상태">
            {tabs.map((tab) => {
              const active = filter === tab.value
              return (
                <button
                  key={tab.value}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`focus-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => setParam('group', tab.value === 'all' ? '' : tab.value)}
                >
                  {active && (
                    <motion.span
                      layoutId="invoice-filter-bg"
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

          {invoices.isPending ? (
            <Loading />
          ) : invoices.isError ? (
            <LoadError error={invoices.error} onRetry={() => void invoices.refetch()} />
          ) : invoices.data.items.length === 0 ? (
            <EmptyState
              title={filter === 'all' && !month ? '아직 작성한 인보이스가 없어요.' : '해당하는 인보이스가 없어요.'}
            >
              {filter === 'all' && !month && (
                <Link to="/invoices/new" className="btn btn-secondary">
                  인보이스 작성하기
                </Link>
              )}
            </EmptyState>
          ) : (
            <AnimatePresence mode="wait" initial={false}>
              <motion.ul
                key={`${filter}:${month}:${projectId}`}
                className="billing-card-list"
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.15 }}
              >
                {invoices.data.items.map((inv) => {
                  const badge = invoiceBadge(inv)
                  const totalNum = Number(inv.total) || 0
                  const paidNum = inv.status === 'draft' ? 0 : Number(inv.paid_amount) || 0
                  const paidPct = totalNum > 0 ? Math.min(100, Math.round((paidNum / totalNum) * 100)) : 0
                  return (
                    <li key={inv.id} className="billing-card-row">
                      <Link to={`/invoices/${inv.id}`} className="billing-card-row-link">
                        <div className="billing-card-row-left">
                          <div className="billing-row-primary">
                            <span className="billing-inv-no">{inv.invoice_no ?? '초안'}</span>
                            <strong className="billing-card-title">{inv.title}</strong>
                          </div>
                          <p className="billing-card-meta">
                            <span>{inv.project_name}</span>
                            <span aria-hidden="true">·</span>
                            <span className={`mono-num${inv.is_overdue ? ' is-overdue-text' : ''}`}>
                              기한 {inv.due_date ? formatShortDate(inv.due_date) : '미정'}
                            </span>
                          </p>
                          {inv.payment_status === 'partial' && totalNum > 0 && (
                            <div className="billing-partial-bar" aria-label={`입금률 ${paidPct}%`}>
                              <span style={{ width: `${paidPct}%` }} />
                            </div>
                          )}
                        </div>

                        <div className="billing-card-row-right">
                          <div className="billing-card-amounts">
                            <strong className="mono-num billing-card-total">{formatWon(inv.total)}</strong>
                            {inv.status !== 'draft' && paidNum > 0 && paidNum < totalNum && (
                              <span className="muted small mono-num">입금 {formatWon(inv.paid_amount)}</span>
                            )}
                          </div>
                          <span className={badge.className}>{badge.label}</span>
                          <ChevronRight size={15} strokeWidth={1.8} className="billing-chevron-icon" aria-hidden="true" />
                        </div>
                      </Link>
                    </li>
                  )
                })}
              </motion.ul>
            </AnimatePresence>
          )}

          <p className="billing-footnote">
            초안 금액은 청구·미수 합계에 포함되지 않습니다. 발행 인보이스와 입금확인서는 상세 화면에서 PDF로 내려받을 수 있어요.
          </p>
        </section>

        <aside className="billing-side-col">
          <MiniMonthlyIncomeCard />
          <BillingCompanionCard />
        </aside>
      </div>
    </>
  )
}
