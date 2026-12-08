// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { createPath, MemoryRouter, Route, Router, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meKey } from '../api/auth'
import { clientServiceKey, type Invitation, type InvitePreview } from '../api/clientService'
import { loadInviteReceipt, saveInviteReceipt } from '../lib/workspaceContext'
import { ClientProjectView } from './ClientProjectView'
import { ClientInvitePage } from './ClientServicePage'

const token = 'project-review-token-for-test'
const membersPath = '/client/projects/project?workspace=workspace&tab=members'
const deliveriesPath = '/client/projects/project?workspace=workspace&tab=deliveries'
const apiPath = '/api/v1/client-service'
const reviewPath = apiPath + '/projects/project/review-invitations'
const previewPath = apiPath + '/invitations/preview'
const acceptPath = apiPath + '/invitations/accept'
const invitePath = '/client/invite?token=' + token
const membersApiPath = '/projects/project/members'

const pending = (can_review: boolean): InvitePreview => ({
  status: 'pending',
  invite_kind: 'project_review',
  target_workspace_name: '고객 공간',
  target_project_name: '랜딩 페이지',
  email_matches: true,
  requires_email_verification: false,
  selection_required: false,
  granted_permissions: { can_comment: true, can_review, can_terms: false, can_finance: false },
  preview_revision: 'review-revision',
  eligible_workspaces: [],
})

const receipt: InvitePreview = {
  status: 'already_accepted',
  invite_kind: 'project_review',
  workspace_id: 'workspace',
  project_id: 'project',
  email_matches: true,
  requires_email_verification: false,
}

let host: HTMLDivElement
let root: Root
let qc: QueryClient
const fetchMock = vi.fn<typeof fetch>()
const clipboard = vi.fn<Clipboard['writeText']>()
const unavailable = () => Response.json({ error: { code: 'not_found', message: 'invitation not found' } }, { status: 404 })

function LocationProbe() {
  const { pathname, search } = useLocation()
  return <output data-location={pathname + search} />
}

async function render(path: string, page: ReactNode) {
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[path]}>
          <Routes>
            <Route path={path.split('?')[0]} element={page} />
            <Route path="*" element={null} />
          </Routes>
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
}

async function check(assertion: () => void) {
  await vi.waitFor(async () => { await act(async () => {}); assertion() })
}

function button(label: string, within: ParentNode = host) {
  const element = [...within.querySelectorAll('button')].find((candidate) => candidate.textContent === label)
  expect(element).toBeDefined()
  return element!
}

function submit(label: string, within?: ParentNode) {
  return act(async () => { button(label, within).click() })
}

function seedProject(can_manage: boolean, workspace_id: string | null = 'workspace') {
  qc.setQueryData(clientServiceKey('/projects/project'), {
    id: 'project', name: '랜딩 페이지', deliveries: [], can_manage, workspace_id,
  })
  qc.setQueryData(clientServiceKey('/projects/project/members'), [])
  qc.setQueryData(clientServiceKey('/workspaces/workspace/members'), [])
  qc.setQueryData(clientServiceKey('/projects/project/professional-records'), { records: [] })
}

beforeEach(() => {
  notifyManager.setScheduler(queueMicrotask)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('navigator', { clipboard: { writeText: clipboard } })
  clipboard.mockResolvedValue(undefined)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(meKey, { id: 'guest', email: 'guest@example.test' })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  qc.clear()
  sessionStorage.clear()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

describe('프로젝트 검수 참여 초대 발급·관리', () => {
  it('검수 참여자 행에 부여된 권한 배지를 표시한다', async () => {
    seedProject(false)
    qc.setQueryData(clientServiceKey(membersApiPath), [{
      id: 'reviewer', name: '검수 참여자', can_review: true, can_terms: false, can_finance: false, approver: false,
    }])
    await render(membersPath, <ClientProjectView id="project" embedded />)
    const row = [...host.querySelectorAll('.cs-member')].find((member) => member.querySelector('strong')?.textContent === '검수 참여자')
    expect(row).toBeDefined()
    expect([...row!.querySelectorAll('.de-pill')].map((badge) => badge.textContent)).toEqual(['검수'])
  })

  it('선택한 팀원의 기존 권한을 불러오고 금액 열람만 바꿔도 검수·합의 권한을 유지한다', async () => {
    seedProject(true)
    qc.setQueryData(clientServiceKey('/workspaces/workspace/members'), [
      { id: 'new', name: '새 팀원', role: 'member' },
      { id: 'reviewer', name: '검수 참여자', role: 'member' },
    ])
    qc.setQueryData(clientServiceKey(membersApiPath), [{
      id: 'reviewer', name: '검수 참여자', can_review: true, can_terms: true, can_finance: false, approver: false,
    }])
    fetchMock.mockImplementation(async (url, request) => {
      if (url === apiPath + membersApiPath && request?.method === 'POST') return Response.json({ ok: true })
      return Response.json(qc.getQueryData(clientServiceKey(String(url).slice(apiPath.length))) ?? [])
    })
    await render(membersPath, <ClientProjectView id="project" embedded />)
    const form = host.querySelector<HTMLFormElement>('form[aria-label="참여자 추가·권한 변경"]')!
    const team = form.querySelector<HTMLSelectElement>('select[name="user_id"]')!
    const permission = (name: string) => form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!
    expect(permission('can_review').checked).toBe(false)
    await act(async () => {
      team.value = 'reviewer'
      team.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(permission('can_review').checked).toBe(true)
    expect(permission('can_terms').checked).toBe(true)
    expect(permission('can_finance').checked).toBe(false)
    await act(async () => permission('can_finance').click())
    await submit('저장', form)
    expect(fetchMock).toHaveBeenCalledWith(apiPath + membersApiPath, expect.objectContaining({
      method: 'POST',
      body: JSON.stringify({ user_id: 'reviewer', can_review: true, can_terms: true, can_finance: true, approver: false }),
    }))
  })

  it('관리자가 검수 권한을 지정하고 링크를 복사한 뒤 대기 중 초대를 취소한다', async () => {
    seedProject(true)
    const invitation: Invitation = {
      id: 'review-invite', email: 'guest@example.test', role: 'member', invite_kind: 'project_review',
      project_id: 'project', grant_can_review: true, expires_at: '2099-01-01T00:00:00Z',
      used_at: null, revoked_at: null, mail_status: 'not_sent',
    }
    let list: Invitation[] = [{ ...invitation, id: 'expired', expires_at: '2000-01-01T00:00:00Z' }]
    fetchMock.mockImplementation(async (url, request) => {
      if (url === reviewPath && request?.method === 'POST') {
        list = [invitation, ...list]
        return Response.json({ ...invitation, token }, { status: 201 })
      }
      if (url === reviewPath) return Response.json(list)
      if (url === apiPath + '/invitations/review-invite' && request?.method === 'DELETE') {
        list = [{ ...invitation, revoked_at: '2026-12-06T00:00:00Z' }, ...list.slice(1)]
        return Response.json({ ok: true })
      }
      const path = String(url).slice(apiPath.length)
      return Response.json(qc.getQueryData(clientServiceKey(path)) ?? [])
    })
    await render(membersPath, <ClientProjectView id="project" embedded />)
    await check(() => expect(host.textContent).toContain('만료됨'))
    expect(host.textContent).not.toContain('초대 취소')
    const form = host.querySelector<HTMLFormElement>('form[aria-label="프로젝트 검수 참여 초대"]')!
    const email = form.querySelector<HTMLInputElement>('[name="email"]')!
    const scope = form.querySelector<HTMLSelectElement>('[name="can_review"]')!
    expect(scope.value).toBe('false')
    expect([...scope.options].map((option) => option.text)).toEqual(['의견 작성만', '의견 작성 + 납품 검수(승인/수정 요청)'])
    email.value = invitation.email
    scope.value = 'true'
    await submit('검수 참여 초대 링크 만들기', form)
    await check(() => expect(host.textContent).toContain('수락 대기'))
    expect(fetchMock).toHaveBeenCalledWith(reviewPath, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ email: invitation.email, can_review: true }),
    }))
    const shareUrl = window.location.origin + invitePath
    expect(host.querySelector<HTMLInputElement>('input[readonly]')?.value).toBe(shareUrl)
    await submit('링크 복사')
    expect(clipboard).toHaveBeenCalledWith(shareUrl)
    expect(host.textContent).toContain('초대 링크를 복사했습니다.')

    await submit('초대 취소')
    await check(() => expect(host.textContent).toContain('취소됨'))
    expect(fetchMock).toHaveBeenCalledWith(apiPath + '/invitations/review-invite', expect.objectContaining({ method: 'DELETE' }))
    expect(host.textContent).not.toContain('수락 대기')
    expect(host.querySelector('input[readonly]')).toBeNull()
  })

  it.each([[false, 'workspace'], [true, null]] as const)('관리 권한과 연결 공간이 모두 있어야 발급 UI가 표시된다 (%s, %s)', async (manage, workspace) => {
    seedProject(manage, workspace)
    await render(membersPath, <ClientProjectView id="project" embedded />)
    expect(host.textContent).toContain('프로젝트 참여자')
    expect(host.textContent).not.toContain('프로젝트 검수 참여 초대')
    expect(fetchMock.mock.calls.some(([url]) => url === reviewPath)).toBe(false)
  })
})

describe('프로젝트 검수 참여 초대 수락', () => {
  it.each([true, false])('공간 선택 없이 표시된 권한으로 수락하고 결과물·검수로 이동한다 (can_review=%s)', async (canReview) => {
    fetchMock.mockImplementation(async (url) => {
      if (url === previewPath) return Response.json(pending(canReview))
      if (url === acceptPath) return Response.json({
        workspace_id: 'workspace', project_id: 'project', invite_kind: 'project_review',
      })
      return unavailable()
    })
    await render(invitePath, <ClientInvitePage />)
    await check(() => expect(host.querySelector('h1')?.textContent).toBe('고객 공간 · 랜딩 페이지 검수 참여 초대'))
    expect([...host.querySelectorAll('li')].map((item) => item.textContent)).toEqual([
      '의견 작성', ...(canReview ? ['납품 검수'] : []), '조건·비용 합의 불가', '금액·청구 열람 불가', '이 프로젝트에만 접근',
    ])
    expect(host.querySelector('select')).toBeNull()
    expect(host.textContent).not.toMatch(/공간 만들|내 공간 목록 새로고침/)
    expect(fetchMock.mock.calls.some(([url]) => url === apiPath + '/workspaces')).toBe(false)
    await submit('검수 참여 수락')
    await check(() => expect(host.querySelector('output')?.dataset.location).toBe(deliveriesPath))
    expect(loadInviteReceipt('guest')).toMatchObject({ workspaceId: 'workspace', projectId: 'project' })
    expect(fetchMock).toHaveBeenCalledWith(acceptPath, expect.objectContaining({
      method: 'POST', body: JSON.stringify({ token, preview_revision: 'review-revision' }),
    }))
  })

  it('수락 후 이동이 실행되지 않으면 영수증의 결과물·검수 링크를 표시한다', async () => {
    fetchMock.mockResolvedValueOnce(Response.json(pending(true))).mockResolvedValueOnce(Response.json({
      workspace_id: 'workspace', project_id: 'project', invite_kind: 'project_review',
    }))
    const replace = vi.fn()
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <Router
            location={invitePath}
            navigator={{ createHref: (to) => typeof to === 'string' ? to : createPath(to), push: vi.fn(), replace, go: vi.fn() }}
          >
            <ClientInvitePage />
          </Router>
        </QueryClientProvider>,
      )
    })
    await check(() => expect(host.textContent).toContain('검수 참여 수락'))
    await submit('검수 참여 수락')
    await check(() => expect(host.querySelector('h1')?.textContent).toBe('초대 수락을 완료했습니다'))
    expect(replace).toHaveBeenCalledOnce()
    expect(host.querySelector('a')?.getAttribute('href')).toBe(deliveriesPath)
    expect(host.querySelector('form')).toBeNull()
  })

  it('이미 수락한 검수 초대는 서버가 확인한 결과물·검수 링크를 표시한다', async () => {
    fetchMock.mockResolvedValue(Response.json(receipt))
    await render(invitePath, <ClientInvitePage />)
    await check(() => expect(host.textContent).toContain('이미 수락한 초대입니다'))
    expect(host.querySelector('a')?.getAttribute('href')).toBe(deliveriesPath)
    expect(host.querySelector('form')).toBeNull()
  })

  it.each([404, 422])('초대 미리보기 %s에서 기존 영수증을 삭제하고 초대 불가 안내를 표시한다', async (status) => {
    saveInviteReceipt('guest', 'workspace', 'project')
    expect(loadInviteReceipt('guest')).not.toBeNull()
    fetchMock.mockResolvedValueOnce(Response.json({}, { status }))
    await render(invitePath, <ClientInvitePage />)
    await check(() => expect(host.textContent).toContain('이 초대를 열 수 없습니다'))
    expect(host.querySelector('[role="alert"]')?.textContent).toContain('만료·취소되었거나 권한이 회수되었을 수 있습니다')
    expect(loadInviteReceipt('guest')).toBeNull()
    expect([...host.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual(['/client'])
    expect(host.querySelector('form')).toBeNull()
  })

  it.each(['500', '네트워크'])('초대 미리보기 %s 오류에서 영수증을 보존하고 다시 시도할 수 있다', async (failure) => {
    saveInviteReceipt('guest', 'workspace', 'project')
    const savedReceipt = loadInviteReceipt('guest')
    if (failure === '500') {
      fetchMock.mockResolvedValueOnce(Response.json({}, { status: 500 }))
    } else {
      fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    }
    fetchMock.mockResolvedValueOnce(Response.json(receipt))
    await render(invitePath, <ClientInvitePage />)
    await check(() => expect(host.querySelector('[role="alert"]')?.textContent)
      .toBe('일시적인 오류가 발생해 초대 정보를 불러오지 못했습니다.'))
    expect(host.textContent).not.toMatch(/만료·취소|회수/)
    expect(button('다시 시도').disabled).toBe(false)
    expect(loadInviteReceipt('guest')).toEqual(savedReceipt)
    await submit('다시 시도')
    await check(() => expect(host.querySelector('a')?.getAttribute('href')).toBe(deliveriesPath))
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([previewPath, previewPath])
    expect(loadInviteReceipt('guest')).toEqual(savedReceipt)
  })

  it('미리보기 이후 취소된 초대의 수락 404에서 미리보기를 다시 확인하고 이동을 차단한다', async () => {
    fetchMock.mockImplementationOnce(async () => Response.json(pending(true)))
    fetchMock.mockImplementation(async () => unavailable())
    await render(invitePath, <ClientInvitePage />)
    await check(() => expect(host.textContent).toContain('검수 참여 수락'))
    await submit('검수 참여 수락')
    await check(() => expect(host.textContent).toContain('이 초대를 열 수 없습니다'))
    expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([previewPath, acceptPath, previewPath])
    expect(host.querySelector('output')?.dataset.location).toBe(invitePath)
    expect(host.querySelector('form')).toBeNull()
  })
})
