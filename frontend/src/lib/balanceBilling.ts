import type { BillingCandidates, InvoiceSummary } from '../api/invoices'
import type { ProjectDetail } from '../api/projects'
import { normalizeAmountDigits } from './format'
import { computeUnbilledAmount, parseWonBigInt } from './invoiceCalc'

export type PaymentTermItem = ProjectDetail['payment_terms'][number]

/** 지급 단계에 아직 청구(또는 초안 작성) 가능한 잔액이 남아 있으면 그 금액을, 없으면 0n을 반환한다. */
export function termRemainingAmount(
  term: Pick<PaymentTermItem, 'amount' | 'billed_amount' | 'billing_status'>,
  draftedAmount: string | bigint = 0n,
): bigint {
  if (term.billing_status === 'paid' || term.billing_status === 'draft') return 0n
  const amount = parseWonBigInt(term.amount)
  if (amount <= 0n) return 0n
  const drafted = typeof draftedAmount === 'bigint' ? draftedAmount : parseWonBigInt(draftedAmount)
  if (term.billing_status === 'unbilled') {
    const rem = amount - drafted
    return rem > 0n ? rem : 0n
  }
  // billing_status === 'billed': 수정 계약 이월 또는 부분 청구 후 잔액이 남은 경우 포함
  const billed = parseWonBigInt(term.billed_amount)
  const rem = amount - billed - drafted
  return rem > 0n ? rem : 0n
}

/** 미청구 금액이 있는 지급 단계 중 잔금('balance') 또는 마지막 미청구 단계를 고른다. */
export function pickBalanceTerm(
  terms: readonly PaymentTermItem[],
  draftedByTerm?: ReadonlyMap<string, bigint>,
): PaymentTermItem | null {
  const billable = terms.filter((t) => termRemainingAmount(t, draftedByTerm?.get(t.id) ?? 0n) > 0n)
  if (billable.length === 0) return null
  return [...billable].reverse().find((t) => t.stage === 'balance') ?? billable[billable.length - 1] ?? null
}

export type BalanceBillingAction =
  | { visible: false; mode: 'none'; href: null; unbilledCount: 0; draftInvoiceId: null; remaining: 0n }
  | { visible: true; mode: 'term'; href: string; unbilledCount: number; draftInvoiceId: null; remaining: 0n }
  | { visible: true; mode: 'amount'; href: string; unbilledCount: 0; draftInvoiceId: null; remaining: bigint }
  | { visible: true; mode: 'draft_exists'; href: null; unbilledCount: 0; draftInvoiceId: string | null; remaining: 0n }
  | { visible: true; mode: 'none'; href: null; unbilledCount: 0; draftInvoiceId: null; remaining: bigint }

/** 모든 작업이 끝난 진행 중 프로젝트의 상단 완료 배너 잔금 청구 동작을 계산한다. */
export function resolveBalanceBillingAction(
  project: Pick<ProjectDetail, 'id' | 'status' | 'total_tasks' | 'done_tasks' | 'contract_amount' | 'payment_terms'>,
  invoices: { isSuccess: boolean; items: readonly (Pick<InvoiceSummary, 'status' | 'total'> & { id?: string })[] },
  candidates?: {
    isSuccess: boolean
    isPending?: boolean
    payment_terms?: readonly Pick<BillingCandidates['payment_terms'][number], 'payment_term_id' | 'drafted_amount'>[]
  },
): BalanceBillingAction {
  if (project.status !== 'active' || project.total_tasks === 0 || project.done_tasks < project.total_tasks) {
    return { visible: false, mode: 'none', href: null, unbilledCount: 0, draftInvoiceId: null, remaining: 0n }
  }

  if (project.payment_terms.length > 0) {
    const hasPartialBilled = project.payment_terms.some(
      (t) => t.billing_status === 'billed' && termRemainingAmount(t, 0n) > 0n,
    )
    if (
      candidates?.isPending &&
      hasPartialBilled &&
      (!invoices.isSuccess || invoices.items.some((i) => i.status === 'draft'))
    ) {
      return { visible: true, mode: 'none', href: null, unbilledCount: 0, draftInvoiceId: null, remaining: 0n }
    }

    const draftedByTerm = new Map<string, bigint>()
    if (candidates?.isSuccess) {
      for (const c of candidates.payment_terms ?? []) {
        draftedByTerm.set(c.payment_term_id, parseWonBigInt(c.drafted_amount))
      }
    }

    const billable = project.payment_terms.filter(
      (t) => termRemainingAmount(t, draftedByTerm.get(t.id) ?? 0n) > 0n,
    )
    const target = pickBalanceTerm(project.payment_terms, draftedByTerm)
    if (target) {
      return {
        visible: true,
        mode: 'term',
        href: `/invoices/new?project=${project.id}&term=${target.id}`,
        unbilledCount: billable.length,
        draftInvoiceId: null,
        remaining: 0n,
      }
    }
    const isDraftCovered = (t: PaymentTermItem) =>
      t.billing_status === 'draft' || (t.billing_status === 'billed' && (draftedByTerm.get(t.id) ?? 0n) > 0n)
    const draftTerm =
      [...project.payment_terms].reverse().find((t) => isDraftCovered(t) && t.stage === 'balance') ??
      project.payment_terms.find(isDraftCovered)
    if (draftTerm) {
      const draftInvoiceId =
        draftTerm.billing_status === 'draft'
          ? (draftTerm.invoice_id ?? null)
          : (invoices.items.find((i) => i.status === 'draft')?.id ?? draftTerm.invoice_id ?? null)
      return {
        visible: true,
        mode: 'draft_exists',
        href: null,
        unbilledCount: 0,
        draftInvoiceId,
        remaining: 0n,
      }
    }
    return { visible: true, mode: 'none', href: null, unbilledCount: 0, draftInvoiceId: null, remaining: 0n }
  }

  const remaining = computeUnbilledAmount(project.contract_amount, invoices.items)
  if (invoices.isSuccess && remaining > 0n) {
    return {
      visible: true,
      mode: 'amount',
      href: `/invoices/new?project=${project.id}&prefill=balance&amount=${remaining.toString()}`,
      unbilledCount: 0,
      draftInvoiceId: null,
      remaining,
    }
  }
  return {
    visible: true,
    mode: 'none',
    href: null,
    unbilledCount: 0,
    draftInvoiceId: null,
    remaining: remaining > 0n ? remaining : 0n,
  }
}

export interface InvoicePrefillResult {
  preselectedTermIds: Set<string>
  prefillAmount: string
}

/** 인보이스 작성 페이지 진입 시 URL 쿼리 파라미터로부터 사전 선택할 단계 또는 잔금 액수를 계산한다. */
export function resolveInvoicePrefill(
  candidates: Pick<BillingCandidates, 'payment_terms' | 'project_contract_amount'>,
  params: { term?: string | null; prefill?: string | null; amount?: string | null },
  editing: boolean,
): InvoicePrefillResult {
  if (editing) {
    return { preselectedTermIds: new Set<string>(), prefillAmount: '' }
  }

  if (candidates.payment_terms.length > 0) {
    const available = candidates.payment_terms.filter((t) => parseWonBigInt(t.remaining_amount) > 0n)
    if (params.term) {
      const exact = available.find((t) => t.payment_term_id === params.term)
      if (exact) {
        return { preselectedTermIds: new Set([exact.payment_term_id]), prefillAmount: '' }
      }
    }
    if (params.prefill === 'balance') {
      const fallback = [...available].reverse().find((t) => t.stage === 'balance') ?? available[available.length - 1]
      if (fallback) {
        return { preselectedTermIds: new Set([fallback.payment_term_id]), prefillAmount: '' }
      }
    }
    return { preselectedTermIds: new Set<string>(), prefillAmount: '' }
  }

  if (params.prefill === 'balance') {
    const raw = params.amount ?? candidates.project_contract_amount ?? ''
    const whole = parseWonBigInt(raw)
    return {
      preselectedTermIds: new Set<string>(),
      prefillAmount: whole > 0n ? normalizeAmountDigits(whole.toString()) : '',
    }
  }

  return { preselectedTermIds: new Set<string>(), prefillAmount: '' }
}
