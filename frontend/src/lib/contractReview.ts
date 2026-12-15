import type { FieldKey, VersionStatus } from '../api/contracts'
import { parseWonBigInt } from './invoiceCalc'

export const STAGE_OPTIONS = [
  { value: 'deposit', label: '선금' },
  { value: 'interim', label: '중도금' },
  { value: 'balance', label: '잔금' },
  { value: 'other', label: '기타' },
] as const

export type Stage = (typeof STAGE_OPTIONS)[number]['value']
export type SplitPreset = '50_50' | '30_30_40' | '100'
export type SplitTerm = { stage: Stage; label: string; amount: string; requirement: string }

/** 계약 금액을 표준 지급 단계(deposit / interim / balance)로 분할한다. */
export function splitContractTerms(amount: string, preset: SplitPreset): SplitTerm[] {
  const tot = parseWonBigInt(amount)
  if (preset === '50_50') {
    const half = tot / 2n
    return [
      { stage: 'deposit', label: '선금', amount: half.toString(), requirement: '계약 체결 후' },
      { stage: 'balance', label: '잔금', amount: (tot - half).toString(), requirement: '최종 검수 완료 후' },
    ]
  }
  if (preset === '30_30_40') {
    const a = (tot * 30n) / 100n
    const b = (tot * 30n) / 100n
    return [
      { stage: 'deposit', label: '선금', amount: a.toString(), requirement: '계약 체결 후' },
      { stage: 'interim', label: '중도금', amount: b.toString(), requirement: '중간 결과물 승인 후' },
      { stage: 'balance', label: '잔금', amount: (tot - a - b).toString(), requirement: '최종 검수 완료 후' },
    ]
  }
  return [{ stage: 'balance', label: '잔금', amount: tot.toString(), requirement: '최종 검수 완료 후' }]
}

export interface ProjectDraftProblem {
  message: string
  targetId: string
}

export interface ProjectDraftProblemInput {
  name: string
  clientOk: boolean
  startDate: string
  dueDate: string
  amount: string
  terms: readonly { label: string; amount: string }[]
  termsChecked: boolean
}

/** 프로젝트 초안 생성을 막는 미확정 항목과 포커스 대상 ID를 순서대로 반환한다. */
export function collectProjectDraftProblems(input: ProjectDraftProblemInput): ProjectDraftProblem[] {
  const problems: ProjectDraftProblem[] = []

  if (!input.name.trim()) {
    problems.push({ message: '프로젝트명을 입력해 주세요.', targetId: 'project-name' })
  }
  if (!input.clientOk) {
    problems.push({ message: '거래처를 선택하거나 새 거래처 이름을 입력해 주세요.', targetId: 'project-client' })
  }
  const datesOk = !input.startDate || !input.dueDate || input.dueDate >= input.startDate
  if (!datesOk) {
    problems.push({
      message: `최종 납기(${input.dueDate})가 시작일(${input.startDate})보다 빨라요. 둘 중 하나를 고쳐 주세요.`,
      targetId: 'project-due-date',
    })
  }

  const missingTermIdx = input.terms.findIndex((t) => !t.label.trim() || !t.amount)
  const termsOk = input.terms.length > 0 && missingTermIdx === -1
  if (!termsOk) {
    let targetId = 'terms-title'
    if (missingTermIdx !== -1) {
      const term = input.terms[missingTermIdx]!
      targetId = !term.label.trim() ? `term-label-${missingTermIdx}` : `term-amount-${missingTermIdx}`
    }
    problems.push({ message: '지급 단계마다 이름과 금액을 입력해 주세요.', targetId })
  }

  const termsTotal = input.terms.reduce((sum, t) => sum + parseWonBigInt(t.amount), 0n)
  const totalMatches = termsTotal === parseWonBigInt(input.amount)
  if (termsOk && !totalMatches) {
    problems.push({
      message: '지급 단계 금액의 합이 계약 금액과 같아야 해요.',
      targetId: input.terms.length > 0 ? 'term-amount-0' : 'terms-title',
    })
  }

  if (!input.termsChecked) {
    problems.push({
      message: '청구 단계별 금액과 청구할 시점을 확인해 주세요.',
      targetId: 'terms-confirm',
    })
  }

  return problems
}

export type RequiredReviewKey = 'contract_amount' | 'final_due_date' | 'payment_terms'

export interface ContractReviewBlocker {
  key: RequiredReviewKey | 'confirm'
  targetId: string
  label: string
}

const REVIEW_FIELD_META: Record<RequiredReviewKey, { targetId: string; label: string }> = {
  contract_amount: { targetId: 'review-contract-amount', label: '계약 금액' },
  final_due_date: { targetId: 'review-final-due-date', label: '최종 납기' },
  payment_terms: { targetId: 'review-payment-terms', label: '지급 조건' },
}

const TAX_RATIO = /(?:부가\s*(?:가치)?\s*세|VAT|원천\s*징수|세금)[^0-9%\n]{0,12}[+−-]?\d+(?:\.\d+)?\s*(?:%|프로|퍼센트)/gi
const PAYMENT_RATIO = /(?<![\d.])([+−-]?)(\d+)(?:\.(\d+))?\s*(?:%|프로|퍼센트)/g

export function paymentRatioError(text: string): string | undefined {
  const cleaned = text.replace(TAX_RATIO, ' ')
  const ratios = [...cleaned.matchAll(PAYMENT_RATIO)]
  if (ratios.length === 0) return
  if (ratios.some(([, sign, whole, fraction]) => sign === '-' || sign === '−' || !/[1-9]/.test(whole + (fraction ?? '')))) {
    return '각 지급 비율은 0%보다 커야 해요.'
  }

  const precision = Math.max(...ratios.map(([, , , fraction]) => fraction?.length ?? 0))
  const total = ratios.reduce((sum, [, , whole, fraction = '']) => sum + BigInt(whole + fraction.padEnd(precision, '0')), 0n)
  if (total !== 100n * 10n ** BigInt(precision)) return '지급 비율의 합계가 100%가 되도록 맞춰 주세요.'
}

/** 계약서 조건 확인(needs_review) 단계에서 남은 미확정 항목과 확인 체크 여부를 반환한다. */
export function getContractReviewBlockers(
  status: VersionStatus | string,
  values: Pick<Record<FieldKey, string>, RequiredReviewKey>,
  checked: boolean,
): ContractReviewBlocker[] {
  if (status !== 'needs_review') return []

  const blockers: ContractReviewBlocker[] = []
  for (const key of ['contract_amount', 'final_due_date', 'payment_terms'] as const) {
    if (!values[key].trim() || (key === 'payment_terms' && paymentRatioError(values[key]))) {
      const meta = REVIEW_FIELD_META[key]
      blockers.push({ key, targetId: meta.targetId, label: meta.label })
    }
  }
  if (!checked) {
    blockers.push({ key: 'confirm', targetId: 'review-confirm', label: '원문 확인 체크' })
  }
  return blockers
}

/** 지정한 DOM 요소로 부드럽게 스크롤한 뒤 스크롤 점프 없이 포커스를 옮긴다. */
export function scrollAndFocusTarget(targetId: string, fallbackId?: string): void {
  if (typeof document === 'undefined') return
  const el = document.getElementById(targetId) ?? (fallbackId ? document.getElementById(fallbackId) : null)
  if (!el) return
  el.scrollIntoView({ behavior: 'smooth', block: 'center' })
  el.focus({ preventScroll: true })
}

export type ContractReviewPhase = 'idle' | 'review' | 'confirmed'

/** 계약서 상태를 조건 확인 폼 초기화 단계('idle' | 'review' | 'confirmed')로 분류한다. */
export function contractReviewPhase(status: VersionStatus | string): ContractReviewPhase {
  if (status === 'needs_review') return 'review'
  if (status === 'ready' || status === 'analyzing' || status === 'analyzed') return 'confirmed'
  return 'idle'
}

/** 버전 ID와 확인 단계 조합으로 조건 확인 폼 상태 키를 만든다. */
export function contractReviewKey(versionId: string, status: VersionStatus | string): string {
  return `${versionId}:${contractReviewPhase(status)}`
}
