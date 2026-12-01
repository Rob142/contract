import { describe, expect, it } from 'vitest'

import { addMonthsYm, currentKstYearMonth, monthLastDay, monthSpan, validateCustomMonthRange } from './settlementPeriod'

describe('settlementPeriod', () => {
  it('computes KST year-month boundaries accurately across UTC cutoffs', () => {
    expect(currentKstYearMonth(new Date('2026-11-30T14:59:59Z'))).toEqual({ year: 2026, month: 11, ym: '2026-11' })
    expect(currentKstYearMonth(new Date('2026-11-30T15:00:00Z'))).toEqual({ year: 2026, month: 12, ym: '2026-12' })
    expect(currentKstYearMonth(new Date('2026-12-31T15:00:00Z'))).toEqual({ year: 2027, month: 1, ym: '2027-01' })
  })

  it('adds months and resolves month last day without timezone shifts', () => {
    expect(addMonthsYm('2026-12', -11)).toBe('2026-01')
    expect(addMonthsYm('2026-01', -1)).toBe('2025-12')
    expect(addMonthsYm('2026-12', 1)).toBe('2027-01')
    expect(monthLastDay('2024-02')).toBe('2024-02-29')
    expect(monthLastDay('2026-11')).toBe('2026-11-30')
    expect(monthLastDay('2026-12')).toBe('2026-12-31')
    expect(monthLastDay('bad')).toBe('')
  })
  it('calculates inclusive month spans accurately', () => {
    expect(monthSpan('2026-01', '2026-01')).toBe(1)
    expect(monthSpan('2026-01', '2026-12')).toBe(12)
    expect(monthSpan('2024-01', '2026-12')).toBe(36)
    expect(monthSpan('2023-12', '2026-12')).toBe(37)
    expect(monthSpan('bad', '2026-12')).toBe(0)
  })

  it('validates custom month range against reversed order and 36-month limit', () => {
    expect(validateCustomMonthRange('2024-01', '2026-12')).toBe('ok')
    expect(validateCustomMonthRange('2023-12', '2026-12')).toBe('too_long')
    expect(validateCustomMonthRange('2026-05', '2026-04')).toBe('order')
    expect(validateCustomMonthRange('', '2026-04')).toBe('order')
  })
})
