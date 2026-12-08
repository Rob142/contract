// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meKey, sessionStorageKey, syncSessionAcrossTabs, useMe, useSessionRevision } from '../api/auth'
import { clientServiceKey } from '../api/clientService'
import { GuestOnly, RequireAuth } from '../components/RouteGuards'
import { ClientHome, newClientWorkspacePath } from './ClientServicePage'
import { LoginPage } from './LoginPage'
import { RegisterPage } from './RegisterPage'
import { VerifyEmailPage } from './VerifyEmailPage'

vi.mock('../components/AppLayout', async () => {
  const { Outlet } = await import('react-router')
  return { AppLayout: Outlet }
})

describe('인증과 의뢰 공간 경로', () => {
  let root: Root
  let host: HTMLDivElement
  let qc: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    notifyManager.setScheduler(queueMicrotask)
    qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    qc.clear()
    sessionStorage.clear()
    localStorage.clear()
    vi.unstubAllGlobals()
    notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  })

  function LocationDisplay() {
    const location = useLocation()
    return <output>{location.pathname + location.search + location.hash}</output>
  }

  function SessionRoutes({ children }: { children: ReactNode }) {
    return <Routes key={useSessionRevision()}>{children}</Routes>
  }

  function render(path: string, routes: ReactNode) {
    return act(async () => root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <LocationDisplay />
          <SessionRoutes>{routes}</SessionRoutes>
        </MemoryRouter>
      </QueryClientProvider>,
    ))
  }

  function typeText(selector: string, value: string) {
    const input = host.querySelector<HTMLInputElement>(selector)
    if (!input) throw new Error(`입력란을 찾지 못했어요. ${selector}`)
    return act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  function button(text: string) {
    const control = [...host.querySelectorAll('button')].find((item) => item.textContent === text)
    if (!control) throw new Error(`버튼을 찾지 못했어요. ${text}`)
    return control
  }

  it('로그인 후 쿼리와 해시가 포함된 원래 주소를 연다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (path) => path === '/api/v1/auth/login'
      ? Response.json({ id: 'u', preferred_mode: 'freelancer' })
      : Response.json({}, { status: 401 }))
    vi.stubGlobal('fetch', fetchMock)
    await render('/settings?source=notice#ai', <>
      <Route element={<RequireAuth />}><Route path="/settings" element={<p>설정 본문</p>} /></Route>
      <Route element={<GuestOnly />}><Route path="/login" element={<LoginPage />} /></Route>
    </>)
    expect(host.querySelector('output')?.textContent).toBe('/login?next=%2Fsettings%3Fsource%3Dnotice%23ai')
    await typeText('input[type="email"]', 'u@example.test')
    await typeText('input[type="password"]', 'example-password')
    await act(async () => button('로그인').click())
    expect(host.querySelector('output')?.textContent).toBe('/settings?source=notice#ai')
    expect(host.textContent).toContain('설정 본문')
  })

  it.each(['//elsewhere.test/#ai', '/\\elsewhere.test', '/\t/elsewhere.test'])('외부 복귀 주소 %s는 시작 역할의 경로를 사용한다', async (next) => {
    qc.setQueryData(meKey, { id: 'u', preferred_mode: 'client' })
    await render(`/login?next=${encodeURIComponent(next)}`, <>
      <Route element={<GuestOnly />}><Route path="/login" element={<LoginPage />} /></Route>
      <Route path="/client" element={<p>의뢰 시작</p>} />
    </>)
    expect(host.querySelector('output')?.textContent).toBe('/client')
  })

  it('이미 비로그인 상태인 가입 탭은 다른 탭의 로그아웃에도 작성 내용을 유지한다', async () => {
    qc.setQueryData(meKey, null)
    const stop = syncSessionAcrossTabs(qc)
    try {
      await render('/signup', <Route element={<GuestOnly />}><Route path="/signup" element={<RegisterPage />} /></Route>)
      await typeText('input[type="email"]', 'draft@example.test')
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', { key: sessionStorageKey, newValue: 'test:signed-out' }))
      })
      expect(host.querySelector<HTMLInputElement>('input[type="email"]')?.value).toBe('draft@example.test')
    } finally {
      stop()
    }
  })

  it('이메일 인증을 완료하면 사용 중인 내 계정 정보에도 인증 상태가 반영된다', async () => {
    const email = 'u@example.test'
    let verified = false
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/auth/email-verification/confirm') verified = true
      return Response.json({ id: 'u', email, email_verified: verified })
    }))
    function AccountVerification() {
      const me = useMe()
      return <><p>{me.data?.email_verified ? '내 계정 인증 완료' : '내 계정 미인증'}</p><VerifyEmailPage /></>
    }
    await render('/verify-email?token=valid', <Route path="/verify-email" element={<AccountVerification />} />)
    expect(host.textContent).toContain('내 계정 미인증')
    await act(async () => button('이메일 인증 완료하기').click())
    expect(host.textContent).toContain('이메일 인증을 마쳤어요.')
    expect(host.textContent).toContain('내 계정 인증 완료')
  })

  it('인증 상태 요청 실패 중 제출을 막고 재시도 후 응답에 맞는 토큰 오류를 표시한다', async () => {
    let statusCalls = 0
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/auth/email-verification/status') {
        statusCalls += 1
        return statusCalls === 1
          ? Response.json({}, { status: 500 })
          : Response.json({ email: 'u@example.test', email_verified: false })
      }
      return Response.json({ error: { code: 'invalid_verification_token' } }, { status: 400 })
    })
    vi.stubGlobal('fetch', fetchMock)
    await render('/verify-email?token=wrong', <Route path="/verify-email" element={<VerifyEmailPage />} />)
    expect(button('이메일 인증 완료하기').disabled).toBe(true)
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('이메일 인증 상태를 불러오지 못했어요')
    await act(async () => button('이메일 인증 완료하기').click())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    await act(async () => button('다시 시도').click())
    expect(host.textContent).toContain('u@example.test')
    expect(button('이메일 인증 완료하기').disabled).toBe(false)
    await act(async () => button('이메일 인증 완료하기').click())
    expect(host.querySelector('[role="alert"]')?.textContent).toBe(
      '유효하지 않거나 만료된 인증 코드예요. 새 인증 메일을 요청해 주세요.',
    )
  })

  it('기존 공간이 있어도 새 공간을 만들고 해당 공간의 전문가 화면으로 이동한다', async () => {
    const existing = { id: 'existing', name: '기존 공간', role: 'owner' }
    const created = { id: 'new', name: '새 공간', role: 'owner' }
    qc.setQueryData(meKey, { id: 'u' })
    qc.setQueryData(clientServiceKey('/workspaces'), [existing])
    const fetchMock = vi.fn<typeof fetch>(async (_path, init) => Response.json(
      init?.method === 'POST' ? created : [existing, created],
    ))
    vi.stubGlobal('fetch', fetchMock)
    await render(newClientWorkspacePath, <>
      <Route path="/client" element={<ClientHome />} />
      <Route path="/client/experts" element={<p>전문가 찾기</p>} />
    </>)
    await typeText('input[name="name"]', '새 공간')
    await act(async () => button('만들고 전문가 찾기').click())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/client-service/workspaces', expect.objectContaining({
      method: 'POST', body: JSON.stringify({ name: '새 공간' }),
    }))
    expect(host.querySelector('output')?.textContent).toBe('/client/experts?workspace=new')
    expect(qc.getQueryData(clientServiceKey('/workspaces'))).toEqual([existing, created])
  })
})
