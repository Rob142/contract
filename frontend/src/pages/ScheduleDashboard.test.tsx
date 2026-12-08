// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, notifyManager } from '@tanstack/react-query'
import { act, useState, type ReactElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { meKey } from '../api/auth'
import type { Dashboard } from '../api/projects'
import { PersonalCalendar } from '../components/PersonalCalendar'
import { WeeklyScheduleCard } from '../components/WeeklyScheduleCard'
import { onAppToast, type AppToastEvent } from '../lib/toast'
import { DashboardPage } from './DashboardPage'

vi.mock('motion/react', async (importOriginal) => ({
  ...await importOriginal<typeof import('motion/react')>(),
  AnimatePresence: ({ children }: { children: ReactNode }) => children,
}))

const today = '2026-12-06'
const user = { id: 'user', name: '서연', issuer_name: '서연', bank_name: '은행', bank_account: '0101', issuer_email: 'me@example.test' }
const project = { id: 'p1', name: '웹 리뉴얼', status: 'active' }
const task = { task_id: 't1', project_id: 'p1', project_name: project.name, title: '시안 전달', due_date: today }
const personal = {
  id: 'e1', title: '병원 예약', notes: '', is_done: false, scheduled_on: today,
  updated_at: '2026-12-01T10:00:00Z',
}
const dashboard: Dashboard = {
  today, nearest_due_date: null, active_projects: 1, tasks_due_today: 0, tasks_due_this_week: 1, tasks_completed_this_month: 0,
  billed_this_month: '0', received_this_month: '0', outstanding_total: '0', paid_total: '0',
  unpaid_invoice_count: 0, overdue_invoice_count: 0, projects: [], upcoming: [], invoices: [],
  todos: [{
    kind: 'task_due', task_id: task.task_id, task_status: 'doing',
    target: 'project', target_id: 'p1', tone: 'warning', due_date: '2026-12-01',
    title: '마감 지남 · 시안 전달', detail: project.name,
  }],
}
const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>()
const json = (body: unknown, status = 200) => Response.json(body, { status })
let host: HTMLElement
let root: Root
let qc: QueryClient
let toasts: AppToastEvent[]
let unsubscribe: () => void

function defaultRead(path: string) {
  if (path === '/api/v1/dashboard') return json(dashboard)
  if (path.startsWith('/api/v1/projects?')) return json({ items: [project], total: 1 })
  if (path.includes('monthly-income')) return json({ months: [], received_total: '0', billed_total: '0' })
  return json([])
}

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  fetchMock.mockImplementation(async (path) => defaultRead(path))
  notifyManager.setScheduler(queueMicrotask)
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true, value(this: HTMLDialogElement) { this.open = true },
  })
  host = document.body.appendChild(document.createElement('main'))
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(meKey, user)
  toasts = []
  unsubscribe = onAppToast((toast) => toasts.push(toast))
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  qc.clear()
  unsubscribe()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  fetchMock.mockReset()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

async function render(element: ReactElement) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <Routes>
          <Route element={<Outlet context={user} />}>
            <Route index element={element} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function button(name: string, scope: ParentNode = host) {
  const found = [...scope.querySelectorAll('button')].find((node) =>
    (node.getAttribute('aria-label') ?? node.textContent?.trim()) === name,
  )
  if (!found) throw new Error(`버튼 없음: ${name}`)
  return found
}

async function click(name: string, scope?: ParentNode) {
  await act(async () => button(name, scope).click())
}

async function check(assertion: () => void) {
  await vi.waitFor(async () => { await act(async () => {}); assertion() })
}

function undo() {
  const action = toasts.at(-1)?.action
  expect(action?.label).toBe('되돌리기')
  return act(async () => action?.onClick())
}

it('대시보드에서 연체 작업을 완료하고 진행 중으로 되돌리며 409를 알리고 갱신한다', async () => {
  const moves: unknown[] = []
  let dashboardReads = 0
  fetchMock.mockImplementation(async (path, init) => {
    if (path === '/api/v1/dashboard') dashboardReads += 1
    if (path.endsWith('/tasks/t1/move')) {
      moves.push(JSON.parse(String(init?.body)))
      return moves.length === 1 ? json([]) : json({ error: { message: 'conflict' } }, 409)
    }
    return defaultRead(path)
  })
  await render(<DashboardPage />)
  await check(() => expect(host.querySelector('a[href="/projects/p1?tab=schedule&task=t1"]')).not.toBeNull())
  await click('마감 지남 · 시안 전달 완료 처리')
  await check(() => expect(toasts.at(-1)?.action).toBeDefined())
  const readsBeforeUndo = dashboardReads
  await undo()
  await check(() => expect(dashboardReads).toBeGreaterThan(readsBeforeUndo))
  expect(moves).toEqual([{ status: 'done', index: 0 }, { status: 'doing', index: 0 }])
  expect(toasts.at(-1)).toMatchObject({ tone: 'warning', text: expect.stringContaining('작업 완료를 되돌리지 못했어요.') })

  const readsBeforeComplete = dashboardReads
  await click('마감 지남 · 시안 전달 완료 처리')
  await check(() => expect(dashboardReads).toBeGreaterThan(readsBeforeComplete))
  expect(toasts.at(-1)).toMatchObject({ tone: 'warning', text: expect.stringContaining('작업을 완료하지 못했어요.') })
})

it('주간 달력은 작업의 현재 상태를 읽고 진행 중으로 되돌리며, 개인 일정은 최신 버전으로 되돌리기를 요청한다', async () => {
  const taskMoves: unknown[] = []
  const personalWrites: unknown[] = []
  let personalReads = 0
  const completedVersion = '2026-12-06T12:00:00Z'
  fetchMock.mockImplementation(async (path, init) => {
    if (path.endsWith('/projects/p1/tasks')) return json([{ id: 't1', status: 'doing' }])
    if (path.endsWith('/tasks/t1/move')) {
      taskMoves.push(JSON.parse(String(init?.body)))
      return taskMoves.length < 3 ? json([]) : json({}, 503)
    }
    if (path.endsWith('/personal-calendar/e1')) {
      personalWrites.push(JSON.parse(String(init?.body)))
      return personalWrites.length === 1
        ? json({ ...personal, is_done: true, updated_at: completedVersion })
        : json({}, 409)
    }
    if (path.endsWith('/dashboard/calendar?month=2026-12')) return json([task])
    if (path.endsWith('/personal-calendar?month=2026-12')) {
      personalReads += 1
      return json([personal])
    }
    return defaultRead(path)
  })
  await render(<WeeklyScheduleCard today={today} fullOpen={false} onFullOpenChange={() => {}} />)
  await check(() => expect(button('시안 전달 작업 완료 처리')).toBeDefined())
  await click('시안 전달 작업 완료 처리')
  await check(() => expect(toasts.at(-1)?.action).toBeDefined())
  await undo()
  expect(taskMoves).toEqual([{ status: 'done', index: 0 }, { status: 'doing', index: 0 }])
  await click('시안 전달 작업 완료 처리')
  expect(toasts.at(-1)).toMatchObject({ tone: 'warning', text: expect.stringContaining('다시 시도해 주세요.') })

  await click('병원 예약 완료 처리')
  await check(() => expect(toasts.at(-1)?.action).toBeDefined())
  const readsBeforeUndo = personalReads
  await undo()
  await check(() => expect(personalReads).toBeGreaterThan(readsBeforeUndo))
  expect(personalWrites).toEqual([
    expect.objectContaining({ version: personal.updated_at, is_done: true }),
    expect.objectContaining({ version: completedVersion, is_done: false }),
  ])
  expect(toasts.at(-1)?.text).toContain('일정의 완료 상태를 되돌리지 못했어요.')
  await click('병원 예약 완료 처리')
  expect(toasts.at(-1)?.text).toContain('일정의 완료 상태를 바꾸지 못했어요.')
})

it('주간 조회의 대기, 오류와 재시도, 빈 상태를 구분한다', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => { finish = resolve })
  let reads = 0
  fetchMock.mockImplementation(async (path) => {
    if (path.endsWith('/personal-calendar?month=2026-12')) return ++reads === 1 ? pending : json([])
    return defaultRead(path)
  })
  await render(<WeeklyScheduleCard today={today} fullOpen={false} onFullOpenChange={() => {}} />)
  expect(host.textContent).toContain('일정을 불러오는 중이에요.')
  expect(host.textContent).not.toContain('선택한 날짜에 일정이 없어요.')
  await act(async () => finish(json({}, 503)))
  await check(() => expect(button('다시 시도')).toBeDefined())
  expect(host.textContent).not.toContain('선택한 날짜에 일정이 없어요.')
  await click('다시 시도')
  await check(() => expect(host.textContent).toContain('선택한 날짜에 일정이 없어요.'))
})

it('월간 달력은 작업 마감도 세고, 일정 저장과 삭제를 동시에 요청할 수 없다', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => { finish = resolve })
  const writes: string[] = []
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  fetchMock.mockImplementation(async (path, init) => {
    if (path.endsWith('/dashboard/calendar?month=2026-12')) return json([task])
    if (path.endsWith('/personal-calendar?month=2026-12')) return json([personal])
    if (path.endsWith('/personal-calendar/e1')) {
      writes.push(init?.method ?? '')
      return pending
    }
    return defaultRead(path)
  })
  await render(<PersonalCalendar today="2026-11-27" initialDate={today} />)
  await check(() => expect(host.textContent).toContain('이 달의 일정 2건'))
  expect(host.textContent).toContain('2026년 12월')

  const filter = host.querySelector<HTMLSelectElement>('select[aria-label="일정 보기"]')!
  filter.value = 'p1'
  await act(async () => filter.dispatchEvent(new Event('change', { bubbles: true })))
  expect(host.textContent).toContain('이 달의 일정 1건')
  expect(host.textContent).not.toContain('이 달에 표시할 일정이 없어요.')
  filter.value = 'all'
  await act(async () => filter.dispatchEvent(new Event('change', { bubbles: true })))

  await click('병원 예약 · 개인 일정 · 2026-12-06까지 · 할 일')
  const title = host.querySelector<HTMLInputElement>('input[name=title]')!
  expect(title.maxLength).toBe(200)
  title.value = '   '
  await click('일정 저장')
  expect(host.textContent).toContain('일정 제목을 입력해 주세요.')
  expect(writes).toEqual([])
  title.value = '병원 예약 변경'

  await click('달력에서 삭제')
  expect(writes).toEqual([])
  await click('달력에서 삭제')
  expect(confirm).toHaveBeenCalledTimes(2)
  expect(button('일정 저장').disabled).toBe(true)
  await click('일정 저장')
  expect(writes).toEqual(['DELETE'])
  await act(async () => finish(new Response(null, { status: 204 })))
  await check(() => expect(host.querySelector('dialog')).toBeNull())
})

it('응답 대기 탭은 조회가 끝나기 전이나 오류가 있을 때 빈 목록으로 표시하지 않는다', async () => {
  let finish!: (response: Response) => void
  const pending = new Promise<Response>((resolve) => { finish = resolve })
  let reads = 0
  fetchMock.mockImplementation(async (path) => {
    if (path.endsWith('/client-service/inbox')) return ++reads === 1 ? pending : json([])
    return defaultRead(path)
  })
  await render(<DashboardPage />)
  await check(() => expect(button('상대방 대기 (0)')).toBeDefined())
  await click('상대방 대기 (0)')
  await check(() => expect(host.textContent).toContain('할 일을 불러오는 중이에요.'))
  expect(host.textContent).not.toContain('상대방 응답을 기다리는 요청이 없어요.')
  await act(async () => finish(json({}, 503)))
  await check(() => expect(button('다시 시도')).toBeDefined())
  expect(host.textContent).not.toContain('상대방 응답을 기다리는 요청이 없어요.')
  await click('다시 시도')
  await check(() => expect(host.textContent).toContain('상대방 응답을 기다리는 요청이 없어요.'))
})

it('주간에서 고른 날짜를 월간 새 일정에도 사용하고 저장한 일정을 가리는 필터를 해제한다', async () => {
  const created = { ...personal, id: 'new', title: '11월 개인 일정', scheduled_on: '2026-11-30' }
  let saved: { title?: string; scheduled_on?: string } | undefined
  fetchMock.mockImplementation(async (path, init) => {
    if (path.endsWith('/personal-calendar') && init?.method === 'POST') {
      saved = JSON.parse(String(init.body))
      return json(created)
    }
    if (path.endsWith('/personal-calendar?month=2026-11')) return json(saved ? [created] : [])
    return defaultRead(path)
  })
  function Calendar() {
    const [fullOpen, setFullOpen] = useState(false)
    return <WeeklyScheduleCard today={today} fullOpen={fullOpen} onFullOpenChange={setFullOpen} />
  }
  await render(<Calendar />)
  await click('11월 30일 (월) 일정 0건')
  await click('전체 캘린더')
  expect(host.textContent).toContain('2026년 11월')
  const month = host.querySelector('dialog')!
  await click('+ 일정', month)
  expect(month.querySelector<HTMLInputElement>('input[name=scheduled_on]')?.value).toBe('2026-11-30')
  const dialogs = month.querySelector('dialog')!
  await click('닫기', dialogs)
  await click('닫기', month)

  await click('작업 마감')
  await check(() => expect(host.querySelector('.weekly-focus-date')?.textContent).toContain('11월 30일'))
  await click('일정 추가')
  const title = host.querySelector<HTMLInputElement>('input[name=title]')!
  title.value = created.title
  await click('일정 저장')
  await check(() => expect(host.querySelector('dialog')).toBeNull())
  expect(saved).toMatchObject({ title: created.title, scheduled_on: created.scheduled_on })
  expect(button('전체').getAttribute('aria-selected')).toBe('true')
  expect(host.textContent).toContain(created.title)
})
