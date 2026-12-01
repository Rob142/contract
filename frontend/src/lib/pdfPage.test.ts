import { describe, expect, it } from 'vitest'

import { clampPage, parsePageParam } from './pdfPage'

describe('parsePageParam', () => {
  it('returns 1 for missing or invalid page query parameters', () => {
    expect(parsePageParam(null)).toBe(1)
    expect(parsePageParam('')).toBe(1)
    expect(parsePageParam('abc')).toBe(1)
    expect(parsePageParam('0')).toBe(1)
    expect(parsePageParam('-3')).toBe(1)
    expect(parsePageParam('1.5')).toBe(1)
    expect(parsePageParam('NaN')).toBe(1)
    expect(parsePageParam('Infinity')).toBe(1)
  })

  it('parses valid positive integer page parameters', () => {
    expect(parsePageParam('4')).toBe(4)
    expect(parsePageParam(' 12 ')).toBe(12)
  })
})

describe('clampPage', () => {
  it('clamps page when totalPages shrinks (e.g. shorter v2 PDF)', () => {
    expect(clampPage(5, 2)).toBe(2)
    expect(clampPage(2, 5)).toBe(2)
  })

  it('handles unloaded totalPages=0 and invalid numbers safely', () => {
    expect(clampPage(3, 0)).toBe(3)
    expect(clampPage(Number.NaN, 0)).toBe(1)
    expect(clampPage(-2, 4)).toBe(1)
    expect(clampPage(2.9, 5)).toBe(2)
  })
})
