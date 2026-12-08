import { describe, expect, it } from 'vitest'

import { calendarColors } from './calendarColors'

describe('calendarColors', () => {
  it('assigns stable distinct colors to projects even when their hashes collide', () => {
    const ids = ['project-a', 'project-b', 'project-c', 'project-d', 'project-e', 'project-f', 'project-g']
    const colors = calendarColors(ids)
    expect(new Set(colors.values()).size).toBe(ids.length)
    expect(calendarColors([...ids].reverse())).toEqual(colors)
    expect(calendarColors([...ids, ids[0]!])).toEqual(colors)
  })

  it('keeps white text readable on every project color', () => {
    const colors = calendarColors(['a', 'b', 'c', 'd', 'e', 'f', 'g'])
    for (const color of colors.values()) {
      const rgb = color.match(/[0-9a-f]{2}/gi)!.map((part) => parseInt(part, 16) / 255)
      const linear = rgb.map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      const luminance = 0.2126 * linear[0]! + 0.7152 * linear[1]! + 0.0722 * linear[2]!
      expect(1.05 / (luminance + 0.05)).toBeGreaterThanOrEqual(4.5)
    }
  })
})
