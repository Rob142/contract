import type { ProfileService } from '../api/clientService'

function wholeWon(price: string | null) {
  const whole = price?.match(/^(\d+)(?:\.0+)?$/)?.[1]
  return whole === undefined ? null : BigInt(whole)
}

export function estimateServices(services: readonly ProfileService[], vat: string) {
  let listed = 0n
  let unpriced = 0
  for (const service of services) {
    const price = wholeWon(service.price)
    if (price === null) unpriced += 1
    else listed += price
  }
  if (services.length === 0 || unpriced === services.length) return null
  if (vat !== 'excluded' && vat !== 'included' && vat !== 'not_applicable') return null

  const tax = vat === 'excluded' ? (listed + 5n) / 10n : vat === 'included' ? (listed + 5n) / 11n : 0n
  return {
    net: vat === 'included' ? listed - tax : listed,
    tax,
    total: vat === 'excluded' ? listed + tax : listed,
    unpriced,
  }
}
