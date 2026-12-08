// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getTabWorkspace, setTabWorkspace } from '../lib/workspaceContext'
import { clearSessionOn401, getSessionRevision, meKey, sessionStorageKey, syncSessionAcrossTabs, useLogin, useLogout, useMe, useRegister } from './auth'
import { ApiError } from './client'
import { sharingKeys } from './sharing'

describe('세션 캐시', () => {
  let qc: QueryClient
  let root: Root
  let host: HTMLDivElement
  const originalUser = { id: 'original' }
  const privateKey = ['projects', 'original']

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    notifyManager.setScheduler(queueMicrotask)
    qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    qc.setQueryData(meKey, originalUser)
    qc.setQueryData(privateKey, ['이전 작업'])
    setTabWorkspace('original', 'private-space')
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

  function Session() {
    const logout = useLogout()
    const login = useLogin()
    const register = useRegister()
    const me = useMe()
    return (
      <>
        <button onClick={() => logout.mutate()}>{logout.error?.message ?? me.data?.id ?? '로그인 없음'}</button>
        <button onClick={() => login.mutate({ email: 'next@example.com', password: 'example-password', remember: false })}>로그인</button>
        <button onClick={() => register.mutate({
          name: '다음 사용자', email: 'next@example.com', password: 'example-password',
          preferred_mode: 'client', agree_terms: true,
        })}>가입</button>
      </>
    )
  }

  function renderSession() {
    return act(async () => root.render(<QueryClientProvider client={qc}><Session /></QueryClientProvider>))
  }

  it('로그아웃 실패는 오류를 표시하고 사용자·캐시·작업 공간을 보존한다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({
      error: { code: 'server_error', message: '로그아웃 실패' },
    }, { status: 500 })))
    await renderSession()
    await act(async () => host.querySelector('button')?.click())
    await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('로그아웃 실패'))
    expect(qc.getQueryData(meKey)).toEqual(originalUser)
    expect(qc.getQueryData(privateKey)).toEqual(['이전 작업'])
    expect(getTabWorkspace('original')).toBe('private-space')
  })

  it('내 계정 조회 401이면 다른 사용자 캐시까지 비운다', async () => {
    qc.removeQueries({ queryKey: meKey })
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
    await renderSession()
    await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('로그인 없음'))
    await vi.waitFor(() => expect(qc.getQueryData(meKey)).toBeNull())
    expect(qc.getQueryData(privateKey)).toBeUndefined()
    expect(getTabWorkspace('original')).toBeNull()
    expect(localStorage.getItem(sessionStorageKey)).toMatch(/:signed-out$/)
  })

  it('게스트의 내 계정 조회 401은 공개 캐시를 보존하고 로그아웃을 알리지 않는다', async () => {
    qc.clear()
    sessionStorage.clear()
    const publicKey = sharingKeys.public('share-token')
    qc.setQueryData(publicKey, '공유 프로젝트')
    const revision = getSessionRevision()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
    await renderSession()
    await vi.waitFor(() => expect(qc.getQueryData(meKey)).toBeNull())
    expect(qc.getQueryData(publicKey)).toBe('공유 프로젝트')
    expect(localStorage.getItem(sessionStorageKey)).toBeNull()
    expect(getSessionRevision()).toBe(revision)
  })

  it('내 계정 조회 401은 작업 공간만 남은 세션도 정리한다', async () => {
    qc.clear()
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })))
    await renderSession()
    await vi.waitFor(() => expect(qc.getQueryData(meKey)).toBeNull())
    expect(getTabWorkspace('original')).toBeNull()
    expect(localStorage.getItem(sessionStorageKey)).toMatch(/:signed-out$/)
  })

  it('공유 화면 탭은 다른 탭의 로그아웃을 받아도 공개 캐시를 보존한다', () => {
    qc.clear()
    sessionStorage.clear()
    const publicKey = sharingKeys.public('share-token')
    qc.setQueryData(publicKey, '공유 프로젝트')
    const revision = getSessionRevision()
    const stop = syncSessionAcrossTabs(qc)
    try {
      window.dispatchEvent(new StorageEvent('storage', { key: sessionStorageKey, newValue: 'test:signed-out' }))
      expect(qc.getQueryData(publicKey)).toBe('공유 프로젝트')
      expect(getSessionRevision()).toBe(revision)
    } finally {
      stop()
    }
  })

  it('로그아웃 성공은 사용자·진행 중 조회·작업 공간을 정리하고 다른 탭에 알린다', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 204 })))
    let finishRequest: (value: string) => void = () => {}
    const pending = qc.fetchQuery({
      queryKey: ['pending'],
      queryFn: () => new Promise<string>((resolve) => { finishRequest = resolve }),
    }).catch((error: unknown) => error)
    await renderSession()
    await act(async () => host.querySelector('button')?.click())
    await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('로그인 없음'))
    finishRequest('이전 사용자 응답')
    await pending
    expect(qc.getQueryData(['pending'])).toBeUndefined()
    expect(qc.getQueryData(privateKey)).toBeUndefined()
    expect(getTabWorkspace('original')).toBeNull()
    expect(localStorage.getItem(sessionStorageKey)).toMatch(/:signed-out$/)
  })

  it.each([['login', 1], ['register', 2]])('%s 성공 후 이전 사용자 캐시를 지운다', async (path, buttonIndex) => {
    const fetchMock = vi.fn(async () => Response.json({ id: 'next' }))
    vi.stubGlobal('fetch', fetchMock)
    await renderSession()
    await act(async () => host.querySelectorAll('button')[buttonIndex]?.click())
    await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('next'))
    expect(fetchMock).toHaveBeenCalledWith(`/api/v1/auth/${path}`, expect.objectContaining({ method: 'POST' }))
    expect(qc.getQueryData(privateKey)).toBeUndefined()
    expect(localStorage.getItem(sessionStorageKey)).toMatch(/:signed-in$/)
  })

  it('다른 탭의 계정 전환은 이전 캐시를 버리고 공유 쿠키로 새 사용자 정보를 확인한다', async () => {
    const stop = syncSessionAcrossTabs(qc)
    try {
      const fetchMock = vi.fn(async () => Response.json({ id: 'other-tab-user' }))
      vi.stubGlobal('fetch', fetchMock)
      await renderSession()
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', { key: sessionStorageKey, newValue: 'test:signed-in' }))
      })
      await vi.waitFor(() => expect(host.querySelector('button')?.textContent).toBe('other-tab-user'))
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/users/me', expect.objectContaining({ method: 'GET' }))
      expect(qc.getQueryData(privateKey)).toBeUndefined()
      expect(getTabWorkspace('original')).toBeNull()
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', { key: sessionStorageKey, newValue: 'test:signed-out' }))
      })
      expect(qc.getQueryData(meKey)).toBeNull()
      expect(localStorage.getItem(sessionStorageKey)).toBeNull()
    } finally {
      stop()
    }
  })

  it('일반 요청의 세션 만료는 캐시를 비우고 로그인 비밀번호 오류는 세션을 유지한다', () => {
    clearSessionOn401(qc, new ApiError(401, 'invalid_credentials', 'wrong password'))
    expect(qc.getQueryData(meKey)).toEqual(originalUser)
    clearSessionOn401(qc, new ApiError(401, 'not_authenticated', 'expired'))
    expect(qc.getQueryData(meKey)).toBeNull()
    expect(qc.getQueryData(privateKey)).toBeUndefined()
  })
})
