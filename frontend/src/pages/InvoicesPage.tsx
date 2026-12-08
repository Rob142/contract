import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import { Download, Plus, X } from 'lucide-react'

import { useActionQueue } from '../api/dealEngine'
import { fetchAllInvoices, useInvoicePages, type InvoiceGroup } from '../api/invoices'
import { messageOf } from '../api/messages'
import { useDashboard } from '../api/projects'
import { useEvidence, useMonthlyIncome, usePaymentSchedule } from '../api/sharing'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Card, CardHeader, CardTitle } from '@/components/ui/card'
import { CustomSelect } from '@/components/ui/custom-select'
import {
  CB_EXPO,
  CorbelBadgePill,
  CorbelKpiTile,
  CorbelMiniBars,
  CorbelSparkline,
  useDocumentTheme,
} from '@/components/ui/corbel-charts'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { invoiceActionItems, mergeUnifiedActions } from '../lib/actionSummary'
import { formatMonthDay, formatShortDate, formatWon, todayIso } from '../lib/format'
import { invoiceBadge } from '../lib/invoiceStatus'
import { showToast } from '../lib/toast'
import { cn } from '@/lib/utils'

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

function invoiceTone(cls: string): 'good' | 'warn' | 'danger' | 'neutral' {
  if (cls.includes('red')) return 'danger'
  if (cls.includes('amber')) return 'warn'
  if (cls.includes('green') || cls.includes('teal')) return 'good'
  return 'neutral'
}

/** 우측 4열: 최근 6개월 수입 Corbel 빗금 막대 차트 */
function MiniMonthlyIncomeCard() {
  const income = useMonthlyIncome({ months: 6 })
  const months = income.data?.months ?? []
  const max = Math.max(...months.map((m) => Number(m.received)), 1)

  return (
    <Card aria-labelledby="mini-income-title">
      <CardHeader>
        <div>
          <CardTitle id="mini-income-title">최근 6개월 수입</CardTitle>
          {income.data && (
            <span className="mt-0.5 block text-xs text-[var(--cb-faint)]">
              합계 <strong className="mono-num text-[var(--cb-text)]">{formatWon(income.data.received_total)}</strong>
            </span>
          )}
        </div>
        <Link
          to="/settlement"
          className="text-xs font-semibold text-[var(--cb-text)] underline decoration-[var(--cb-line-2)] underline-offset-4 hover:decoration-current"
        >
          정산 상세
        </Link>
      </CardHeader>

      {income.isPending ? (
        <Loading />
      ) : income.isError ? (
        <p className="text-xs text-[var(--cb-faint)]">월별 수입 정보를 불러오지 못했어요.</p>
      ) : (
        <div
          className="grid h-[142px] items-end gap-2.5 pt-2"
          style={{ gridTemplateColumns: `repeat(${Math.max(months.length, 1)}, minmax(0, 1fr))` }}
          role="img"
          aria-label="최근 6개월 월별 수입 추이"
        >
          {months.map((m, idx) => {
            const amount = Number(m.received)
            const heightPct = amount > 0 ? Math.max(12, Math.round((amount / max) * 100)) : 5
            const shortMonth = `${Number(m.month.slice(5))}월`
            const isLatest = idx === months.length - 1 && amount > 0
            return (
              <div
                key={m.month}
                className="flex h-full flex-col items-center gap-1.5"
                title={`${m.month} · 입금 ${formatWon(m.received)}`}
              >
                <div className="relative flex w-full max-w-[26px] flex-1 items-end overflow-hidden rounded-full bg-[var(--cb-well)]">
                  <motion.span
                    className={cn(
                      'w-full rounded-full',
                      isLatest ? 'bg-[var(--cb-pill)]' : 'cb-hatch border border-[var(--cb-line)]',
                    )}
                    initial={{ height: 0 }}
                    animate={{ height: `${heightPct}%` }}
                    transition={{ duration: 0.45, ease: CB_EXPO }}
                  />
                </div>
                <span className={cn('text-[11px]', isLatest ? 'font-semibold text-[var(--cb-text)]' : 'text-[var(--cb-faint)]')}>
                  {shortMonth}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Card>
  )
}

/** 우측 4열: 지급 예정일 & 증빙 자료 요약 */
function BillingCompanionCard() {
  const schedule = usePaymentSchedule()
  const evidence = useEvidence({})
  const upcomingPayments = (schedule.data ?? []).slice(0, 3)
  const evidenceList = (evidence.data ?? []).slice(0, 3)

  return (
    <Card aria-labelledby="billing-companion-title" className="grid gap-4">
      <CardHeader className="mb-0">
        <CardTitle id="billing-companion-title">지급 예정 · 정산 증빙</CardTitle>
        <Link
          to="/settlement"
          className="text-xs font-semibold text-[var(--cb-text)] underline decoration-[var(--cb-line-2)] underline-offset-4 hover:decoration-current"
        >
          서류·정산 보기
        </Link>
      </CardHeader>

      <div className="grid gap-2">
        <div className="text-[11.5px] font-semibold text-[var(--cb-faint)]">계약 대금 지급 예정</div>
        {upcomingPayments.length === 0 ? (
          <p className="text-xs text-[var(--cb-faint)]">예정된 계약 대금 일정이 없어요.</p>
        ) : (
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {upcomingPayments.map((item) => (
              <li key={item.project_id}>
                <Link
                  to={`/projects/${item.project_id}`}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--cb-well)] px-3 py-2 text-xs no-underline transition-colors hover:bg-[var(--cb-glass-3)]"
                >
                  <span className="truncate font-semibold text-[var(--cb-text)]">{item.name}</span>
                  <span className="mono-num flex-none text-[var(--cb-muted)]">
                    {formatMonthDay(item.payment_expected_date)}
                    {item.contract_amount !== '0' ? ` · ${formatWon(item.contract_amount)}` : ''}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="grid gap-2 border-t border-[var(--cb-line)] pt-3.5">
        <div className="text-[11.5px] font-semibold text-[var(--cb-faint)]">
          최근 증빙 자료 ({evidence.data?.length ?? 0}건)
        </div>
        {evidenceList.length === 0 ? (
          <p className="text-xs text-[var(--cb-faint)]">
            프로젝트의 납품·검수 탭에서 세금계산서·영수증을 올려 모아둘 수 있어요.
          </p>
        ) : (
          <ul className="m-0 grid list-none gap-1.5 p-0">
            {evidenceList.map((e) => (
              <li key={e.id}>
                <Link
                  to={`/projects/${e.project_id}`}
                  className="flex items-center justify-between gap-2 rounded-xl bg-[var(--cb-well)] px-3 py-2 text-xs no-underline transition-colors hover:bg-[var(--cb-glass-3)]"
                >
                  <span className="truncate font-semibold text-[var(--cb-text)]">{e.title}</span>
                  <span className="mono-num flex-none text-[var(--cb-muted)]">
                    {e.amount ? formatWon(e.amount) : e.project_name}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </Card>
  )
}

function InvoiceActionCard() {
  const queue = useActionQueue()
  const dashboard = useDashboard()
  const { mine } = mergeUnifiedActions(queue.data ?? [], [], dashboard.data?.todos ?? [])
  const items = invoiceActionItems(mine)
  if (items.length === 0) return null

  const allNew = items.every(({ href }) => href.split('?')[0] === '/invoices/new')
  const title = allNew ? '작성할 인보이스' : '청구·정산 할 일'

  return (
    <Card aria-labelledby="invoice-actions-title">
      <CardTitle id="invoice-actions-title">{title} {items.length}건</CardTitle>
      <ul className="mt-2 divide-y divide-[var(--cb-line)]">
        {items.map((item) => (
          <li key={item.key} className="flex flex-wrap items-center justify-between gap-2.5 py-3 last:pb-0">
            <div className="min-w-0 flex-1 basis-48">
              <p className="break-words text-sm font-semibold text-[var(--cb-text)]">{item.title}</p>
              <p className="mt-1 break-words text-xs text-[var(--cb-muted)]">{item.meta}</p>
            </div>
            <Link to={item.href} className={buttonVariants({ variant: 'secondary', size: 'sm' })}>
              {item.actionLabel ?? '인보이스 보기'}
            </Link>
          </li>
        ))}
      </ul>
    </Card>
  )
}

/** 10 인보이스 목록 — Tailwind + shadcn + Corbel Mono */
export function InvoicesPage() {
  const theme = useDocumentTheme()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = (FILTERS.find((f) => f === searchParams.get('group')) ?? 'all') as Filter
  const month = searchParams.get('month') ?? ''
  const projectId = searchParams.get('project') ?? ''
  const invoices = useInvoicePages(filter, month, projectId)
  const firstPage = invoices.data?.pages[0]
  const invoiceRows = invoices.data?.pages.flatMap((page) => page.items) ?? []
  const [exporting, setExporting] = useState(false)
  const income6 = useMonthlyIncome({ months: 6 })
  const projectName = projectId ? firstPage?.items[0]?.project_name : undefined

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams)
    if (value) next.set(key, value)
    else next.delete(key)
    setSearchParams(next, { replace: true })
  }

  const exportInvoicesCsv = async () => {
    if (exporting) return
    setExporting(true)
    try {
      const rows = await fetchAllInvoices(filter, month, projectId)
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
    } catch (error) {
      showToast(messageOf(error), { tone: 'warning' })
    } finally {
      setExporting(false)
    }
  }

  const counts = firstPage?.counts
  const k = firstPage?.kpis
  const monthlyVals = (income6.data?.months ?? []).map((m) => Number(m.received) || 0)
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
    <div className="cb cb-embedded flex flex-col gap-5" data-palette="mono" data-theme={theme} data-shadcn="">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-[var(--cb-text)]">
            인보이스
          </h1>
          <p className="mt-1 text-[13px] text-[var(--cb-muted)]">
            청구서 발행, 입금 확인, 미수금 관리를 한 곳에서 처리하세요.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button variant="secondary" onClick={() => void exportInvoicesCsv()} disabled={exporting}>
            <Download size={14} strokeWidth={2} aria-hidden="true" />
            <span>CSV 내보내기</span>
          </Button>
          <Link
            to={projectId ? `/invoices/new?project=${projectId}` : '/invoices/new'}
            className={buttonVariants({ variant: 'primary' })}
          >
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>인보이스 작성</span>
          </Link>
        </div>
      </div>

      {/* Corbel Sub-Navigation */}
      <nav
        className="inline-flex w-fit gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
        aria-label="청구·정산 메뉴"
      >
        <Link
          to="/invoices"
          aria-current="page"
          className="inline-flex h-8 items-center rounded-full bg-[var(--cb-glass-3)] px-4 text-[12.5px] font-semibold text-[var(--cb-text)] no-underline shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
        >
          인보이스
        </Link>
        <Link
          to="/settlement"
          className="inline-flex h-8 items-center rounded-full px-4 text-[12.5px] font-semibold text-[var(--cb-muted)] no-underline transition-colors"
        >
          서류·정산
        </Link>
      </nav>

      <InvoiceActionCard />

      {/* Corbel Mono 4 KPI Bento */}
      <div className="@container">
        <section aria-label="청구 요약" className="grid grid-cols-2 gap-4 max-sm:gap-2.5 @[760px]:grid-cols-4">
          <CorbelKpiTile
            index={0}
            tone="sky"
            label="이번 달 청구액"
            valueText={k ? formatWon(k.billed_this_month) : '—'}
            numericValue={k ? Number(k.billed_this_month) : undefined}
            formatValue={(n) => formatWon(Math.round(n))}
            active={filter === 'all'}
            onClick={() => setParam('group', '')}
            visual={<CorbelMiniBars values={monthlyVals.slice(-3)} />}
          />
          <CorbelKpiTile
            index={1}
            tone="mint"
            label="누적 입금액"
            valueText={k ? formatWon(k.paid_total) : '—'}
            numericValue={k ? Number(k.paid_total) : undefined}
            formatValue={(n) => formatWon(Math.round(n))}
            linkLabel="정산 상세 보기"
            to="/settlement"
            visual={<CorbelSparkline values={monthlyVals} />}
          />
          <CorbelKpiTile
            index={2}
            tone="lemon"
            label="미수액"
            valueText={k ? formatWon(k.outstanding_total) : '—'}
            numericValue={k ? Number(k.outstanding_total) : undefined}
            formatValue={(n) => formatWon(Math.round(n))}
            badge={
              k && Number(k.outstanding_total) > 0 ? (
                <CorbelBadgePill text="수금 대기" tone="warn" />
              ) : k && Number(k.outstanding_total) === 0 && counts && counts.paid > 0 ? (
                <CorbelBadgePill text="완납" tone="up" />
              ) : undefined
            }
            active={filter === 'outstanding'}
            onClick={() => setParam('group', 'outstanding')}
          />
          <CorbelKpiTile
            index={3}
            tone="coral"
            label="지급 기한 경과"
            valueText={k ? `${k.overdue_count}건` : '—'}
            numericValue={k?.overdue_count}
            formatValue={(n) => `${Math.round(n)}건`}
            badge={
              k && k.overdue_count > 0 ? <CorbelBadgePill text="연체" tone="down" /> : undefined
            }
            subText={k && k.overdue_count > 0 ? `잔액 ${formatWon(k.overdue_balance)}` : '기한이 지난 청구가 없어요'}
            active={filter === 'overdue'}
            onClick={k && k.overdue_count > 0 ? () => setParam('group', 'overdue') : undefined}
          />
        </section>
      </div>

      {/* 12-Col Corbel Bento Content */}
      <div className="@container">
        <div className="grid grid-cols-12 items-start gap-4">
          <Card
            className="col-span-12 @[1020px]:col-span-8 @[1020px]:flex @[1020px]:flex-col @[1020px]:self-stretch"
            aria-labelledby="invoice-list-title"
          >
            <CardHeader>
              <CardTitle id="invoice-list-title">청구 내역</CardTitle>
              <div className="flex flex-wrap items-center gap-2">
                {projectId && (
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--cb-well)] px-3 py-1 text-xs font-semibold text-[var(--cb-text)]">
                    프로젝트: {projectName ?? '선택됨'}
                    <button
                      type="button"
                      className="fh-btn-motion grid h-4 w-4 place-items-center rounded-full"
                      aria-label="프로젝트 필터 해제"
                      onClick={() => setParam('project', '')}
                    >
                      <X size={12} strokeWidth={2} aria-hidden="true" />
                    </button>
                  </span>
                )}
                <CustomSelect
                  size="pill"
                  aria-label="기간"
                  value={month}
                  onChange={(e) => setParam('month', e.target.value)}
                >
                  {monthOptions().map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </CustomSelect>
              </div>
            </CardHeader>

            <div
              className="mb-4 inline-flex w-fit max-w-full flex-wrap gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
              role="tablist"
              aria-label="입금 상태"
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
                      'fh-btn-motion relative inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-semibold',
                      active ? 'text-[var(--cb-text)]' : 'text-[var(--cb-muted)]',
                    )}
                    onClick={() => setParam('group', tab.value === 'all' ? '' : tab.value)}
                  >
                    {active && (
                      <motion.span
                        layoutId="invoice-filter-bg"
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

            {invoices.isPending ? (
              <Loading />
            ) : invoices.isError && !invoices.data ? (
              <LoadError error={invoices.error} onRetry={() => void invoices.refetch()} />
            ) : invoiceRows.length === 0 ? (
              <div className="@[1020px]:grid @[1020px]:flex-1 @[1020px]:place-content-center">
                <EmptyState
                  title={filter === 'all' && !month ? '아직 작성한 인보이스가 없어요.' : '해당하는 인보이스가 없어요.'}
                >
                  {filter === 'all' && !month && (
                    <Link to="/invoices/new" className={buttonVariants({ variant: 'secondary' })}>
                      인보이스 작성하기
                    </Link>
                  )}
                </EmptyState>
              </div>
            ) : (
              <AnimatePresence mode="wait" initial={false}>
                <motion.ul
                  key={`${filter}:${month}:${projectId}`}
                  className="m-0 grid list-none gap-2 p-0"
                  initial={{ opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -4 }}
                  transition={{ duration: 0.15 }}
                >
                  {invoiceRows.map((inv) => {
                    const badge = invoiceBadge(inv)
                    const totalNum = Number(inv.total) || 0
                    const paidNum = inv.status === 'draft' ? 0 : Number(inv.paid_amount) || 0
                    const paidPct = totalNum > 0 ? Math.min(100, Math.round((paidNum / totalNum) * 100)) : 0
                    return (
                      <li key={inv.id}>
                        <Link
                          to={`/invoices/${inv.id}`}
                          className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-glass-2)] px-4 py-3.5 no-underline transition-colors hover:bg-[var(--cb-glass-3)]"
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="mono-num rounded-full bg-[var(--cb-well)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--cb-muted)]">
                                {inv.invoice_no ?? '초안'}
                              </span>
                              <strong className="truncate text-[14px] font-semibold text-[var(--cb-text)]">
                                {inv.title}
                              </strong>
                            </div>
                            <p className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-[var(--cb-faint)]">
                              <span>{inv.project_name}</span>
                              <span aria-hidden="true">·</span>
                              <span className={cn('mono-num', inv.is_overdue && 'font-semibold text-[var(--cb-down)]')}>
                                기한 {inv.due_date ? formatShortDate(inv.due_date) : '미정'}
                              </span>
                            </p>
                            {inv.payment_status === 'partial' && totalNum > 0 && (
                              <div
                                className="mt-2 h-1.5 w-full max-w-[200px] overflow-hidden rounded-full bg-[var(--cb-well)]"
                                aria-label={`입금률 ${paidPct}%`}
                              >
                                <span
                                  className="block h-full rounded-full bg-[var(--cb-pill)]"
                                  style={{ width: `${paidPct}%` }}
                                />
                              </div>
                            )}
                          </div>

                          <div className="flex items-center gap-3">
                            <div className="text-right">
                              <strong className="mono-num block text-[14.5px] font-semibold text-[var(--cb-text)]">
                                {formatWon(inv.total)}
                              </strong>
                              {inv.status !== 'draft' && paidNum > 0 && paidNum < totalNum && (
                                <span className="mono-num block text-[11.5px] text-[var(--cb-faint)]">
                                  입금 {formatWon(inv.paid_amount)}
                                </span>
                              )}
                            </div>
                            <Badge tone={invoiceTone(badge.className)}>{badge.label}</Badge>
                          </div>
                        </Link>
                      </li>
                    )
                  })}
                </motion.ul>
              </AnimatePresence>
            )}
            {invoices.isFetchNextPageError && <p className="field-error" role="alert">{messageOf(invoices.error)}</p>}
            {invoices.hasNextPage && (
              <Button variant="secondary" disabled={invoices.isFetching} onClick={() => void invoices.fetchNextPage()}>
                {invoices.isFetchingNextPage ? '불러오는 중…' : '더 보기'}
              </Button>
            )}

            <p className="mt-4 text-xs text-[var(--cb-faint)]">초안은 청구·미수 합계에 포함되지 않아요.</p>
          </Card>

          <aside className="col-span-12 grid gap-4 @[1020px]:col-span-4">
            <MiniMonthlyIncomeCard />
            <BillingCompanionCard />
          </aside>
        </div>
      </div>
    </div>
  )
}
