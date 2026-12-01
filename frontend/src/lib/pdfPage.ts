/** URL ?page= 파라미터와 PDF 페이지 번호 경계를 안전하게 정규화한다. */
export function parsePageParam(raw: string | null): number {
  if (!raw) return 1
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) return 1
  const n = Number(trimmed)
  return Number.isSafeInteger(n) && n >= 1 ? n : 1
}

export function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || page < 1) return 1
  const whole = Math.trunc(page)
  if (totalPages > 0) return Math.min(whole, totalPages)
  return whole
}
