// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meKey, useSessionRevision, type User } from '../api/auth'
import { actionQueueKey, clientServiceKey, type InquiryAction } from '../api/clientService'
import type { ActionQueueItem } from '../api/dealEngine'
import { keys as projectKeys } from '../api/projects'
import type { Todo, UpcomingTask } from '../lib/actionSummary'
import { getTabWorkspace, setTabWorkspace } from '../lib/workspaceContext'
import { ClientHome } from '../pages/ClientServicePage'
import { AppLayout } from './AppLayout'
import { SettingsPage } from '../pages/SettingsPage'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

const DEMO_USER: User = {
  id: 'u-1',
  name: '김서연',
  email: 'seoyeon@studio.kr',
  job_type: 'design',
  preferred_mode: 'freelancer',
  default_llm_mode: 'commercial',
  email_verified: true,
  has_commercial_llm_api_key: false,
  has_local_llm_api_key: false,
  issuer_name: null,
  issuer_display_name: null,
  issuer_contact: null,
  bank_name: null,
  bank_account: null,
  profile_urls: [],
  has_resident_number: false,
}

describe('Step 1 Self-Contained Sidebar, Mobile Bottom Tabs & Settings Theme', () => {
  it('renders 2-tab role switcher, sidebar profile card, notification bell, and hides client workspace select in freelancer mode', () => {
    const qc = makeQc()
    qc.setQueryData(['client-service', '/workspaces'], [{ id: 'ws-1', name: '모드 스튜디오', role: 'owner' }])
    qc.setQueryData(['client-service', '/inbox'], [])
    qc.setQueryData(['client-service', '/inquiry-actions'], [
      { side: 'freelancer', quote_id: 'q-1', title: '브랜드 리뉴얼', quote_seq: 1, counterparty_name: '모드', next_action: '응답 대기', view_url: '/client-requests' },
    ])
    qc.setQueryData(actionQueueKey, [])
    qc.setQueryData(projectKeys.dashboard, {
      todos: [
        { kind: 'task_due', project_id: 'p-1', project_name: '웹 리뉴얼', title: '시안 전달', due_date: '2026-12-06', overdue: true },
      ],
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <Routes>
            <Route element={<AppLayout user={DEMO_USER} />}>
              <Route path="/dashboard" element={<div>대시보드 본문</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('프리랜서')
    expect(html).toContain('클라이언트')
    expect(html).toContain('알림 2건')
    expect(html).not.toContain('내 차례')
    expect(html).not.toContain('fh-ws-select')
    expect(html).toContain('fh-profile-card')
    expect(html).toContain('seoyeon@studio.kr')
    expect(html).toContain('fh-bottom-tabs is-5')
  })

  it('shows conditional client workspace selector and 4-tab mobile bar in client mode', () => {
    const qc = makeQc()
    qc.setQueryData(['client-service', '/workspaces'], [{ id: 'ws-1', name: '모드 스튜디오', role: 'owner' }])
    qc.setQueryData(['client-service', '/inbox'], [])
    qc.setQueryData(['client-service', '/inquiry-actions'], [])
    qc.setQueryData(actionQueueKey, [])
    qc.setQueryData(projectKeys.dashboard, { todos: [] })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/client/experts?workspace=ws-1']}>
          <Routes>
            <Route element={<AppLayout user={DEMO_USER} />}>
              <Route path="/client/:section" element={<div>전문가 찾기 본문</div>} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('fh-ws-select')
    expect(html).toContain('모드 스튜디오')
    expect(html).toContain('fh-bottom-tabs is-4')
    expect(html).toContain('전문가 찾기')
  })

  it('renders 라이트/다크 theme selector inside SettingsPage', () => {
    const qc = makeQc()
    qc.setQueryData(['llm', 'status'], { active_model: null, models: [] })
    qc.setQueryData(['auth', 'email-verification'], { verified: true })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/settings']}>
          <Routes>
            <Route element={<AppLayout user={DEMO_USER} />}>
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('화면 테마')
    expect(html).toContain('라이트')
    expect(html).toContain('다크')
  })
})


const dueTask: UpcomingTask = {
  task_id: 'task-1', project_id: 'p-1', project_name: '웹 리뉴얼',
  title: '시안 전달', due_date: '2026-12-07',
}
const dueNotice: Todo = {
  kind: 'task_due', title: '마감 임박 · 시안 전달', detail: dueTask.project_name,
  target: 'project', target_id: dueTask.project_id, tone: 'warning', due_date: dueTask.due_date,
}

function quote(side: InquiryAction['side'], id: string, title: string): InquiryAction {
  return {
    side, title, inquiry_id: `i-${id}`, quote_id: id, quote_seq: 2, workspace_id: 'ws-1',
    preparation_state: 'ready', counterparty_name: '모드', next_action: '견적 확인',
    view_url: side === 'freelancer' ? '/client-requests' : `/client/inquiries?quote=${id}`,
  }
}

function CurrentPath() {
  const location = useLocation()
  return <output>{location.pathname + location.search}</output>
}

function SessionRoutes() {
  const revision = useSessionRevision()
  return (
    <Routes key={revision}>
      <Route element={<AppLayout user={DEMO_USER} />}>
        <Route path="/client" element={<ClientHome />} />
        <Route path="*" element={<p>현재 화면</p>} />
      </Route>
      <Route path="/login" element={<p>로그인 화면</p>} />
    </Routes>
  )
}

describe('공통 셸 메뉴와 이동', () => {
  let root: Root
  let host: HTMLDivElement
  let qc: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json([])))
    notifyManager.setScheduler(queueMicrotask)
    qc = makeQc()
    qc.setQueryData(meKey, DEMO_USER)
    qc.setQueryData(clientServiceKey('/workspaces'), [{ id: 'ws-1', name: '모드 스튜디오', role: 'owner' }])
    qc.setQueryData(clientServiceKey('/inbox'), [])
    qc.setQueryData(clientServiceKey('/inquiry-actions'), [])
    qc.setQueryData(actionQueueKey, [])
    qc.setQueryData(projectKeys.dashboard, { todos: [], upcoming: [] })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    qc.clear()
    localStorage.clear()
    sessionStorage.clear()
    vi.unstubAllGlobals()
    notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  })

  function render(path: string) {
    return act(async () => root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <CurrentPath />
          <SessionRoutes />
        </MemoryRouter>
      </QueryClientProvider>,
    ))
  }

  function get<T extends HTMLElement = HTMLElement>(selector: string) {
    const element = host.querySelector<T>(selector)
    if (!element) throw new Error(`요소를 찾지 못했어요. ${selector}`)
    return element
  }

  function click(element: HTMLElement) {
    return act(async () => element.click())
  }

  function press(key: string) {
    return act(async () => document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
  }

  function bell() {
    return get('.fh-sidebar button[aria-label^="알림"]')
  }

  function notificationLinks() {
    return [...host.querySelectorAll<HTMLAnchorElement>('[aria-label="알림 목록"] a[role="menuitem"]')]
  }

  it.each(['.fh-profile-card', '.fh-mobile-avatar-btn'])('%s에서 로그아웃 실패 후 같은 화면에서 다시 시도한다', async (selector) => {
    let finishRetry: (response: Response) => void = () => {}
    const retry = new Promise<Response>((resolve) => { finishRetry = resolve })
    const logoutResponses = [Promise.resolve(Response.json({}, { status: 401 })), retry]
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/auth/logout') return logoutResponses.shift() ?? Response.error()
      return Response.json([])
    })
    vi.stubGlobal('fetch', fetchMock)
    setTabWorkspace(DEMO_USER.id, 'ws-1')

    await render('/projects')
    const trigger = get(selector)
    await click(trigger)
    const menu = get('[aria-label="프로필 및 설정"]')
    const logout = get<HTMLButtonElement>('[role="menu"] button[role="menuitem"]')
    await press('End')
    expect(document.activeElement).toBe(logout)
    await click(logout)
    expect(get('output').textContent).toBe('/projects')
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(getTabWorkspace(DEMO_USER.id)).toBe('ws-1')
    expect(qc.getQueryData(meKey)).toEqual(DEMO_USER)
    expect(menu.querySelector('[role="alert"]')?.textContent).toBe('로그아웃하지 못했어요.')
    expect(logout.textContent).toBe('다시 시도')
    expect(document.activeElement).toBe(logout)

    await click(logout)
    expect(logout.getAttribute('aria-disabled')).toBe('true')
    expect(get('output').textContent).toBe('/projects')
    await act(async () => finishRetry(new Response(null, { status: 204 })))
    expect(get('output').textContent).toBe('/login')
    expect(getTabWorkspace(DEMO_USER.id)).toBeNull()
    expect(fetchMock.mock.calls.filter(([path]) => path === '/api/v1/auth/logout')).toHaveLength(2)
  })

  it.each([
    { side: 'freelancer', path: '/dashboard', badgePath: '/client-requests' },
    { side: 'client', path: '/client/inquiries', badgePath: '/client/inquiries?workspace=ws-1' },
  ] as const)('$side 알림과 메뉴 배지는 현재 역할의 견적을 한 번씩 센다', async ({ side, path, badgePath }) => {
    const otherSide = side === 'freelancer' ? 'client' : 'freelancer'
    const queueQuote: ActionQueueItem = {
      key: 'quote-review', side, category: 'inquiry_preparation', priority: 90,
      project_id: null, project_name: '브랜드', counterparty_name: '모드',
      title: '견적 다시 확인 · v2', detail: '견적을 확인해 주세요.', target_id: 'q-1',
      version_ref: 'v2', required_action: '견적 확인', is_overdue: false,
      href: quote(side, 'q-1', '').view_url,
    }
    qc.setQueryData(actionQueueKey, [queueQuote, { ...queueQuote, key: 'other', side: otherSide, title: '다른 역할의 견적', target_id: 'other' }])
    qc.setQueryData(clientServiceKey('/inquiry-actions'), [
      quote(side, 'q-1', '중복 견적'), quote(side, 'q-2', '새 견적 확인 · v2'),
      quote(otherSide, 'q-3', '다른 역할의 의뢰'),
    ])
    qc.setQueryData(projectKeys.dashboard, { todos: [dueNotice], upcoming: [dueTask] })

    await render(path)
    expect(bell().getAttribute('aria-label')).toBe(side === 'freelancer' ? '알림 3건' : '알림 2건')
    expect(get(`.fh-side-nav a[href="${badgePath}"] .fh-side-badge`).textContent).toBe('2')
    await click(bell())
    expect(notificationLinks().map((link) => link.querySelector('strong')?.textContent)).toEqual([
      '새 견적 확인', '견적 다시 확인',
      ...(side === 'freelancer' ? [dueNotice.title] : []),
    ])
    if (side === 'freelancer') {
      await click(get('a[href="/projects/p-1?tab=schedule&task=task-1"]'))
      expect(get('output').textContent).toBe('/projects/p-1?tab=schedule&task=task-1')
    }
  })

  it('견적과 할 일을 합해 8건까지 표시하고 전체 보기로 다음 알림을 연다', async () => {
    qc.setQueryData(clientServiceKey('/inquiry-actions'), Array.from({ length: 8 }, (_, index) =>
      quote('freelancer', `q-${index}`, `의뢰 ${index + 1}`),
    ))
    qc.setQueryData(projectKeys.dashboard, { todos: [dueNotice], upcoming: [dueTask] })
    await render('/dashboard')
    await click(bell())
    expect(notificationLinks()).toHaveLength(8)
    await press('End')
    const expand = get('button[role="menuitem"]')
    expect(document.activeElement).toBe(expand)
    expect(expand.textContent).toBe('전체 보기')
    await click(expand)
    expect(notificationLinks()).toHaveLength(9)
    expect(document.activeElement?.textContent).toContain(dueNotice.title)
    await press('Escape')
    expect(document.activeElement).toBe(bell())
    await click(bell())
    expect(notificationLinks()).toHaveLength(8)
  })

  it('기존 공간이 있어도 사이드바에서 새 의뢰 공간 만들기 화면을 연다', async () => {
    await render('/client/experts?workspace=ws-1')
    const select = get<HTMLSelectElement>('.fh-ws-select')
    expect(select.value).toBe('ws-1')
    await act(async () => {
      select.value = '__new__'
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(get('output').textContent).toBe('/client?new=1')
    expect(get('main form').textContent).toContain('만들고 전문가 찾기')
  })

  it('모바일 더보기에서 받은 의뢰 배지와 포트폴리오 링크를 보고 의뢰 화면을 연다', async () => {
    qc.setQueryData(clientServiceKey('/inquiry-actions'), [quote('freelancer', 'q-1', '새 의뢰')])
    await render('/dashboard')
    const more = get('.fh-bottom-tabs button')
    expect(more.getAttribute('aria-label')).toContain('받은 의뢰 1건')
    await click(more)
    const request = get('.fh-bottom-tabs a[href="/client-requests"]')
    expect(request.textContent).toContain('받은 의뢰1건')
    expect(get('.fh-bottom-tabs a[href="/portfolio"]').textContent).toBe('포트폴리오·프로필')
    await click(request)
    expect(get('output').textContent).toBe('/client-requests')
    expect(more.classList.contains('active')).toBe(true)
    expect(more.getAttribute('aria-current')).toBe('page')
    expect(more.getAttribute('aria-expanded')).toBe('false')
  })

  it.each([
    ['/settlement', '/invoices', 'a[href="/invoices"]'],
    ['/client/projects/p-1', '/client/dashboard?workspace=ws-1', 'a[href="/client/dashboard?workspace=ws-1"]'],
    ['/client-profile', '/portfolio', 'button'],
    ['/portfolio', '/portfolio', 'button'],
  ])('%s에서 데스크톱과 모바일의 활성 항목에 aria-current가 붙는다', async (path, desktopHref, mobileSelector) => {
    await render(path)
    for (const item of [get(`.fh-side-nav a[href="${desktopHref}"]`), get(`.fh-bottom-tabs ${mobileSelector}`)]) {
      expect(item.classList.contains('active')).toBe(true)
      expect(item.getAttribute('aria-current')).toBe('page')
    }
    expect(host.querySelectorAll('.fh-side-nav [aria-current="page"]')).toHaveLength(1)
    expect(host.querySelectorAll('.fh-bottom-tabs [aria-current="page"]')).toHaveLength(1)
  })

  it.each([
    ['.fh-sidebar button[aria-label^="알림"]', '알림 목록'],
    ['.fh-mobile-header button[aria-label^="알림"]', '알림 목록'],
    ['.fh-profile-card', '프로필 및 설정'],
    ['.fh-mobile-avatar-btn', '프로필 및 설정'],
  ])('%s에서 키로 메뉴 항목을 탐색하고 Escape로 버튼에 돌아온다', async (selector, label) => {
    qc.setQueryData(clientServiceKey('/inquiry-actions'), [
      quote('freelancer', 'q-1', '첫 번째 의뢰'), quote('freelancer', 'q-2', '두 번째 의뢰'), quote('freelancer', 'q-3', '세 번째 의뢰'),
    ])
    await render('/dashboard')
    const trigger = get(selector)
    await click(trigger)
    const items = Array.from(get(`[role="menu"][aria-label="${label}"]`).querySelectorAll('[role="menuitem"]'))
    expect(document.activeElement).toBe(items[0])
    await press('ArrowDown')
    expect(document.activeElement).toBe(items[1])
    await press('End')
    expect(document.activeElement).toBe(items.at(-1))
    await press('ArrowDown')
    expect(document.activeElement).toBe(items[0])
    await press('ArrowUp')
    expect(document.activeElement).toBe(items.at(-1))
    await press('Home')
    expect(document.activeElement).toBe(items[0])
    await press('Escape')
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(trigger)
  })

  it.each([
    ['/dashboard', 'Free 체험', '/plans'],
    ['/client/experts?workspace=ws-1', 'Client Free 체험', '/plans?workspace=ws-1'],
  ])('첫 방문 %s에서 모바일 프로필 메뉴에 기본 체험 플랜과 요금제 링크를 제공한다', async (path, plan, destination) => {
    await render(path)
    const trigger = get('.fh-mobile-avatar-btn')
    expect(trigger.getAttribute('aria-label')).toContain(plan)
    await click(trigger)
    const link = get<HTMLAnchorElement>('[role="menu"][aria-label="프로필 및 설정"] a[href^="/plans"]')
    expect(link.textContent).toContain(plan)
    expect(link.getAttribute('href')).toBe(destination)
    await press('ArrowDown')
    await press('ArrowDown')
    expect(document.activeElement).toBe(link)
    await press('Escape')
    expect(document.activeElement).toBe(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    await click(trigger)
    await click(get('[role="menu"][aria-label="프로필 및 설정"] a[href^="/plans"]'))
    expect(host.querySelector('output')?.textContent).toBe(destination)
  })

  it('알림이 없어도 메뉴를 열고 Escape로 알림 버튼에 돌아온다', async () => {
    await render('/dashboard')
    await click(bell())
    const menu = get('[aria-label="알림 목록"]')
    expect(menu.textContent).toContain('지금 확인할 알림이 없어요.')
    expect(document.activeElement).toBe(menu)
    await press('Escape')
    expect(document.activeElement).toBe(bell())
  })
})
