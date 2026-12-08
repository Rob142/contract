export interface PortfolioReadinessInput {
  title: string
  description: string
  status: string
  quotesCount: number
  hasFeedbackConsent: boolean
  photoCount: number
}

/** 포트폴리오를 공개하기 전에 채우거나 확인해야 할 필수 항목 목록을 반환한다. */
export function missingPortfolioPublishItems(input: PortfolioReadinessInput): string[] {
  const missing: string[] = []
  if (!input.title.trim()) missing.push('제목')
  if (!input.description.trim()) missing.push('설명')
  if (input.photoCount < 5) missing.push(`사진 ${5 - input.photoCount}장 더 필요`)
  if (input.quotesCount > 0 && !input.hasFeedbackConsent) missing.push('피드백 공개 동의')
  if (input.status !== 'ready') missing.push('공개 준비 체크')
  return missing
}
