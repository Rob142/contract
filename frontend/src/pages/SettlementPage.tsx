import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'

import { useMonthDetail, useMonthlyIncome, useEvidence, type IncomeFilter } from '../api/sharing'
import { api } from '../api/client'
import type { components } from '../api/schema'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatFullDate, formatWon } from '../lib/format'
import { addMonthsYm, currentKstYearMonth, monthLastDay, validateCustomMonthRange } from '../lib/settlementPeriod'

type PeriodPreset = '3m' | '6m' | '12m' | 'year' | 'custom'

function WritingPaymentSchedule({ job = 'writing' }: { job?: 'writing' | 'marketing' }) {
  const schedule = useQuery({
    queryKey: ['projects', `${job}-payment-schedule`],
    queryFn: () => api<components['schemas']['WritingPaymentSchedule'][]>('GET', `/settlement/${job}-payment-schedule`),
  })
  if (!schedule.data?.length) return null
  return (
    <section className="card" aria-labelledby={`${job}-payment-schedule`}>
      <h2 id={`${job}-payment-schedule`} className="card-title">{job === 'writing' ? '원고' : '마케팅'} 대금 지급 예정일</h2>
      <p className="field-hint">계약에 기록한 예정일이며 실제 입금 내역과는 별도예요.</p>
      <ul className="row-list">
        {schedule.data.map((item) => (
          <li key={item.project_id}>
            <Link to={`/projects/${item.project_id}`}>{item.name} · {formatFullDate(item.payment_expected_date)}</Link>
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
  }

  return (
    <section className="card" aria-labelledby="income-title">
      <div className="card-head">
        <div>
          <h2 id="income-title" className="card-title">
            월별 수입
          </h2>
          <span className="muted small">
            입금일 기준 · {periodLabel} 합계 {formatWon(received_total)}
          </span>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" onClick={downloadCsv}>
          CSV 내려받기
        </button>
      </div>
      <div className="summary-bar" style={{ marginBottom: 16 }}>
        <span>
          <span className="muted">총 입금액</span> <strong>{formatWon(received_total)}</strong>
        </span>
        <span>
          <span className="muted">원천징수 3.3% 참고</span> <strong>{formatWon(estWithholding.toString())}</strong>
        </span>
        <span>
          <span className="muted">3.3% 제외 실수령 참고</span> <strong>{formatWon(estNetAfterWh.toString())}</strong>
        </span>
        <span>
          <span className="muted">부가세 10% 참고</span> <strong>{formatWon(estVat.toString())}</strong>
        </span>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>월</th>
              <th>수입(입금액)</th>
              <th aria-label="막대" style={{ width: '40%' }} />
              <th>발행 청구액</th>
            </tr>
          </thead>
          <tbody>
            {[...months].reverse().map((m) => (
              <tr key={m.month}>
                <td>
                  {m.received === '0' ? (
                    <span className="plain-month">{m.month}</span>
                  ) : (
                    <button
                      type="button"
                      className="link-button"
                      aria-expanded={activeOpen === m.month}
                      onClick={() => setOpen(activeOpen === m.month ? null : m.month)}
                    >
                      {m.month}
                    </button>
                  )}
                </td>
                <td>{formatWon(m.received)}</td>
                <td>
                  <div className="income-bar" role="img" aria-label={`${m.month} 수입 ${formatWon(m.received)}`}>
                    <span style={{ width: `${(Number(m.received) / max) * 100}%` }} />
                  </div>
                </td>
                <td className="muted">{formatWon(m.billed)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {activeOpen && (
        <div className="notice" style={{ marginTop: 12 }}>
          <strong>{activeOpen} 입금 내역</strong>
          {detail.isPending ? (
            <Loading />
          ) : detail.isError ? (
            <LoadError error={detail.error} onRetry={() => void detail.refetch()} />
          ) : detail.data.projects.length === 0 ? (
            <p className="muted" style={{ margin: '8px 0 0' }}>
              해당 월의 프로젝트별 입금 내역이 없어요.
            </p>
          ) : (
            <ul className="row-list">
              {detail.data.projects.map((p) => (
                <li key={p.project_id}>
                  <Link to={`/projects/${p.project_id}`}>{p.name}</Link> · {formatWon(p.received)}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <p className="muted small">수입은 실제로 입금을 확인한 날짜 기준이에요. 취소한 입금과 초안 인보이스는 빠져요.</p>
    </section>
  )
}

function EvidenceCard({ fromDate, toDate }: { fromDate?: string; toDate?: string }) {
  const evidence = useEvidence({ fromDate, toDate })
  return (
    <section className="card" aria-labelledby="evidence-title">
      <div className="card-head">
        <h2 id="evidence-title" className="card-title">
          증빙 자료
        </h2>
        <Link to="/projects" className="link-strong">
          프로젝트에서 올리기 →
        </Link>
      </div>
      {evidence.isPending ? (
        <Loading />
      ) : evidence.isError ? (
        <LoadError error={evidence.error} onRetry={() => void evidence.refetch()} />
      ) : !evidence.data?.length ? (
        <EmptyState title="올린 증빙이 없어요.">프로젝트 상세의 &lsquo;결과물·증빙&rsquo;에서 종류를 증빙으로 골라 올려 주세요.</EmptyState>
      ) : (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>자료</th>
                <th>종류</th>
                <th>프로젝트</th>
                <th>발행일</th>
                <th>금액</th>
              </tr>
            </thead>
            <tbody>
              {evidence.data.map((e) => (
                <tr key={e.id}>
                  <td>
                    {e.url ? (
                      <a href={e.url} target="_blank" rel="noopener noreferrer">
                        {e.title}
                      </a>
                    ) : (
                      <a href={`/api/v1/attachments/${e.id}/file?download=true`}>{e.title}</a>
                    )}
                  </td>
                  <td>{e.doc_type ? (DOC_LABEL[e.doc_type] ?? e.doc_type) : '-'}</td>
                  <td>
                    <Link to={`/projects/${e.project_id}`}>{e.project_name}</Link>
                  </td>
                  <td>{e.issued_on ? formatFullDate(e.issued_on) : '-'}</td>
                  <td>{e.amount ? formatWon(e.amount) : '-'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        세금계산서·현금영수증은 국세청(홈택스) 등 외부 시스템에서 발행해요. 여기서는 받은 자료를 올려 정리만 해요.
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
          <p className="page-eyebrow">나의 워크스페이스</p>
          <h1 className="page-title">서류·정산</h1>
          <p className="page-desc">월별 수입과 증빙 자료를 한곳에서 확인해요. 인보이스는 인보이스 메뉴에서 관리해요.</p>
        </div>
        <div className="head-actions">
          <Link to="/invoices" className="btn btn-secondary">
            인보이스 목록
          </Link>
        </div>
      </div>

      <section className="card period-card" aria-label="조회 기간 설정">
        <div className="period-bar">
          <div className="period-segmented" role="tablist" aria-label="조회 기간 선택">
            {presets.map((p) => (
              <button
                key={p.key}
                type="button"
                role="tab"
                aria-selected={preset === p.key}
                className={preset === p.key ? 'period-tab is-active' : 'period-tab'}
                onClick={() => setPreset(p.key)}
              >
                {p.label}
              </button>
            ))}
          </div>
          <span className="period-badge" aria-live="polite">
            조회 기간 · <strong>{periodLabel}</strong>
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
          <WritingPaymentSchedule />
          <WritingPaymentSchedule job="marketing" />
          <EvidenceCard fromDate={evFromDate} toDate={evToDate} />
        </div>
      )}
    </>
  )
}
