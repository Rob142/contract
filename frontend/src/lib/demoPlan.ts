import { useSyncExternalStore } from 'react'

type PlanName = 'Free' | 'Starter' | 'Pro' | 'Client Free' | 'Business' | 'Business Plus'
export type PlanPeriod = 'month' | 'year'
type Selection = { plan: PlanName; period: PlanPeriod }

export type Plan = {
  name: PlanName
  price: number
  credits: number
  projects: number
  gb: number
  seats?: number
  features: string
}
const personal: [Plan, Plan, Plan] = [
  { name: 'Free', price: 0, credits: 30, projects: 5, gb: 3, features: '템플릿 2개' },
  { name: 'Starter', price: 9900, credits: 200, projects: 20, gb: 30, features: '템플릿 10개' },
  {
    name: 'Pro',
    price: 19900,
    credits: 600,
    projects: Infinity,
    gb: 100,
    features: '템플릿 무제한 · 수익 분석 · 고객 화면 로고와 색상',
  },
]
const company: [Plan, Plan, Plan] = [
  {
    name: 'Client Free',
    price: 0,
    credits: 30,
    projects: 5,
    gb: 3,
    seats: 1,
    features: '외주 기록 · 지급 내역 직접 관리',
  },
  {
    name: 'Business',
    price: 49900,
    credits: 1200,
    projects: Infinity,
    gb: 100,
    seats: 5,
    features: '통합 예산 · 인력 관리 · 역할별 권한',
  },
  {
    name: 'Business Plus',
    price: 99000,
    credits: 3000,
    projects: Infinity,
    gb: 300,
    seats: 15,
    features: '부서별 예산 · 다단계 승인',
  },
]
const changedEvent = 'fh-demo-plan-changed'
const unavailableStorage = new Map<string, string>()

function subscribe(listener: () => void) {
  window.addEventListener(changedEvent, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(changedEvent, listener)
    window.removeEventListener('storage', listener)
  }
}

function readSelection(key: string): string | null {
  try {
    return unavailableStorage.get(key) ?? window.localStorage.getItem(key)
  } catch {
    return unavailableStorage.get(key) ?? null
  }
}

export function planPrice(plan: Plan, period: PlanPeriod) {
  return plan.price * (period === 'year' ? 10 : 1)
}

export function useDemoPlan(userId: string, workspaceId = '') {
  const plans = workspaceId ? company : personal
  const key = 'fh-demo-plan-v1:' + JSON.stringify([userId, workspaceId])
  const raw = useSyncExternalStore(subscribe, () => readSelection(key), () => null)

  let selection: Partial<Selection> | null = null
  try {
    selection = raw === null ? null : JSON.parse(raw) as Partial<Selection> | null
  } catch {
    // Ignore malformed browser data.
  }
  const selectedPlan = plans.find((plan) => plan.name !== 'Business Plus' && plan.name === selection?.plan)
  const period: PlanPeriod = selectedPlan?.price && selection?.period === 'year' ? 'year' : 'month'

  function selectPlan(plan: Plan, nextPeriod: PlanPeriod) {
    if (!userId || !plans.includes(plan) || plan.name === 'Business Plus') return
    const value = JSON.stringify({ plan: plan.name, period: plan.price ? nextPeriod : 'month' } satisfies Selection)
    try {
      window.localStorage.setItem(key, value)
      unavailableStorage.delete(key)
    } catch {
      unavailableStorage.set(key, value)
    }
    window.dispatchEvent(new Event(changedEvent))
  }

  const plan = selectedPlan ?? plans[0]
  const label = `${plan.name} ${selectedPlan?.price ? '체험 중' : '체험'}`
  return { plans, plan, period, label, selectPlan }
}
