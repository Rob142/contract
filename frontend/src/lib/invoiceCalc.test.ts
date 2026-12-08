import { describe, expect, it } from 'vitest'

import {
  computeInvoiceTotals,
  computeUnbilledAmount,
  extraQuoteRemaining,
  findIncompleteExtras,
  hourlyAmount,
  parseWonBigInt,
  suggestedPaymentDueDate,
} from './invoiceCalc'

describe('suggestedPaymentDueDate', () => {
  it('uses only an unambiguous date shared by all selected stages', () => {
    expect(suggestedPaymentDueDate([])).toBe('')
    expect(suggestedPaymentDueDate(['2026-12-18'])).toBe('2026-12-18')
    expect(suggestedPaymentDueDate(['2026-12-18', '2026-12-18'])).toBe('2026-12-18')
    expect(suggestedPaymentDueDate(['2026-12-18', null])).toBe('')
    expect(suggestedPaymentDueDate(['2026-12-18', '2026-12-20'])).toBe('')
  })
})

describe('parseWonBigInt & hourlyAmount', () => {
  it('parses integer and decimal Won strings via BigInt', () => {
    expect(parseWonBigInt('1000000')).toBe(1000000n)
    expect(parseWonBigInt('12345678901234567890.00')).toBe(12345678901234567890n)
    expect(parseWonBigInt('')).toBe(0n)
    expect(parseWonBigInt(null)).toBe(0n)
  })

  it('rounds hourly amount half-up cleanly', () => {
    expect(hourlyAmount('2.5', '50001')).toBe(125003n)
    expect(hourlyAmount('2.5', '50000')).toBe(125000n)
  })
})

describe('computeInvoiceTotals', () => {
  it('sums large KRW BigInt totals accurately and detects negative total', () => {
    const ok = computeInvoiceTotals(
      ['9007199254740993'],
      [{ hours: '2.0', hourly_rate: '50000' }],
      ['100000'],
      '10000',
      '3300',
    )
    expect(ok.subtotal).toBe(9007199254940993n)
    expect(ok.adjustment).toBe(6700n)
    expect(ok.total).toBe(9007199254947693n)

    const neg = computeInvoiceTotals(['10000'], [], [], '0', '15000')
    expect(neg.total).toBe(-5000n)
    expect(neg.total < 0n).toBe(true)
  })
})

describe('extraQuoteRemaining & findIncompleteExtras', () => {
  it('computes remaining unbilled amount for extra quotes', () => {
    expect(extraQuoteRemaining({ amount: '300000', billed_amount: '100000', drafted_amount: '50000' })).toEqual({
      total: 300000n,
      billed: 100000n,
      drafted: 50000n,
      remaining: 200000n,
    })
    expect(extraQuoteRemaining({ amount: '300000', billed_amount: '350000', drafted_amount: '0' }).remaining).toBe(0n)
    expect(extraQuoteRemaining({ amount: '150000' })).toEqual({
      total: 150000n,
      billed: 0n,
      drafted: 0n,
      remaining: 150000n,
    })
  })

  it('flags extra rows where only description or only amount is filled', () => {
    const rows = [
      { description: '', amount: '' },
      { description: '배너 추가', amount: '' },
      { description: '   ', amount: '50000' },
      { description: '로고 수정', amount: '100000' },
    ]
    expect(findIncompleteExtras(rows)).toEqual([
      { description: '배너 추가', amount: '' },
      { description: '   ', amount: '50000' },
    ])
  })
})

describe('computeUnbilledAmount', () => {
  it('excludes cancelled invoices and computes large BigInt remainder', () => {
    const remaining = computeUnbilledAmount('9007199254740995.00', [
      { status: 'issued', total: '9007199254740990.00' },
      { status: 'cancelled', total: '500000.00' },
      { status: 'draft', total: '2.00' },
    ])
    expect(remaining).toBe(3n)
  })
})
