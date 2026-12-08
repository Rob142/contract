/** 원 단위 금액 문자열을 BigInt로 파싱한다 (소수점 이하 버림). */
export function parseWonBigInt(value: string | null | undefined): bigint {
  if (!value) return 0n
  const trimmed = value.trim()
  if (!trimmed) return 0n
  const whole = trimmed.split('.')[0] || '0'
  if (!/^-?\d+$/.test(whole)) return 0n
  return BigInt(whole)
}

/** 시간 × 단가를 정수 연산으로 원 단위 반올림 (서버와 같은 규칙, 미리보기용) */
export function hourlyAmount(hours: string, rate: string): bigint {
  const [whole = '0', frac = ''] = hours.split('.')
  const hundredths = BigInt(whole || '0') * 100n + BigInt((frac + '00').slice(0, 2))
  return (hundredths * BigInt(rate || '0') + 50n) / 100n
}

export function computeInvoiceTotals(
  stageAmounts: string[],
  hourlyItems: { hours: string; hourly_rate: string }[],
  extraAmounts: string[],
  tax: string,
  withholding: string,
): { subtotal: bigint; adjustment: bigint; total: bigint } {
  const subtotal =
    stageAmounts.reduce((sum, a) => sum + parseWonBigInt(a), 0n) +
    hourlyItems.reduce((sum, t) => sum + hourlyAmount(t.hours, t.hourly_rate), 0n) +
    extraAmounts.reduce((sum, a) => sum + parseWonBigInt(a), 0n)
  const adjustment = parseWonBigInt(tax) - parseWonBigInt(withholding)
  return { subtotal, adjustment, total: subtotal + adjustment }
}

export function extraQuoteRemaining(q: {
  amount: string
  billed_amount?: string | null
  drafted_amount?: string | null
}): { total: bigint; billed: bigint; drafted: bigint; remaining: bigint } {
  const total = parseWonBigInt(q.amount)
  const billed = parseWonBigInt(q.billed_amount)
  const drafted = parseWonBigInt(q.drafted_amount)
  const diff = total - billed
  return { total, billed, drafted, remaining: diff > 0n ? diff : 0n }
}

export function findIncompleteExtras<T extends { description: string; amount: string }>(extras: T[]): T[] {
  return extras.filter((r) => Boolean(r.description.trim()) !== Boolean(r.amount))
}

export function computeUnbilledAmount(
  contractAmount: string,
  invoices: readonly { status: string; total: string }[],
): bigint {
  const billed = invoices
    .filter((i) => i.status !== 'cancelled')
    .reduce((sum, i) => sum + parseWonBigInt(i.total), 0n)
  return parseWonBigInt(contractAmount) - billed
}

/** 선택한 지급 단계의 날짜가 모두 같고 확인된 경우에만 지급 기한을 제안한다. */
export function suggestedPaymentDueDate(dates: readonly (string | null | undefined)[]): string {
  const first = dates[0]
  return first && dates.every((date) => date === first) ? first : ''
}
