import { describe, expect, it } from 'vitest'

import { compressShots, parseShotNumbers } from './shots'

describe('parseShotNumbers', () => {
  it('reads plain numbers, file names and ranges', () => {
    expect(parseShotNumbers('3, 17 22\n45')).toEqual([3, 17, 22, 45])
    expect(parseShotNumbers('IMG_0234.jpg, DSC01234.ARW')).toEqual([234, 1234])
    expect(parseShotNumbers('IMG_0010 ~ IMG_0012, 11')).toEqual([10, 11, 12])
    expect(parseShotNumbers('12-10')).toEqual([10, 11, 12])
  })

  it('ignores words without numbers', () => {
    expect(parseShotNumbers('사진 5번, 7번 마음에 들어요')).toEqual([5, 7])
    expect(parseShotNumbers('전부 좋아요')).toEqual([])
  })
})

describe('compressShots', () => {
  it('joins consecutive numbers into ranges', () => {
    expect(compressShots([8, 1, 2, 3, 5, 7])).toBe('1-3, 5, 7-8')
    expect(compressShots([])).toBe('')
  })
})
