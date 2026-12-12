/** Accept the compact format commonly typed on numeric keyboards. */
export function normalizeDateInput(value: string): string {
  return /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6)}` : value
}

export function isValidDateInput(value: string): boolean {
  const normalized = normalizeDateInput(value)
  if (!/^\d{4}-\d{2}-\d{2}$/.test(normalized) || normalized.startsWith('0000')) return false
  const date = new Date(`${normalized}T00:00:00Z`)
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === normalized
}
