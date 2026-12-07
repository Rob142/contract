import { useState } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import {
  ArrowRight,
  BarChart3,
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Download,
  ExternalLink,
  FileCheck2,
  ReceiptText,
  Wallet,
} from 'lucide-react'

import { useMonthDetail, useMonthlyIncome, useEvidence, usePaymentSchedule, type IncomeFilter } from '../api/sharing'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatFullDate, formatWon, JOB_TYPE_LABELS } from '../lib/format'
import { addMonthsYm, currentKstYearMonth, monthLastDay, validateCustomMonthRange } from '../lib/settlementPeriod'
import { showToast } from '../lib/toast'

type PeriodPreset = '3m' | '6m' | '12m' | 'year' | 'custom'

function PaymentScheduleCard() {
  const [jobFilter, setJobFilter] = useState<string>('all')
  const schedule = usePaymentSchedule()
  const items = schedule.data ?? []
  if (schedule.isPending || schedule.isError || items.length === 0) return null

  const jobTypes = Array.from(new Set(items.map((item) => item.job_type)))
  const visible = jobFilter === 'all' ? items : items.filter((item) => item.job_type === jobFilter)

  return (
    <section className="card" aria-labelledby="payment-schedule-title">
      <div className="card-head">
        <div>
          <h2 id="payment-schedule-title" className="card-title settlement-card-title">
            <CalendarClock size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>계약 대금 지급 예정일</span>
          </h2>
          <p className="field-hint" style={{ margin: '4px 0 0' }}>
            프로젝트에 기록한 지급 예정일이며 실제 입금 내역과는 별도예요.
          </p>
        </div>
        {jobTypes.length > 1 && (
          <div className="period-segmented" role="group" aria-label="직군별 지급 예정일 필터">
            <button
              type="button"
              className={jobFilter === 'all' ? 'period-tab is-active' : 'period-tab'}
              onClick={() => setJobFilter('all')}
            >
              전체 {items.length}
            </button>
            {jobTypes.map((jt) => (
              <button
                key={jt}
                type="button"
                className={jobFilter === jt ? 'period-tab is-active' : 'period-tab'}
                onClick={() => setJobFilter(jt)}
              >
                {JOB_TYPE_LABELS[jt] ?? jt}
              </button>
            ))}
          </div>
        )}
      </div>
      <ul className="settlement-schedule-list">
        {visible.map((item) => (
          <li key={item.project_id} className="settlement-schedule-row">
            <div className="settlement-schedule-left">
              <span className="badge badge-gray">{JOB_TYPE_LABELS[item.job_type] ?? item.job_type}</span>
              <Link to={`/projects/${item.project_id}`} className="link-strong">
                {item.name}
              </Link>
              {item.has_payment_terms && (
                <span className="muted small">· 계약 지급 단계 연동</span>
              )}
            </div>
            <div className="settlement-schedule-right">
              <strong className="mono-num">{formatFullDate(item.payment_expected_date)}</strong>
              {item.contract_amount !== '0' && (
                <span className="muted small mono-num">· {formatWon(item.contract_amount)}</span>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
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
    <div className="period-field">
      <span className="period-field-label">{label}</span>
      <div className="period-select-group">
        <select
          className="period-select"
          aria-label={`${label} 연도`}
          value={year}
          onChange={(e) => handleYear(Number(e.target.value))}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}년
            </option>
          ))}
        </select>
        <select
          className="period-select"
          aria-label={`${label} 월`}
          value={month > monthLimit ? monthLimit : month}
          onChange={(e) => handleMonth(Number(e.target.value))}
        >
          {months.map((m) => (
            <option key={m} value={m}>
              {m}월
            </option>
          ))}
        </select>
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
  const { received_total } = income.data
  const max = Math.max(...months.map((m) => Number(m.received)), 1)
  const receivedBig = BigInt(received_total || '0')
  const estWithholding = (receivedBig * 33n + 500n) / 1000n
  const estVat = (receivedBig * 10n + 50n) / 100n
  const estNetAfterWh = receivedBig - estWithholding

  const chartMonths = months.slice(-12)

  const downloadCsv = () => {
    const header = '월,입금액(원),발행청구액(원)'
    const lines = [...months].reverse().map((m) => `${m.month},${m.received},${m.billed}`)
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
    <section className="card settlement-income-card" aria-labelledby="income-title">
      <div className="card-head">
        <div>
          <h2 id="income-title" className="card-title settlement-card-title">
            <Wallet size={17} strokeWidth={1.8} aria-hidden="true" />
            <span>월별 수입</span>
          </h2>
          <span className="muted small">
            입금일 기준 · {periodLabel} 합계 <strong className="mono-num">{formatWon(received_total)}</strong>
          </span>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCsv}>
          <Download size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>CSV 내려받기</span>
        </button>
      </div>

      <div className="settlement-tax-grid">
        <div className="settlement-tax-tile is-teal">
          <span className="settlement-tax-label">총 입금액</span>
          <strong className="settlement-tax-val">{formatWon(received_total)}</strong>
        </div>
        <div className="settlement-tax-tile is-cobalt">
          <span className="settlement-tax-label">3.3% 제외 실수령 참고</span>
          <strong className="settlement-tax-val">{formatWon(estNetAfterWh.toString())}</strong>
        </div>
        <div className="settlement-tax-tile">
          <span className="settlement-tax-label">원천징수 3.3% 참고</span>
          <strong className="settlement-tax-val">{formatWon(estWithholding.toString())}</strong>
        </div>
        <div className="settlement-tax-tile">
          <span className="settlement-tax-label">부가세 10% 참고</span>
          <strong className="settlement-tax-val">{formatWon(estVat.toString())}</strong>
        </div>
      </div>

      {/* Stitch _3 스타일 세로 막대 차트 (월 클릭 시 프로젝트 상세 펼침) */}
      {chartMonths.length > 0 && (
        <div className="settlement-bar-chart" role="group" aria-label="월별 수입 차트">
          {chartMonths.map((m) => {
            const amount = Number(m.received)
            const heightPct = amount > 0 ? Math.max(8, Math.round((amount / max) * 100)) : 3
            const isSelected = activeOpen === m.month
            const shortMonth = `${Number(m.month.slice(5))}월`
            return (
              <button
                key={m.month}
                type="button"
                className={`settlement-bar-col${isSelected ? ' is-selected' : ''}${amount === 0 ? ' is-zero' : ''}`}
                disabled={amount === 0}
                aria-expanded={isSelected}
                aria-label={`${m.month} 입금액 ${formatWon(m.received)}`}
                title={`${m.month} · 입금 ${formatWon(m.received)}`}
                onClick={() => setOpen(isSelected ? null : m.month)}
              >
                <div className="settlement-bar-track">
                  <motion.span
                    className="settlement-bar-fill"
                    initial={{ height: 0 }}
                    animate={{ height: `${heightPct}%` }}
                    transition={{ duration: 0.35, ease: 'easeOut' }}
                  />
                </div>
                <span className="settlement-bar-label">{shortMonth}</span>
              </button>
            )
          })}
        </div>
      )}

      <AnimatePresence initial={false}>
        {activeOpen && (
          <motion.div
            key={activeOpen}
            className="settlement-month-detail"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
          >
            <div className="settlement-detail-head">
              <strong className="mono-num">{activeOpen} 입금 내역</strong>
              <button type="button" className="link-button small" onClick={() => setOpen(null)}>
                닫기
              </button>
            </div>
            {detail.isPending ? (
              <Loading />
            ) : detail.isError ? (
              <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
            ) : detail.data.projects.length === 0 ? (
              <p className="muted small" style={{ margin: '6px 0 0' }}>
                해당 월의 프로젝트별 입금 내역이 없어요.
              </p>
            ) : (
              <ul className="settlement-detail-list">
                {detail.data.projects.map((p) => (
                  <li key={p.project_id}>
                    <Link to={`/projects/${p.project_id}`} className="link-strong">
                      {p.name}
                    </Link>
                    <span className="mono-num">{formatWon(p.received)}</span>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>월</th>
              <th className="num">수입(입금액)</th>
              <th aria-label="막대" style={{ width: '36%' }} />
              <th className="num">발행 청구액</th>
            </tr>
          </thead>
          <tbody>
            {[...months].reverse().map((m) => {
              const isSelected = activeOpen === m.month
              return (
                <tr key={m.month} className={isSelected ? 'is-row-selected' : undefined}>
                  <td className="mono-num">
                    {m.received === '0' ? (
                      <span className="plain-month">{m.month}</span>
                    ) : (
                      <button
                        type="button"
                        className="link-button settlement-month-btn"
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
                  <td className="num mono-num">{formatWon(m.received)}</td>
                  <td>
                    <div className="income-bar" role="img" aria-label={`${m.month} 수입 ${formatWon(m.received)}`}>
                      <span style={{ width: `${(Number(m.received) / max) * 100}%` }} />
                    </div>
                  </td>
                  <td className="num muted mono-num">{formatWon(m.billed)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      <p className="billing-footnote">
        수입은 실제로 입금을 확인한 날짜 기준이에요. 취소한 입금과 초안 인보이스는 제외됩니다.
      </p>
    </section>
  )
}

function EvidenceCard({ fromDate, toDate }: { fromDate?: string; toDate?: string }) {
  const evidence = useEvidence({ fromDate, toDate })
  return (
    <section className="card" aria-labelledby="evidence-title">
      <div className="card-head">
        <h2 id="evidence-title" className="card-title settlement-card-title">
          <FileCheck2 size={17} strokeWidth={1.8} aria-hidden="true" />
          <span>증빙 자료</span>
        </h2>
        <Link to="/projects" className="link-strong small settlement-head-link">
          <span>프로젝트에서 올리기</span>
          <ArrowRight size={13} strokeWidth={2} aria-hidden="true" />
        </Link>
      </div>
      {evidence.isPending ? (
        <Loading />
      ) : evidence.isError ? (
        <LoadError error={evidence.error} onRetry={() => void evidence.refetch()} />
      ) : !evidence.data?.length ? (
        <EmptyState title="올린 증빙이 없어요.">
          프로젝트 상세의 &lsquo;납품·검수&rsquo;에서 종류를 증빙으로 골라 올려 주세요.
        </EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>자료</th>
                <th>종류</th>
                <th>프로젝트</th>
                <th>발행일</th>
                <th className="num">금액</th>
              </tr>
            </thead>
            <tbody>
              {evidence.data.map((e) => (
                <tr key={e.id}>
                  <td>
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noopener noreferrer" className="settlement-ev-link">
                        <span>{e.title}</span>
                        <ExternalLink size={12} strokeWidth={1.8} aria-hidden="true" />
                      </a>
                    ) : (
                      <a href={`/api/v1/attachments/${e.id}/file?download=true`} className="settlement-ev-link">
                        <Download size={12} strokeWidth={1.8} aria-hidden="true" />
                        <span>{e.title}</span>
                      </a>
                    )}
                  </td>
                  <td>
                    <span className="badge badge-gray">
                      {e.doc_type ? (DOC_LABEL[e.doc_type] ?? e.doc_type) : '기타'}
                    </span>
                  </td>
                  <td>
                    <Link to={`/projects/${e.project_id}`} className="link-strong">
                      {e.project_name}
                    </Link>
                  </td>
                  <td className="mono-num">{e.issued_on ? formatFullDate(e.issued_on) : '—'}</td>
                  <td className="num mono-num">{e.amount ? formatWon(e.amount) : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="billing-footnote">
        세금계산서·현금영수증은 국세청(홈택스) 등 외부 시스템에서 발행해요. 여기서는 받은 증빙을 모아 정리합니다.
      </p>
    </section>
  )
}

export function SettlementPage() {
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
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">청구 · 정산</p>
          <h1 className="page-title">서류·정산</h1>
          <p className="page-desc">월별 수입 추이와 증빙 자료를 한곳에서 확인하세요.</p>
        </div>
      </div>

      <nav className="period-segmented section-subnav billing-subnav" aria-label="청구·정산 메뉴">
        <Link to="/invoices" className="period-tab">
          <ReceiptText size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>인보이스</span>
        </Link>
        <Link to="/settlement" className="period-tab is-active" aria-current="page">
          <BarChart3 size={14} strokeWidth={1.8} aria-hidden="true" />
          <span>서류·정산</span>
        </Link>
      </nav>

      <section className="card period-card" aria-label="조회 기간 설정">
        <div className="period-bar">
          <div className="focus-segmented" role="tablist" aria-label="조회 기간 선택">
            {presets.map((p) => {
              const active = preset === p.key
              return (
                <button
                  key={p.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`focus-seg-btn${active ? ' is-active' : ''}`}
                  onClick={() => setPreset(p.key)}
                >
                  {active && (
                    <motion.span
                      layoutId="settlement-period-bg"
                      className="focus-seg-bg"
                      transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                    />
                  )}
                  <span className="focus-seg-label">{p.label}</span>
                </button>
              )
            })}
          </div>
          <span className="period-badge" aria-live="polite">
            조회 기간 · <strong className="mono-num">{periodLabel}</strong>
          </span>
        </div>

        {preset === 'custom' && (
          <div className="period-custom">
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
            <span className="period-tilde" aria-hidden="true">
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
          <p className="field-error" role="alert" style={{ marginTop: 10 }}>
            {rangeStatus === 'too_long'
              ? '조회 기간은 최대 36개월까지 선택할 수 있어요.'
              : '시작 월은 종료 월보다 늦을 수 없어요.'}
          </p>
        )}
      </section>

      {!rangeInvalid && (
        <div className="stack">
          <MonthlyIncomeCard filter={incomeFilter} periodLabel={periodLabel} />
          <PaymentScheduleCard />
          <EvidenceCard fromDate={evFromDate} toDate={evToDate} />
        </div>
      )}
    </>
  )
}
