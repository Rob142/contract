import { CustomSelect } from '@/components/ui/custom-select'
import { useState } from 'react'
import { useQueries } from '@tanstack/react-query'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import {
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
} from 'lucide-react'

import { api } from '../api/client'
import { sharingKeys, useMonthDetail, useMonthlyIncome, useEvidence, usePaymentSchedule, type Attachment, type IncomeFilter } from '../api/sharing'
import { AttachmentPhotoLink, isImagePath } from '../components/ImageLightbox'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  CB_EXPO,
  CorbelKpiTile,
  CorbelMiniBars,
  useDocumentTheme,
} from '@/components/ui/corbel-charts'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatFullDate, formatWon, JOB_TYPE_LABELS } from '../lib/format'
import { addMonthsYm, currentKstYearMonth, monthLastDay, validateCustomMonthRange } from '../lib/settlementPeriod'
import { showToast } from '../lib/toast'
import { cn } from '@/lib/utils'

type PeriodPreset = '3m' | '6m' | '12m' | 'year' | 'custom'

function PaymentScheduleCard() {
  const [jobFilter, setJobFilter] = useState<string>('all')
  const schedule = usePaymentSchedule()
  const items = schedule.data ?? []
  if (schedule.isPending || schedule.isError || items.length === 0) return null

  const jobTypes = Array.from(new Set(items.map((item) => item.job_type)))
  const visible = jobFilter === 'all' ? items : items.filter((item) => item.job_type === jobFilter)

  return (
    <Card aria-labelledby="payment-schedule-title">
      <CardHeader>
        <div>
          <CardTitle id="payment-schedule-title">계약 대금 지급 예정일</CardTitle>
          <CardDescription>
            프로젝트에 기록한 지급 예정일이며 실제 입금 내역과는 별도예요.
          </CardDescription>
        </div>
        {jobTypes.length > 1 && (
          <div
            className="inline-flex flex-wrap gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
            role="group"
            aria-label="직군별 지급 예정일 필터"
          >
            <button
              type="button"
              className={cn(
                'fh-btn-motion h-7 rounded-full px-3 text-xs font-semibold',
                jobFilter === 'all'
                  ? 'bg-[var(--cb-glass-3)] text-[var(--cb-text)] shadow-[0_2px_6px_rgba(0,0,0,0.08)]'
                  : 'text-[var(--cb-muted)]',
              )}
              onClick={() => setJobFilter('all')}
            >
              전체 {items.length}
            </button>
            {jobTypes.map((jt) => (
              <button
                key={jt}
                type="button"
                className={cn(
                  'fh-btn-motion h-7 rounded-full px-3 text-xs font-semibold',
                  jobFilter === jt
                    ? 'bg-[var(--cb-glass-3)] text-[var(--cb-text)] shadow-[0_2px_6px_rgba(0,0,0,0.08)]'
                    : 'text-[var(--cb-muted)]',
                )}
                onClick={() => setJobFilter(jt)}
              >
                {JOB_TYPE_LABELS[jt] ?? jt}
              </button>
            ))}
          </div>
        )}
      </CardHeader>
      <ul className="m-0 grid list-none gap-2 p-0">
        {visible.map((item) => (
          <li
            key={item.project_id}
            className="flex flex-wrap items-center justify-between gap-2.5 rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-glass-2)] px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="neutral">{JOB_TYPE_LABELS[item.job_type] ?? item.job_type}</Badge>
              <Link
                to={`/projects/${item.project_id}`}
                className="text-[13.5px] font-semibold text-[var(--cb-text)] no-underline hover:underline"
              >
                {item.name}
              </Link>
              {item.has_payment_terms && (
                <span className="text-xs text-[var(--cb-faint)]">· 지급 단계 있음</span>
              )}
            </div>
            <div className="flex items-center gap-1.5 text-[13px]">
              <strong className="mono-num text-[var(--cb-text)]">{formatFullDate(item.payment_expected_date)}</strong>
              {item.contract_amount !== '0' && (
                <span className="mono-num text-xs text-[var(--cb-faint)]">· {formatWon(item.contract_amount)}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function MonthSelect({
  label,
  value,
  maxYear,
  maxMonth,
  onChange,
}: {
  label: string
  value: string
  maxYear: number
  maxMonth: number
  onChange: (next: string) => void
}) {
  const [yStr, mStr] = value.split('-')
  const year = Number(yStr) || maxYear
  const month = Number(mStr) || 1
  const years = Array.from({ length: 5 }, (_, i) => maxYear - i)
  const monthLimit = year === maxYear ? maxMonth : 12
  const months = Array.from({ length: monthLimit }, (_, i) => i + 1)

  const handleYear = (nextYear: number) => {
    const clampedMonth = nextYear === maxYear && month > maxMonth ? maxMonth : month
    onChange(`${nextYear}-${String(clampedMonth).padStart(2, '0')}`)
  }

  const handleMonth = (nextMonth: number) => {
    onChange(`${year}-${String(nextMonth).padStart(2, '0')}`)
  }

  return (
    <div className="flex items-center gap-2">
      <span className="text-xs font-semibold text-[var(--cb-muted)]">{label}</span>
      <div className="flex items-center gap-1.5">
        <CustomSelect
          size="pill"
          triggerClassName="bg-[var(--cb-glass-2)] text-xs font-semibold"
          aria-label={`${label} 연도`}
          value={year}
          onChange={(e) => handleYear(Number(e.target.value))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </CustomSelect>
        <CustomSelect
          size="pill"
          triggerClassName="bg-[var(--cb-glass-2)] text-xs font-semibold"
          aria-label={`${label} 월`}
          value={month > monthLimit ? monthLimit : month}
          onChange={(e) => handleMonth(Number(e.target.value))}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}월
            </option>
          ))}
        </CustomSelect>
      </div>
    </div>
  )
}

const DOC_LABEL: Record<string, string> = {
  tax_invoice: '세금계산서',
  cash_receipt: '현금영수증',
  receipt: '영수증',
  contract_copy: '계약서 사본',
  other: '기타',
}

function MonthlyIncomeCard({ filter, periodLabel }: { filter: IncomeFilter; periodLabel: string }) {
  const income = useMonthlyIncome(filter)
  const [open, setOpen] = useState<string | null>(null)
  const months = income.data?.months ?? []
  const activeOpen = open && months.some((m) => m.month === open) ? open : null
  const detail = useMonthDetail(activeOpen)

  if (income.isPending) return <Loading />
  if (income.isError) return <LoadError error={income.error} onRetry={() => void income.refetch()} />
  const { paid_total, subtotal_total, tax_total, withholding_total } = income.data
  const max = Math.max(...months.map((m) => Number(m.paid_total)), 1)

  const chartMonths = months.slice(-12)
  const numericSeries = chartMonths.map((m) => Number(m.paid_total) || 0)

  const downloadCsv = () => {
    const header = '월,입금액(원),발행청구액(원)'
    const lines = [...months].reverse().map((m) => `${m.month},${m.paid_total},${m.billed}`)
    const csv = '\uFEFF' + [header, ...lines].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `freelance-hub-income-${periodLabel.replace(/\s+/g, '')}.csv`
    document.body.appendChild(a)
    a.click()
    document.body.removeChild(a)
    URL.revokeObjectURL(url)
    showToast(`${periodLabel} 월별 수입 CSV를 내려받았어요.`, { tone: 'info' })
  }

  return (
    <Card aria-labelledby="income-title" className="grid gap-5">
      <CardHeader className="mb-0">
        <div>
          <CardTitle id="income-title">월별 수입</CardTitle>
          <CardDescription>{periodLabel} 기준 입금액과 발행 금액</CardDescription>
        </div>
        <Button variant="secondary" size="sm" onClick={downloadCsv}>
          <Download size={14} strokeWidth={2} aria-hidden="true" />
          <span>CSV 내려받기</span>
        </Button>
      </CardHeader>

      {/* Corbel Mono 4 Tax/Income KPI Bento */}
      <div className="@container">
        <div className="grid grid-cols-2 gap-3.5 max-sm:gap-2.5 @[760px]:grid-cols-4">
          <CorbelKpiTile
            index={0}
            tone="sky"
            label="총 입금액"
            valueText={formatWon(paid_total)}
            visual={<CorbelMiniBars values={numericSeries.slice(-3)} />}
          />
          <CorbelKpiTile
            index={1}
            tone="mint"
            label="발행 공급가액"
            valueText={formatWon(subtotal_total)}
          />
          <CorbelKpiTile
            index={2}
            tone="lemon"
            label="발행 원천징수"
            valueText={formatWon(withholding_total)}
          />
          <CorbelKpiTile
            index={3}
            tone="coral"
            label="발행 부가세"
            valueText={formatWon(tax_total)}
          />
        </div>
      </div>

      {/* Corbel Hatched Pill Bar Chart (월 클릭 시 프로젝트 상세 펼침) */}
      {chartMonths.length > 0 && (
        <div
          className="grid h-[190px] items-end gap-2.5 rounded-[18px] bg-[var(--cb-surface-2)] px-4 pb-3 pt-5"
          style={{ gridTemplateColumns: `repeat(${chartMonths.length}, minmax(0, 1fr))` }}
          role="group"
          aria-label="월별 수입 차트"
        >
          {chartMonths.map((m) => {
            const amount = Number(m.paid_total)
            const heightPct = amount > 0 ? Math.max(10, Math.round((amount / max) * 100)) : 4
            const isSelected = activeOpen === m.month
            const shortMonth = `${Number(m.month.slice(5))}월`
            return (
              <button
                key={m.month}
                type="button"
                className="group flex h-full flex-col items-center gap-2 disabled:cursor-default disabled:opacity-45"
                disabled={amount === 0}
                aria-expanded={isSelected}
                aria-label={`${m.month} 입금액 ${formatWon(m.paid_total)}`}
                title={`${m.month} · 입금 ${formatWon(m.paid_total)}`}
                onClick={() => setOpen(isSelected ? null : m.month)}
              >
                <div className="relative flex w-full max-w-[30px] flex-1 items-end overflow-hidden rounded-full bg-[var(--cb-well)]">
                  <motion.span
                    className={cn(
                      'w-full rounded-full transition-colors',
                      isSelected
                        ? 'bg-[var(--cb-pill)]'
                        : 'cb-hatch border border-[var(--cb-line)] group-hover:bg-[var(--cb-pill)]',
                    )}
                    initial={{ height: 0 }}
                    animate={{ height: `${heightPct}%` }}
                    transition={{ duration: 0.45, ease: CB_EXPO }}
                  />
                </div>
                <span
                  className={cn(
                    'text-[11px] transition-colors',
                    isSelected ? 'font-bold text-[var(--cb-text)]' : 'text-[var(--cb-faint)]',
                  )}
                >
                  {shortMonth}
                </span>
              </button>
            )
          })}
        </div>
      )}

      <AnimatePresence initial={false}>
        {activeOpen && (
          <motion.div
            key={activeOpen}
            className="rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-glass-2)] p-4"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            <div className="mb-2.5 flex items-center justify-between gap-2">
              <strong className="mono-num text-[13.5px] font-semibold text-[var(--cb-text)]">
                {activeOpen} 입금 내역
              </strong>
              <Button variant="ghost" size="sm" onClick={() => setOpen(null)}>
                닫기
              </Button>
            </div>
            {detail.isPending ? (
              <Loading />
            ) : detail.isError ? (
              <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
            ) : detail.data.projects.length === 0 ? (
              <p className="text-xs text-[var(--cb-faint)]">해당 월의 프로젝트별 입금 내역이 없어요.</p>
            ) : (
              <ul className="m-0 grid list-none gap-2 p-0">
                {detail.data.projects.map((p) => (
                  <li
                    key={p.project_id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-[var(--cb-well)] px-3 py-2 text-[13px]"
                  >
                    <Link
                      to={`/projects/${p.project_id}`}
                      className="font-semibold text-[var(--cb-text)] no-underline hover:underline"
                    >
                      {p.name}
                    </Link>
                    <span className="mono-num font-semibold text-[var(--cb-text)]">{formatWon(p.received)}</span>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="overflow-x-auto rounded-2xl border border-[var(--cb-line)]">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-[var(--cb-surface-2)] text-left text-xs text-[var(--cb-muted)]">
              <th className="border-b border-[var(--cb-line)] px-4 py-2.5 font-semibold">월</th>
              <th className="border-b border-[var(--cb-line)] px-4 py-2.5 text-right font-semibold">수입(입금액)</th>
              <th className="border-b border-[var(--cb-line)] px-4 py-2.5 text-right font-semibold">발행 청구액</th>
            </tr>
          </thead>
          <tbody>
            {[...months].reverse().map((m) => {
              const isSelected = activeOpen === m.month
              return (
                <tr
                  key={m.month}
                  className={cn(
                    'border-b border-[var(--cb-line)] last:border-b-0 transition-colors hover:bg-[var(--cb-surface-2)]',
                    isSelected && 'bg-[var(--cb-well)]',
                  )}
                >
                  <td className="mono-num px-4 py-2.5">
                    {m.paid_total === '0' ? (
                      <span className="text-[var(--cb-faint)]">{m.month}</span>
                    ) : (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-semibold text-[var(--cb-text)] hover:underline"
                        aria-expanded={isSelected}
                        onClick={() => setOpen(isSelected ? null : m.month)}
                      >
                        <span>{m.month}</span>
                        {isSelected ? (
                          <ChevronUp size={13} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={13} strokeWidth={2} aria-hidden="true" />
                        )}
                      </button>
                    )}
                  </td>
                  <td className="mono-num px-4 py-2.5 text-right font-semibold text-[var(--cb-text)]">
                    {formatWon(m.paid_total)}
                  </td>
                  <td className="mono-num px-4 py-2.5 text-right text-[var(--cb-faint)]">
                    {formatWon(m.billed)}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-[var(--cb-faint)]">
        수입은 실제로 입금을 확인한 날짜 기준이에요. 취소한 입금과 초안 인보이스는 제외됩니다.
      </p>
    </Card>
  )
}

function EvidenceCard({ fromDate, toDate }: { fromDate?: string; toDate?: string }) {
  const evidence = useEvidence({ fromDate, toDate })
  const projectsWithUploads = [...new Set(evidence.data
    ?.filter((item) => item.has_file && !item.url && !isImagePath(item.title))
    .map((item) => item.project_id))]
  const uploadedEvidence = useQueries({
    queries: projectsWithUploads.map((projectId) => ({
      queryKey: [...sharingKeys.attachments(projectId), 'evidence'],
      queryFn: ({ signal }) => api<Attachment[]>('GET', `/projects/${projectId}/attachments?kind=evidence`, undefined, { signal }),
    })),
  })
  const evidenceAttachments = new Map(uploadedEvidence.flatMap(({ data }) => data?.map((file) => [file.id, file] as const) ?? []))
  return (
    <Card aria-labelledby="evidence-title">
      <CardHeader>
        <CardTitle id="evidence-title">증빙 자료</CardTitle>
        <Link
          to="/projects"
          className="text-xs font-semibold text-[var(--cb-text)] underline decoration-[var(--cb-line-2)] underline-offset-4 hover:decoration-current"
        >
          프로젝트에서 올리기
        </Link>
      </CardHeader>
      {evidence.isPending ? (
        <Loading />
      ) : evidence.isError ? (
        <LoadError error={evidence.error} onRetry={() => void evidence.refetch()} />
      ) : !evidence.data?.length ? (
        <EmptyState title="올린 증빙이 없어요.">
          프로젝트 상세의 &lsquo;납품·검수&rsquo;에서 종류를 증빙으로 골라 올려 주세요.
        </EmptyState>
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-[var(--cb-line)]">
          <table className="w-full border-collapse text-[13px]">
            <thead>
              <tr className="bg-[var(--cb-surface-2)] text-left text-xs text-[var(--cb-muted)]">
                <th className="border-b border-[var(--cb-line)] px-4 py-2.5 font-semibold">자료</th>
                <th className="border-b border-[var(--cb-line)] px-4 py-2.5 font-semibold">종류</th>
                <th className="border-b border-[var(--cb-line)] px-4 py-2.5 font-semibold">프로젝트</th>
                <th className="border-b border-[var(--cb-line)] px-4 py-2.5 font-semibold">발행일</th>
                <th className="border-b border-[var(--cb-line)] px-4 py-2.5 text-right font-semibold">금액</th>
              </tr>
            </thead>
            <tbody>
              {evidence.data.map((e) => {
                const fileUrl = `/api/v1/attachments/${e.id}/file`
                const attachment = evidenceAttachments.get(e.id)
                const linkClass = 'inline-flex items-center gap-1.5 font-semibold text-[var(--cb-text)] no-underline hover:underline'
                return (
                  <tr key={e.id} className="border-b border-[var(--cb-line)] last:border-b-0 hover:bg-[var(--cb-surface-2)]">
                    <td className="px-4 py-2.5">
                      <AttachmentPhotoLink
                        attachment={{ ...e, file_name: attachment?.file_name }}
                        caption={attachment?.memo ?? undefined}
                        fileUrl={`${fileUrl}?download=true`}
                        previewUrl={fileUrl}
                        className={linkClass}
                      >
                        {e.url ? (
                          <a
                            href={e.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className={linkClass}
                          >
                            <span>{e.title}</span>
                            <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                          </a>
                        ) : (
                          <a
                            href={`${fileUrl}?download=true`}
                            className={linkClass}
                          >
                            <Download size={12} strokeWidth={1.8} aria-hidden="true" />
                            <span>{e.title}</span>
                          </a>
                        )}
                      </AttachmentPhotoLink>
                    </td>
                    <td className="px-4 py-2.5">
                      <Badge tone="neutral">
                        {e.doc_type ? (DOC_LABEL[e.doc_type] ?? e.doc_type) : '기타'}
                      </Badge>
                    </td>
                    <td className="px-4 py-2.5">
                      <Link
                        to={`/projects/${e.project_id}`}
                        className="font-semibold text-[var(--cb-text)] no-underline hover:underline"
                      >
                        {e.project_name}
                      </Link>
                    </td>
                    <td className="mono-num px-4 py-2.5 text-[var(--cb-muted)]">
                      {e.issued_on ? formatFullDate(e.issued_on) : '—'}
                    </td>
                    <td className="mono-num px-4 py-2.5 text-right font-semibold text-[var(--cb-text)]">
                      {e.amount ? formatWon(e.amount) : '—'}
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="mt-4 text-xs text-[var(--cb-faint)]">
        세금계산서·현금영수증은 국세청(홈택스) 등 외부 시스템에서 발행해요. 여기서는 받은 증빙을 모아 정리합니다.
      </p>
    </Card>
  )
}

/** 11 서류·정산 — Tailwind + shadcn + Corbel Mono */
export function SettlementPage() {
  const theme = useDocumentTheme()
  const { year: currentYear, month: currentMonthNum, ym: currentMonth } = currentKstYearMonth()
  const [preset, setPreset] = useState<PeriodPreset>('12m')
  const [fromMonth, setFromMonth] = useState(() => addMonthsYm(currentMonth, -11))
  const [toMonth, setToMonth] = useState(currentMonth)

  const rangeStatus = preset === 'custom' ? validateCustomMonthRange(fromMonth, toMonth) : 'ok'
  const rangeInvalid = rangeStatus !== 'ok'

  let incomeFilter: IncomeFilter
  let periodLabel: string
  let evFromDate: string | undefined
  let evToDate: string | undefined

  if (preset === '3m') {
    incomeFilter = { months: 3 }
    periodLabel = '최근 3개월'
    evFromDate = `${addMonthsYm(currentMonth, -2)}-01`
    evToDate = monthLastDay(currentMonth)
  } else if (preset === '6m') {
    incomeFilter = { months: 6 }
    periodLabel = '최근 6개월'
    evFromDate = `${addMonthsYm(currentMonth, -5)}-01`
    evToDate = monthLastDay(currentMonth)
  } else if (preset === 'year') {
    const startOfYear = `${currentYear}-01`
    incomeFilter = { fromMonth: startOfYear, toMonth: currentMonth }
    periodLabel = `${currentYear}년`
    evFromDate = `${startOfYear}-01`
    evToDate = monthLastDay(currentMonth)
  } else if (preset === 'custom') {
    incomeFilter = { fromMonth, toMonth }
    periodLabel = fromMonth === toMonth ? `${fromMonth} (1개월)` : `${fromMonth} ~ ${toMonth}`
    evFromDate = fromMonth ? `${fromMonth}-01` : undefined
    evToDate = toMonth ? monthLastDay(toMonth) : undefined
  } else {
    incomeFilter = { months: 12 }
    periodLabel = '최근 12개월'
    evFromDate = `${addMonthsYm(currentMonth, -11)}-01`
    evToDate = monthLastDay(currentMonth)
  }

  const presets: { key: PeriodPreset; label: string }[] = [
    { key: '3m', label: '최근 3개월' },
    { key: '6m', label: '최근 6개월' },
    { key: '12m', label: '최근 12개월' },
    { key: 'year', label: '올해' },
    { key: 'custom', label: '직접 설정' },
  ]

  return (
    <div className="cb cb-embedded flex flex-col gap-5" data-palette="mono" data-theme={theme} data-shadcn="">
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.03em] text-[var(--cb-text)]">
          서류·정산
        </h1>
        <p className="mt-1 text-[13px] text-[var(--cb-muted)]">
          기간별 실제 입금액, 세무 참고 합계, 증빙 서류를 한 번에 정리하세요.
        </p>
      </div>

      {/* Corbel Sub-Navigation */}
      <nav
        className="inline-flex w-fit gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
        aria-label="청구·정산 메뉴"
      >
        <Link
          to="/invoices"
          className="inline-flex h-8 items-center rounded-full px-4 text-[12.5px] font-semibold text-[var(--cb-muted)] no-underline transition-colors"
        >
          인보이스
        </Link>
        <Link
          to="/settlement"
          aria-current="page"
          className="inline-flex h-8 items-center rounded-full bg-[var(--cb-glass-3)] px-4 text-[12.5px] font-semibold text-[var(--cb-text)] no-underline shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
        >
          서류·정산
        </Link>
      </nav>

      {/* Period Preset Card */}
      <Card aria-label="조회 기간 설정" className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            className="inline-flex flex-wrap gap-1 rounded-full bg-[var(--cb-well)] p-[3px]"
            role="tablist"
            aria-label="조회 기간 선택"
          >
            {presets.map((p) => {
              const active = preset === p.key
              return (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={cn(
                    'fh-btn-motion relative inline-flex h-8 items-center rounded-full px-3.5 text-xs font-semibold',
                    active ? 'text-[var(--cb-text)]' : 'text-[var(--cb-muted)]',
                  )}
                  onClick={() => setPreset(p.key)}
                >
                  {active && (
                    <motion.span
                      layoutId="settlement-period-bg"
                      className="absolute inset-0 rounded-full bg-[var(--cb-glass-3)] shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
                      transition={{ duration: 0.3, ease: CB_EXPO }}
                    />
                  )}
                  <span className="relative z-[1]">{p.label}</span>
                </button>
              )
            })}
          </div>
          {preset === 'custom' && (
            <Badge tone="neutral" className="mono-num" aria-live="polite">
              {periodLabel}
            </Badge>
          )}
        </div>

        {preset === 'custom' && (
          <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-[var(--cb-line)] pt-3">
            <MonthSelect
              label="시작 월"
              value={fromMonth}
              maxYear={currentYear}
              maxMonth={currentMonthNum}
              onChange={(next) => {
                setFromMonth(next)
                if (next > toMonth) setToMonth(next)
              }}
            />
            <span className="text-sm text-[var(--cb-faint)]" aria-hidden="true">
              ~
            </span>
            <MonthSelect
              label="종료 월"
              value={toMonth}
              maxYear={currentYear}
              maxMonth={currentMonthNum}
              onChange={(next) => {
                setToMonth(next)
                if (next < fromMonth) setFromMonth(next)
              }}
            />
          </div>
        )}

        {rangeInvalid && (
          <p className="mt-2.5 text-xs font-semibold text-[var(--cb-down)]" role="alert">
            {rangeStatus === 'too_long'
              ? '조회 기간은 최대 36개월까지 선택할 수 있어요.'
              : '시작 월은 종료 월보다 늦을 수 없어요.'}
          </p>
        )}
      </Card>

      {!rangeInvalid && (
        <div className="grid gap-5">
          <MonthlyIncomeCard filter={incomeFilter} periodLabel={periodLabel} />
          <PaymentScheduleCard />
          <EvidenceCard fromDate={evFromDate} toDate={evToDate} />
        </div>
      )}
    </div>
  )
}
