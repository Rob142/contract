import { todayKstIso } from './format'

export const MAX_CUSTOM_MONTH_SPAN = 36

/** KST(Asia/Seoul) 기준 현재 연/월/YYYY-MM을 반환한다. */
export function currentKstYearMonth(now: Date = new Date()): { year: number; month: number; ym: string } {
  const iso = todayKstIso(now)
  const year = Number(iso.slice(0, 4))
  const month = Number(iso.slice(5, 7))
  return { year, month, ym: iso.slice(0, 7) }
}

/** YYYY-MM 문자열에 delta개월을 더한 YYYY-MM을 반환한다. */
export function addMonthsYm(ym: string, delta: number): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym)
  if (!match) return ym
  const year = Number(match[1])
  const month = Number(match[2])
  const d = new Date(Date.UTC(year, month - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

/** YYYY-MM 문자열의 마지막 날(YYYY-MM-DD)을 반환한다. */
export function monthLastDay(ym: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(ym)
  if (!match) return ''
  const year = Number(match[1])
  const month = Number(match[2])
  if (month < 1 || month > 12) return ''
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
  return `${ym}-${String(last).padStart(2, '0')}`
}

/** YYYY-MM 두 문자열 사이의 포함 월 수를 계산한다. 유효하지 않으면 0 이하. */
export function monthSpan(fromMonth: string, toMonth: string): number {
  const fromMatch = /^(\d{4})-(\d{2})$/.exec(fromMonth)
  const toMatch = /^(\d{4})-(\d{2})$/.exec(toMonth)
  if (!fromMatch || !toMatch) return 0
  const fromYear = Number(fromMatch[1])
  const fromMon = Number(fromMatch[2])
  const toYear = Number(toMatch[1])
  const toMon = Number(toMatch[2])
  if (fromMon < 1 || fromMon > 12 || toMon < 1 || toMon > 12) return 0
  return (toYear - fromYear) * 12 + (toMon - fromMon) + 1
}

export function validateCustomMonthRange(fromMonth: string, toMonth: string): 'ok' | 'order' | 'too_long' {
  if (!fromMonth || !toMonth || fromMonth > toMonth) return 'order'
  const span = monthSpan(fromMonth, toMonth)
  if (span <= 0) return 'order'
  if (span > MAX_CUSTOM_MONTH_SPAN) return 'too_long'
  return 'ok'
}
