/**
 * 사진 셀렉 번호 읽기·표시.
 * 서버(app/services/photo.py parse_shot_numbers)와 같은 규칙으로 미리보기만 한다. 최종 판단은 서버가 한다.
 */

const RANGE = /^\D*?(\d+)-\D*?(\d+)\D*$/
const MAX_RANGE = 1000

/** "IMG_0234.jpg, 17\n22-25" → [17, 22, 23, 24, 25, 234]. 읽을 수 없으면 빈 배열 */
export function parseShotNumbers(raw: string): number[] {
  const joined = raw.trim().replace(/\s*[-~]\s*/g, '-')
  const numbers = new Set<number>()
  for (const token of joined.split(/[,\s;/]+/)) {
    if (!token) continue
    const range = RANGE.exec(token)
    if (range) {
      let start = Number(range[1])
      let end = Number(range[2])
      if (start > end) [start, end] = [end, start]
      if (end - start + 1 > MAX_RANGE) continue
      for (let n = start; n <= end; n += 1) numbers.add(n)
      continue
    }
    const digits = token.match(/\d+/g)
    if (digits) numbers.add(Number(digits[digits.length - 1]))
  }
  return [...numbers].sort((a, b) => a - b)
}

/** [1, 2, 3, 5, 7, 8] → "1-3, 5, 7-8" */
export function compressShots(numbers: number[]): string {
  const sorted = [...numbers].sort((a, b) => a - b)
  const parts: string[] = []
  let start: number | null = null
  let prev: number | null = null
  const flush = () => {
    if (start === null || prev === null) return
    parts.push(start === prev ? String(start) : `${start}-${prev}`)
  }
  for (const n of sorted) {
    if (prev !== null && n === prev + 1) {
      prev = n
      continue
    }
    flush()
    start = n
    prev = n
  }
  flush()
  return parts.join(', ')
}
