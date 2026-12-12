import { expect, it } from 'vitest'
import { isValidDateInput, normalizeDateInput } from './dateInput'

it('8자리와 ISO 날짜를 처리하고 실제 달력 날짜만 허용한다', () => {
  expect(normalizeDateInput('20270101')).toBe('2027-01-01')
  for (const value of ['20270101', '2027-01-01', '2028-02-29']) expect(isValidDateInput(value)).toBe(true)
  for (const value of ['', '202701', '2027-02-29', '2027-02-30', '2027-13-01', '0000-01-01']) expect(isValidDateInput(value)).toBe(false)
})
