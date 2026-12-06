import { describe, expect, it } from 'vitest'

import {
  pickBalanceTerm,
  resolveBalanceBillingAction,
  resolveInvoicePrefill,
  termRemainingAmount,
  type PaymentTermItem,
} from './balanceBilling'

function makeTerm(overrides: Partial<PaymentTermItem>): PaymentTermItem {
  return {
    id: 'term-1',
    seq: 1,
    stage: 'deposit',
    label: '선금',
    amount: '500000',
    requirement: null,
    due_date: null,
    billing_status: 'unbilled',
    billed_amount: '0',
    carried_amount: '0',
    invoice_id: null,
    ...overrides,
  }
}

describe('pickBalanceTerm', () => {
  it('prefers unbilled balance term over earlier unbilled terms', () => {
    const picked = pickBalanceTerm([
      makeTerm({ id: 't-dep', stage: 'deposit', billing_status: 'unbilled' }),
      makeTerm({ id: 't-bal', stage: 'balance', label: '잔금', billing_status: 'unbilled' }),
      makeTerm({ id: 't-oth', stage: 'other', label: '기타', billing_status: 'unbilled' }),
    ])
    expect(picked?.id).toBe('t-bal')
  })

  it('falls back to last unbilled term and ignores draft/billed/paid/zero terms', () => {
    const picked = pickBalanceTerm([
      makeTerm({ id: 't-1', stage: 'deposit', billing_status: 'billed' }),
      makeTerm({ id: 't-2', stage: 'interim', billing_status: 'unbilled', amount: '200000' }),
      makeTerm({ id: 't-3', stage: 'other', billing_status: 'unbilled', amount: '300000' }),
      makeTerm({ id: 't-4', stage: 'balance', billing_status: 'draft', amount: '500000' }),
      makeTerm({ id: 't-5', stage: 'balance', billing_status: 'unbilled', amount: '0' }),
    ])
    expect(picked?.id).toBe('t-3')
  })

  it('returns null when no positive unbilled terms remain', () => {
    expect(
      pickBalanceTerm([
        makeTerm({ id: 't-1', billing_status: 'paid' }),
        makeTerm({ id: 't-2', billing_status: 'draft' }),
        makeTerm({ id: 't-3', billing_status: 'billed', billed_amount: '500000' }),
      ]),
    ).toBeNull()
  })

  it('picks partially billed or revision-carried-over terms with remaining balance', () => {
    const picked = pickBalanceTerm([
      makeTerm({ id: 't-1', stage: 'deposit', billing_status: 'paid', billed_amount: '500000' }),
      makeTerm({
        id: 't-2',
        stage: 'balance',
        label: '일시불 100%',
        amount: '1200000',
        billed_amount: '500000',
        carried_amount: '500000',
        billing_status: 'billed',
      }),
    ])
    expect(picked?.id).toBe('t-2')
  })

  it('excludes partially billed terms already covered by a draft invoice', () => {
    const picked = pickBalanceTerm(
      [
        makeTerm({
          id: 't-1',
          stage: 'balance',
          amount: '1200000',
          billed_amount: '500000',
          carried_amount: '500000',
          billing_status: 'billed',
        }),
      ],
      new Map([['t-1', 700000n]]),
    )
    expect(picked).toBeNull()
  })
})

describe('termRemainingAmount', () => {
  it('computes remaining billable amount across statuses and drafted amounts', () => {
    expect(termRemainingAmount(makeTerm({ billing_status: 'unbilled', amount: '500000' }))).toBe(500000n)
    expect(termRemainingAmount(makeTerm({ billing_status: 'paid', amount: '500000', billed_amount: '500000' }))).toBe(0n)
    expect(termRemainingAmount(makeTerm({ billing_status: 'draft', amount: '500000' }))).toBe(0n)
    expect(
      termRemainingAmount(
        makeTerm({ billing_status: 'billed', amount: '1200000', billed_amount: '500000' }),
        0n,
      ),
    ).toBe(700000n)
    expect(
      termRemainingAmount(
        makeTerm({ billing_status: 'billed', amount: '1200000', billed_amount: '500000' }),
        '300000',
      ),
    ).toBe(400000n)
    expect(
      termRemainingAmount(
        makeTerm({ billing_status: 'billed', amount: '1200000', billed_amount: '500000' }),
        '700000',
      ),
    ).toBe(0n)
  })
})

describe('resolveBalanceBillingAction', () => {
  const baseProject = {
    id: 'proj-1',
    status: 'active' as const,
    total_tasks: 3,
    done_tasks: 3,
    contract_amount: '1000000',
    payment_terms: [] as PaymentTermItem[],
  }

  it('hides banner when project is not active, has no tasks, or has incomplete tasks', () => {
    expect(resolveBalanceBillingAction({ ...baseProject, status: 'completed' }, { isSuccess: true, items: [] }).visible).toBe(false)
    expect(resolveBalanceBillingAction({ ...baseProject, total_tasks: 0, done_tasks: 0 }, { isSuccess: true, items: [] }).visible).toBe(false)
    expect(resolveBalanceBillingAction({ ...baseProject, done_tasks: 2 }, { isSuccess: true, items: [] }).visible).toBe(false)
  })

  it('returns term link when unbilled terms exist', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        payment_terms: [
          makeTerm({ id: 't-1', stage: 'deposit', billing_status: 'paid' }),
          makeTerm({ id: 't-2', stage: 'balance', billing_status: 'unbilled' }),
        ],
      },
      { isSuccess: true, items: [] },
    )
    expect(res).toEqual({
      visible: true,
      mode: 'term',
      href: '/invoices/new?project=proj-1&term=t-2',
      unbilledCount: 1,
      draftInvoiceId: null,
      remaining: 0n,
    })
  })

  it('returns draft_exists instead of duplicate billing CTA when balance term is covered by a draft', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        payment_terms: [
          makeTerm({ id: 't-1', stage: 'deposit', billing_status: 'paid' }),
          makeTerm({ id: 't-2', stage: 'balance', billing_status: 'draft', invoice_id: 'inv-draft-1' }),
        ],
      },
      { isSuccess: true, items: [] },
    )
    expect(res).toEqual({
      visible: true,
      mode: 'draft_exists',
      href: null,
      unbilledCount: 0,
      draftInvoiceId: 'inv-draft-1',
      remaining: 0n,
    })
  })

  it('returns none when all terms are billed or paid', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        payment_terms: [makeTerm({ id: 't-1', stage: 'balance', billing_status: 'billed', billed_amount: '500000', invoice_id: 'inv-1' })],
      },
      { isSuccess: true, items: [] },
    )
    expect(res.visible).toBe(true)
    expect(res.mode).toBe('none')
    expect(res.href).toBeNull()
  })

  it('returns term link when a revision-carried-over billed term still has remaining balance', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        contract_amount: '1200000',
        payment_terms: [
          makeTerm({
            id: 't-1',
            stage: 'balance',
            label: '일시불 100%',
            amount: '1200000',
            billed_amount: '500000',
            carried_amount: '500000',
            billing_status: 'billed',
            invoice_id: 'inv-1',
          }),
        ],
      },
      { isSuccess: true, items: [{ id: 'inv-1', status: 'issued', total: '500000' }] },
      {
        isSuccess: true,
        isPending: false,
        payment_terms: [{ payment_term_id: 't-1', drafted_amount: '0' }],
      },
    )
    expect(res).toEqual({
      visible: true,
      mode: 'term',
      href: '/invoices/new?project=proj-1&term=t-1',
      unbilledCount: 1,
      draftInvoiceId: null,
      remaining: 0n,
    })
  })

  it('returns term link when a term is directly partially billed without revision carry-over', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        payment_terms: [
          makeTerm({
            id: 't-1',
            stage: 'balance',
            amount: '500000',
            billed_amount: '300000',
            billing_status: 'billed',
            invoice_id: 'inv-1',
          }),
        ],
      },
      { isSuccess: true, items: [{ id: 'inv-1', status: 'issued', total: '300000' }] },
      {
        isSuccess: true,
        isPending: false,
        payment_terms: [{ payment_term_id: 't-1', drafted_amount: '0' }],
      },
    )
    expect(res.mode).toBe('term')
    expect(res.href).toBe('/invoices/new?project=proj-1&term=t-1')
  })

  it('returns draft_exists when a partially billed term has its remaining balance covered by a draft', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        contract_amount: '1200000',
        payment_terms: [
          makeTerm({
            id: 't-1',
            stage: 'balance',
            amount: '1200000',
            billed_amount: '500000',
            carried_amount: '500000',
            billing_status: 'billed',
            invoice_id: 'inv-draft-2',
          }),
        ],
      },
      {
        isSuccess: true,
        items: [
          { id: 'inv-1', status: 'issued', total: '500000' },
          { id: 'inv-draft-2', status: 'draft', total: '700000' },
        ],
      },
      {
        isSuccess: true,
        isPending: false,
        payment_terms: [{ payment_term_id: 't-1', drafted_amount: '700000' }],
      },
    )
    expect(res).toEqual({
      visible: true,
      mode: 'draft_exists',
      href: null,
      unbilledCount: 0,
      draftInvoiceId: 'inv-draft-2',
      remaining: 0n,
    })
  })

  it('returns term link when a partially billed term has only a partial draft leaving remaining balance', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        contract_amount: '1200000',
        payment_terms: [
          makeTerm({
            id: 't-1',
            stage: 'balance',
            amount: '1200000',
            billed_amount: '500000',
            carried_amount: '500000',
            billing_status: 'billed',
            invoice_id: 'inv-draft-2',
          }),
        ],
      },
      {
        isSuccess: true,
        items: [
          { id: 'inv-1', status: 'issued', total: '500000' },
          { id: 'inv-draft-2', status: 'draft', total: '300000' },
        ],
      },
      {
        isSuccess: true,
        isPending: false,
        payment_terms: [{ payment_term_id: 't-1', drafted_amount: '300000' }],
      },
    )
    expect(res.mode).toBe('term')
    expect(res.href).toBe('/invoices/new?project=proj-1&term=t-1')
  })

  it('targets the billable partially billed term when another term is draft', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        contract_amount: '1500000',
        payment_terms: [
          makeTerm({ id: 't-1', stage: 'deposit', amount: '500000', billing_status: 'draft', invoice_id: 'inv-d1' }),
          makeTerm({
            id: 't-2',
            stage: 'balance',
            amount: '1000000',
            billed_amount: '400000',
            billing_status: 'billed',
            invoice_id: 'inv-2',
          }),
        ],
      },
      {
        isSuccess: true,
        items: [
          { id: 'inv-d1', status: 'draft', total: '500000' },
          { id: 'inv-2', status: 'issued', total: '400000' },
        ],
      },
      {
        isSuccess: true,
        isPending: false,
        payment_terms: [
          { payment_term_id: 't-1', drafted_amount: '500000' },
          { payment_term_id: 't-2', drafted_amount: '0' },
        ],
      },
    )
    expect(res.mode).toBe('term')
    expect(res.href).toBe('/invoices/new?project=proj-1&term=t-2')
  })

  it('waits while candidates is pending when a partially billed term coexists with a project draft', () => {
    const res = resolveBalanceBillingAction(
      {
        ...baseProject,
        contract_amount: '1200000',
        payment_terms: [
          makeTerm({
            id: 't-1',
            stage: 'balance',
            amount: '1200000',
            billed_amount: '500000',
            billing_status: 'billed',
            invoice_id: 'inv-draft-2',
          }),
        ],
      },
      {
        isSuccess: true,
        items: [
          { id: 'inv-1', status: 'issued', total: '500000' },
          { id: 'inv-draft-2', status: 'draft', total: '700000' },
        ],
      },
      {
        isSuccess: false,
        isPending: true,
        payment_terms: [],
      },
    )
    expect(res.visible).toBe(true)
    expect(res.mode).toBe('none')
    expect(res.href).toBeNull()
  })

  it('waits for invoices query and computes BigInt remaining when no payment terms exist', () => {
    const pending = resolveBalanceBillingAction(baseProject, { isSuccess: false, items: [] })
    expect(pending.mode).toBe('none')

    const partial = resolveBalanceBillingAction(baseProject, {
      isSuccess: true,
      items: [
        { status: 'issued', total: '300000' },
        { status: 'cancelled', total: '500000' },
        { status: 'draft', total: '200000' },
      ],
    })
    expect(partial).toEqual({
      visible: true,
      mode: 'amount',
      href: '/invoices/new?project=proj-1&prefill=balance&amount=500000',
      unbilledCount: 0,
      draftInvoiceId: null,
      remaining: 500000n,
    })

    const fullyBilled = resolveBalanceBillingAction(baseProject, {
      isSuccess: true,
      items: [{ status: 'draft', total: '1000000' }],
    })
    expect(fullyBilled.mode).toBe('none')
    expect(fullyBilled.href).toBeNull()
  })
})

describe('resolveInvoicePrefill', () => {
  const candidatesWithTerms = {
    project_contract_amount: '1000000',
    payment_terms: [
      {
        payment_term_id: 't-1',
        seq: 1,
        stage: 'deposit',
        label: '선금',
        amount: '500000',
        requirement: null,
        billed_amount: '500000',
        drafted_amount: '0',
        carried_amount: '0',
        remaining_amount: '0',
      },
      {
        payment_term_id: 't-2',
        seq: 2,
        stage: 'balance',
        label: '잔금',
        amount: '500000',
        requirement: '최종 검수 완료 후',
        billed_amount: '0',
        drafted_amount: '0',
        carried_amount: '0',
        remaining_amount: '500000',
      },
    ],
  }

  it('returns empty prefill when editing an existing invoice', () => {
    const res = resolveInvoicePrefill(candidatesWithTerms, { term: 't-2', prefill: 'balance', amount: '500000' }, true)
    expect(res.preselectedTermIds.size).toBe(0)
    expect(res.prefillAmount).toBe('')
  })

  it('preselects matching term only if remaining_amount > 0', () => {
    expect(resolveInvoicePrefill(candidatesWithTerms, { term: 't-2' }, false).preselectedTermIds).toEqual(new Set(['t-2']))
    expect(resolveInvoicePrefill(candidatesWithTerms, { term: 't-1' }, false).preselectedTermIds).toEqual(new Set())
  })

  it('falls back to available balance term when prefill=balance', () => {
    expect(resolveInvoicePrefill(candidatesWithTerms, { prefill: 'balance' }, false).preselectedTermIds).toEqual(new Set(['t-2']))
  })

  it('prefills integer balance amount only when payment_terms is empty and amount > 0', () => {
    const noTerms = { project_contract_amount: '1000000', payment_terms: [] }
    expect(resolveInvoicePrefill(noTerms, { prefill: 'balance', amount: '400000' }, false)).toEqual({
      preselectedTermIds: new Set(),
      prefillAmount: '400000',
    })
    expect(resolveInvoicePrefill(noTerms, { prefill: 'balance', amount: '400000.00' }, false)).toEqual({
      preselectedTermIds: new Set(),
      prefillAmount: '400000',
    })
    expect(resolveInvoicePrefill(noTerms, { prefill: 'balance', amount: '0' }, false)).toEqual({
      preselectedTermIds: new Set(),
      prefillAmount: '',
    })
  })
})
