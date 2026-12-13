// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Inquiry } from '../api/clientService'
import type { User } from '../api/auth'
import { AppLayout } from '../components/AppLayout'
import { GuestOnly, RequireAuth } from '../components/RouteGuards'
import { LoginPage } from '../pages/LoginPage'
import { ClientDraftBoard } from '../components/ClientDraftBoard'
import { ClientInvitePage, ClientServicePage } from '../pages/ClientServicePage'
import { ClientProjectView } from '../pages/ClientProjectView'
import { ExpertsView, ProfileEditor } from '../pages/ExpertsView'
import { ExpertProfileDrawer } from '../pages/ExpertProfileDrawer'
import { PortfolioPage } from '../pages/PortfolioPage'
import { ClientSharePage } from '../pages/ClientSharePage'
import { InquiriesView } from '../pages/InquiriesView'
import { PublicPortfolioPage } from '../pages/PublicPortfolioPage'
import { PlansPage } from '../pages/PlansPage'
import { SettingsPage } from '../pages/SettingsPage'

const user = { id: 'client', name: '고객', email: 'client@example.com', email_verified: true, preferred_mode: 'client' }
const workspace = { id: 'ws', name: '작업 공간 A', role: 'owner' }
const date = '2026-12-08T00:00:00Z'
const publicProject = {
  name: '공유 프로젝트', freelancer_name: '작업자', allow_feedback: true, is_archived: false, progress_pct: 0,
  contract: { contract_amount: '0', included_revisions: 2 }, revision: { included: 2, used: 0, remaining: 2 },
  tasks: [{ id: 'task', title: '작업', status: 'todo', deliverables: [], feedback: [] }],
  drafts: [{ id: 'draft', title: '시안', is_image: true, pins: [] }], revision_requests: [],
}
const expert = {
  id: 'expert', name: '전문가 김작업', job_type: 'design', headline: '브랜드 디자인', bio: '', services: ['로고 디자인'],
  price_type: 'quote', portfolio: [],
}
const inquiry = {
  id: 'inquiry', status: 'draft', freelancer_id: 'expert', freelancer_name: '전문가', workspace_id: 'ws',
  payload: { title: '기존 초안', purpose: '목적', scope: '범위', deliverables: '결과물', budget: null, due_date: null, references: '' },
  reference_files: [], messages: [], quotes: [],
}
const fetchMock = vi.fn<typeof fetch>()
let root: Root
let host: HTMLDivElement
let qc: QueryClient

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  notifyManager.setScheduler(queueMicrotask)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  fetchMock.mockResolvedValue(Response.json({}, { status: 404 }))
})
afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  qc.clear()
  localStorage.clear()
  sessionStorage.clear()
  fetchMock.mockReset()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function respond(handler: (url: URL, options?: RequestInit) => Response | Promise<Response>) {
  fetchMock.mockImplementation(async (path, options) => handler(new URL(String(path), 'http://localhost'), options))
}
const json = (data: unknown, status = 200) => Response.json(data, { status })
const failure = (status: number, code = 'error', message = '요청 실패') => json({ error: { code, message } }, status)
function deferredResponse() {
  let resolve: (response: Response) => void = () => {}
  const response = new Promise<Response>((done) => { resolve = done })
  return { response, finish: (result: Response) => act(async () => resolve(result)) }
}
async function render(path: string, pattern: string, element: ReactNode) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}><Routes><Route path={pattern} element={element} /></Routes></MemoryRouter>
    </QueryClientProvider>,
  ))
}
function button(label: string) {
  return [...host.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)
}
async function click(label: string) {
  const target = button(label)
  expect(target?.disabled, label).toBe(false)
  await act(async () => target?.click())
}
async function change(selector: string, value: string) {
  const input = host.querySelector(selector)
  if (!(input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement || input instanceof HTMLSelectElement)) {
    throw new Error(`입력란 없음: ${selector}`)
  }
  await act(async () => {
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event(input instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true }))
  })
  return input
}
function LocationText() {
  const { pathname, search } = useLocation()
  return <output aria-label="현재 경로">{pathname}{search}</output>
}
function pickPin() {
  const image = host.querySelector('[aria-label="시안에 핀 추가"]')
  expect(image).toBeInstanceOf(HTMLElement)
  image?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
}
function submit(form: HTMLFormElement | null | undefined) {
  expect(form).toBeInstanceOf(HTMLFormElement)
  form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
}
function writes(path: string) {
  return fetchMock.mock.calls.filter(([url, options]) => String(url).endsWith(path) && options?.method !== 'GET')
}
async function clickLink(label: string) {
  const scope = host.querySelector('nav[aria-label="구독 설정"]') ?? host
  const link = [...scope.querySelectorAll('a')].find((item) => item.textContent?.trim() === label)
  expect(link, label).toBeTruthy()
  await act(async () => link?.click())
}
function planCard(name: string) {
  return [...host.querySelectorAll('article')].find((item) => item.querySelector('h3')?.textContent === name)
}
async function openPlansPage(path: string, account: User = user as User) {
  await act(async () => root.render(null))
  await render(path, '*', <Routes>
    <Route element={<AppLayout user={account} />}>
      <Route path="/plans" element={<PlansPage />} />
    </Route>
  </Routes>)
}
function planRadio(label: string) {
  return [...host.querySelectorAll<HTMLInputElement>('input[type=radio]')].find((input) =>
    input.getAttribute('aria-label') === label
    || input.closest('label')?.textContent?.includes(label)
    || Boolean(input.id && host.querySelector(`label[for="${input.id}"]`)?.textContent?.includes(label)))
}
function planText() {
  return host.querySelector('main')?.textContent ?? ''
}

it('S6-01/02 같은 시점의 수정 요청은 한 번만 전송하고 뒤에 고친 내용은 유지한다', async () => {
  const pending = deferredResponse()
  respond((_url, options) => options?.method === 'POST' ? pending.response : json(publicProject))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  const field = await change('[aria-label="수정 요청 내용"]', '첫 수정')
  await act(async () => {
    submit(field.form)
    submit(field.form)
  })
  expect(writes('/revision-requests')).toHaveLength(1)
  await change('[aria-label="수정 요청 내용"]', '두 번째 수정')
  await pending.finish(json({ id: 'request', created_at: date }, 201))
  expect(field.value).toBe('두 번째 수정')
})

it('S6-10 포트폴리오 503은 다시 시도할 수 있고 404는 주소 안내를 표시한다', async () => {
  let status = 503
  respond(() => failure(status))
  await render('/p/sample', '/p/:slug', <PublicPortfolioPage />)
  expect(host.textContent).not.toContain('비공개로 바뀌었거나')
  status = 404
  await click('다시 시도')
  expect(host.textContent).toContain('비공개로 바뀌었거나 주소가 올바르지 않아요')
  expect(button('다시 시도')).toBeUndefined()
})

it('S7-QA-01 수정하는 중에는 저장된 이전 초안을 전송할 수 없다', async () => {
  const saving = deferredResponse()
  const upload = deferredResponse()
  let row = inquiry
  respond((url, options) => {
    if (options?.method === 'PUT') return saving.response
    if (url.pathname.endsWith('/files')) return upload.response
    if (options?.method === 'POST') return json(row)
    return json(url.pathname.endsWith('/inquiry') ? row : [row])
  })
  await render('/inquiries?inquiry=inquiry', '/inquiries', <InquiriesView wid="ws" />)
  await change('input[name=title]', '새 초안')
  await selectFiles([new File(['내용'], 'brief.txt')])
  expect(button('전문가에게 전송')?.disabled).toBe(true)
  await click('초안 저장')
  await act(async () => submit(button('전문가에게 전송')?.form))
  expect(writes('/inquiry/send')).toHaveLength(0)
  const savedBody = writes('/inquiry')[0]?.[1]?.body
  expect(savedBody).toContain('"title":"새 초안"')
  row = { ...row, payload: { ...row.payload, title: '새 초안' } }
  await saving.finish(json(row))
  expect(writes('/inquiry/files')).toHaveLength(1)
  expect(button('전문가에게 전송')?.disabled).toBe(true)
  await act(async () => submit(button('전문가에게 전송')?.form))
  expect(writes('/inquiry/send')).toHaveLength(0)
  await upload.finish(json({}))
  await click('전문가에게 전송')
  expect(writes('/inquiry/send')).toHaveLength(1)
})

async function selectFiles(files: File[]) {
  const input = host.querySelector('input[type=file]')
  if (!(input instanceof HTMLInputElement)) throw new Error('참고 파일 입력란이 없어요.')
  Object.defineProperty(input, 'files', { value: files, configurable: true })
  await act(async () => input.dispatchEvent(new Event('change', { bubbles: true })))
}

it.each(['다시 저장', '선택 비우기', '본문 수정 후 선택 비우기'])('의뢰 첨부 부분 실패 후 %s', async (next) => {
  const uploads: string[] = []
  const referenceFiles: Inquiry['reference_files'] = []
  let row = { ...inquiry, reference_files: referenceFiles }
  respond((url, options) => {
    if (options?.method === 'PUT') {
      row = { ...row, payload: JSON.parse(String(options.body)) }
      return json(row)
    }
    if (url.pathname.endsWith('/files') && options?.method === 'POST' && options.body instanceof FormData) {
      const file = options.body.get('file')
      if (!(file instanceof File)) return failure(422)
      uploads.push(file.name)
      if (uploads.length === 2) return failure(503, 'unavailable', '파일을 올리지 못했어요.')
      row = { ...row, reference_files: [...row.reference_files, { id: String(uploads.length), name: file.name, size: file.size, url: '/file' }] }
      return json({}, 201)
    }
    if (options?.method === 'POST') return json(row)
    return json(url.pathname.endsWith('/inquiry') ? row : [row])
  })
  await render('/inquiries?inquiry=inquiry', '/inquiries', <InquiriesView wid="ws" />)
  await change('input[name=title]', '저장할 제목')
  const files = [new File(['one'], 'first.txt'), new File(['two'], 'second.txt')]
  await selectFiles(files)
  await click('초안 저장')
  expect(uploads).toEqual(['first.txt', 'second.txt'])
  expect(host.querySelector('a[download]')?.textContent).toBe('first.txt')
  const selection = host.querySelector('form[aria-label="의뢰 초안 수정"] ul')
  expect(selection?.textContent).toBe('second.txt')
  expect(button('전문가에게 전송')?.disabled).toBe(true)
  if (next === '다시 저장') {
    await click('초안 저장')
    expect(uploads).toEqual(['first.txt', 'second.txt', 'second.txt'])
  } else {
    if (next === '본문 수정 후 선택 비우기') await change('input[name=title]', '아직 저장하지 않은 제목')
    await click('선택 비우기')
    expect(uploads).toEqual(['first.txt', 'second.txt'])
  }
  expect(host.querySelector('a[download]')?.textContent).toBe('first.txt')
  if (next === '본문 수정 후 선택 비우기') {
    expect(button('전문가에게 전송')?.disabled).toBe(true)
    expect(writes('/inquiry/send')).toHaveLength(0)
  } else {
    await click('전문가에게 전송')
    expect(writes('/inquiry/send')).toHaveLength(1)
  }
})

it('S6-01 실패한 수정 요청을 다시 보내면 같은 키를 사용한다', async () => {
  let attempts = 0
  respond((_url, options) => options?.method !== 'POST' ? json(publicProject)
    : ++attempts < 3 ? failure(503) : json({}, 201))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  await change('[aria-label="수정 요청 내용"]', '같은 의견')
  await click('의견 보내기')
  await click('의견 보내기')
  await change('[aria-label="수정 요청 내용"]', '다른 의견')
  await click('의견 보내기')
  const keys = writes('/revision-requests').map(([, options]) => new Headers(options?.headers).get('Idempotency-Key'))
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
  expect(keys[2]).not.toBe(keys[0])
})

it('S6-02 늦게 돌아온 응답이 작업 피드백의 새 입력을 지우지 않는다', async () => {
  const feedback = deferredResponse()
  respond((_url, options) => options?.method === 'POST' ? feedback.response : json(publicProject))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  const feedbackInput = await change('[aria-label="작업 피드백"]', '첫 피드백')
  await click('남기기')
  await change('[aria-label="작업 피드백"]', '다음 피드백')
  await feedback.finish(json({}, 201))
  expect(feedbackInput.value).toBe('다음 피드백')
})

it.each([true, false])('공개 핀은 전송 중 편집을 잠그고 성공한 경우에만 삭제한다 (%s)', async (success) => {
  const pins = deferredResponse()
  respond((_url, options) => options?.method === 'POST' ? pins.response : json(publicProject))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  await click('핀으로 의견 남기기')
  await act(async () => pickPin())
  const pin = await change('[aria-label="1번 핀 내용"]', '첫 핀')
  await act(async () => {
    submit(pin.form)
    submit(pin.form)
  })
  expect(writes('/drafts/draft/pins')).toHaveLength(1)
  expect(pin.disabled).toBe(true)
  expect(host.querySelector<HTMLButtonElement>('[aria-label="1번 핀 빼기"]')?.disabled).toBe(true)
  expect(button('취소')?.disabled).toBe(true)
  expect(host.querySelector('[aria-label="시안에 핀 추가"]')).toBeNull()
  await pins.finish(success ? json({}, 201) : failure(503))
  if (success) {
    expect(host.querySelector('[aria-label="1번 핀 내용"]')).toBeNull()
    expect(localStorage.getItem('fh-pins:draft:token')).toBeNull()
  } else {
    expect(pin.disabled).toBe(false)
    expect(pin.value).toBe('첫 핀')
    expect(button('핀 1개 수정 요청으로 보내기')?.disabled).toBe(false)
  }
})

it.each([
  { allow_feedback: false, is_archived: false },
  { allow_feedback: true, is_archived: true },
])('S6-08/09 공유 쓰기를 차단하고 저장된 핀을 보존한다 %o', async (permissions) => {
  const key = 'fh-pins:draft:token'
  const draft = JSON.stringify([{ key: 'saved', x: 10, y: 40, body: '작성 중인 핀' }])
  localStorage.setItem(key, draft)
  respond(() => json({ ...publicProject, ...permissions, selection: { included: 1 } }))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  expect(host.querySelector('[aria-label="시안에 핀 추가"]')).toBeNull()
  expect(host.querySelector('[aria-label="1번 핀 내용"]')).toBeNull()
  expect(host.querySelector('[aria-label="수정 요청 내용"]')).toBeNull()
  expect(button('이 시안으로 진행')).toBeUndefined()
  expect(button('핀 1개 수정 요청으로 보내기')).toBeUndefined()
  expect(host.textContent).not.toContain('사진 셀렉')
  expect(host.textContent?.includes('보관된 프로젝트예요')).toBe(permissions.is_archived)
  expect(localStorage.getItem(key)).toBe(draft)
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it('S6-10 공유 링크의 일시 장애 뒤 다시 시도하면 공유 내용을 볼 수 있다', async () => {
  let available = false
  respond(() => available ? json(publicProject) : failure(503))
  await render('/share/token', '/share/:token', <ClientSharePage />)
  expect(host.textContent).toContain('공유 내용을 잠시 불러올 수 없어요.')
  available = true
  await click('다시 시도')
  expect(host.textContent).toContain(publicProject.name)
})

it('S6-04 로그인 뒤 공개 카드의 전문가 쿼리로 돌아와 의뢰를 연다', async () => {
  let loggedIn = false
  respond((url) => {
    if (url.pathname.endsWith('/auth/login')) {
      loggedIn = true
      return json(user)
    }
    if (url.pathname.endsWith('/users/me')) return loggedIn ? json(user) : failure(401)
    if (url.pathname.endsWith('/public/portfolio/sample')) {
      return json({ title: '공개 카드', freelancer_name: expert.name, assets: [], quotes: [], expert_profile_id: expert.id })
    }
    if (url.pathname.endsWith('/workspaces')) return json([workspace])
    if (url.pathname.endsWith('/experts')) return json([expert])
    return failure(404)
  })
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/p/sample']}>
        <LocationText />
        <Routes>
          <Route path="/p/:slug" element={<PublicPortfolioPage />} />
          <Route element={<GuestOnly />}><Route path="/login" element={<LoginPage />} /></Route>
          <Route element={<RequireAuth />}><Route path="/client/:section" element={<ClientServicePage />} /></Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
  await vi.waitFor(() => expect(host.textContent).toContain('공개 카드'))
  const link = host.querySelector<HTMLAnchorElement>('a[href="/client/experts?expert=expert"]')
  expect(link?.textContent).toBe('이 전문가에게 의뢰하기')
  await act(async () => link?.click())
  await vi.waitFor(() => expect(host.querySelector('form.auth-form')).toBeTruthy())
  expect(host.querySelector('output')?.textContent).toBe('/login?next=%2Fclient%2Fexperts%3Fexpert%3Dexpert')
  await change('input[type=email]', user.email)
  await change('input[type=password]', 'password')
  await click('로그인')
  await vi.waitFor(() => {
    expect(host.querySelector('output')?.textContent).toBe('/client/experts?expert=expert')
    expect(host.querySelector('dialog[open] h2')?.textContent).toBe(expert.name)
    expect(host.querySelector('form[aria-label="이 전문가에게 의뢰하기"]')?.closest('[hidden]')).toBeNull()
    expect(host.querySelector('form[aria-label="이 전문가에게 의뢰하기"]')).toBeTruthy()
  })
})

it('S6-04 여러 작업 공간이 있으면 전문가 패널에서 공간을 고른 뒤 의뢰를 계속한다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/users/me')) return json(user)
    if (url.pathname.endsWith('/workspaces')) {
      return json([workspace, { ...workspace, id: 'other', name: '작업 공간 B' }])
    }
    return json([expert])
  })
  await render('/client/experts?expert=expert', '/client/:section', <><LocationText /><ClientServicePage /></>)
  expect(host.querySelector('dialog[open] h2')?.textContent).toBe(expert.name)
  const choice = host.querySelector<HTMLAnchorElement>('dialog a[href="/client/experts?workspace=other&expert=expert"]')
  expect(choice?.textContent).toBe('작업 공간 B')
  await act(async () => choice?.click())
  expect(host.querySelector('output')?.textContent).toBe('/client/experts?workspace=other&expert=expert')
  const inquiryForm = host.querySelector('form[aria-label="이 전문가에게 의뢰하기"]')
  expect(inquiryForm).toBeTruthy()
  expect(inquiryForm?.closest('[hidden]')).toBeNull()
})

it('S6-05/06 101번째 프로젝트로 카드를 만들고 저장을 연타해도 한 번만 생성한다', async () => {
  const creation = deferredResponse()
  respond((url, options) => {
    if (url.pathname.endsWith('/portfolio-draft')) return json({
      project_id: 'project-101', title: '카드 초안', assets: [], quote_candidates: [], project_completed: true,
    })
    if (url.pathname.endsWith('/portfolio')) return options?.method === 'POST' ? creation.response : json({ items: [] })
    if (url.searchParams.get('cursor') === 'next') return json({ items: [{ id: 'project-101', name: '101번째 프로젝트' }], next_cursor: null })
    return json({
      items: Array.from({ length: 100 }, (_, index) => ({ id: `project-${index + 1}`, name: `프로젝트 ${index + 1}` })),
      next_cursor: 'next',
    })
  })
  await render('/portfolio', '/portfolio', <PortfolioPage />)
  expect(host.textContent).not.toContain('101번째 프로젝트')
  await click('프로젝트 더 불러오기')
  await change('select[aria-label="카드로 만들 프로젝트"]', 'project-101')
  await click('카드 초안 만들기')
  const save = button('초안 저장')
  expect(save?.disabled).toBe(false)
  await act(async () => { save?.click(); save?.click() })
  expect(writes('/portfolio')).toHaveLength(1)
  expect(writes('/portfolio')[0]?.[1]?.body).toContain('"project_id":"project-101"')
  await creation.finish(json({}, 201))
  expect(host.querySelector('dialog[open]')).toBeNull()
})

async function openProfilePanel(label: string) {
  const panel = host.querySelector(`section[aria-label="${label}"]`)
  const disclosure = panel?.querySelector<HTMLButtonElement>('h2 button[aria-expanded="false"]')
  expect(disclosure).toBeTruthy()
  await act(async () => disclosure?.click())
}

async function clickProfileButton(label: string) {
  const target = host.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)
  expect(target?.disabled, label).toBe(false)
  await act(async () => target?.click())
}

function profilePreview() {
  return host.querySelector('article[aria-label="공개 프로필 고객 화면"]')
}

it('제공 업무별 범위와 가격을 추가하고 각각 저장한다', async () => {
  vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })
  respond((url, options) => {
    if (url.pathname.endsWith('/profile') && options?.method === 'PUT') return json({})
    if (url.pathname.endsWith('/profile')) return json({ ...expert, scope: '기존 범위' })
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await openProfilePanel('제공 업무')
  await clickProfileButton('로고 디자인 수정')
  await change('textarea[name="scope-saved-0"]', '로고 2개')
  await click('업무 추가')
  await change('input[name="name-new-0"]', '영상 편집')
  await change('textarea[name="scope-new-0"]', '영상 1편')
  await change('input[name="price-new-0"]', '500000')
  await change('input[name="revisions-new-0"]', '2')
  await change('input[name="days-new-0"]', '5')
  await clickProfileButton('로고 디자인 수정')
  await clickProfileButton('영상 편집 수정')
  await change('input[name="name-new-0"]', '숏폼 편집')
  expect(host.querySelector<HTMLTextAreaElement>('textarea[name="scope-new-0"]')?.value).toBe('영상 1편')
  expect(host.querySelector<HTMLInputElement>('input[name="price-new-0"]')?.value).toBe('500000')
  await click('수정 반영')
  await clickProfileButton('로고 디자인 수정')
  await change('textarea[name="scope-saved-0"]', '취소할 수정')
  await click('취소')
  await click('업무 추가')
  await change('input[name="name-new-1"]', '임시 업무')
  await clickProfileButton('임시 업무 삭제')
  await click('프로필 저장')
  const body = JSON.parse(String(writes('/profile')[0]?.[1]?.body))
  expect(body.service_items).toMatchObject([
    { name: '로고 디자인', scope: '로고 2개' },
    { name: '숏폼 편집', scope: '영상 1편', price: '500000', revisions: 2, days: 5 },
  ])
  expect(body.services).toEqual(['로고 디자인', '숏폼 편집'])
})

it('단계를 오가며 작성한 소개와 업무를 미리보고 저장 후 다시 불러온다', async () => {
  let persisted = { ...expert, scope: '로고 1개', price_type: 'from', price: '1800000.00' }
  respond((url, options) => {
    if (url.pathname.endsWith('/profile')) {
      if (options?.method === 'PUT') persisted = { ...persisted, ...JSON.parse(String(options.body)) }
      return json(persisted)
    }
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await change('input[name="headline"]', '브랜드를 만드는 디자이너')
  await click('다음 · 업무')
  expect(host.querySelector('nav[aria-label="프로필 편집 단계"] [aria-current="step"]')?.textContent).toBe('업무')
  await clickProfileButton('로고 디자인 수정')
  expect(host.querySelector<HTMLInputElement>('input[name="price-saved-0"]')?.value).toBe('1800000')
  await change('textarea[name="scope-saved-0"]', '로고와 안내서')
  await change('input[name="price-saved-0"]', '2400000')
  await change('select[name="vat"]', 'included')
  await click('다음 · 작업')
  await click('미리보기로')
  expect(profilePreview()?.textContent).toContain('브랜드를 만드는 디자이너')
  expect(profilePreview()?.textContent).toContain('로고와 안내서')
  expect(profilePreview()?.textContent).toContain('2,400,000원부터')
  expect(profilePreview()?.textContent).toContain('부가세 포함')
  expect(host.querySelectorAll('input[name="headline"]')).toHaveLength(1)
  await click('프로필 저장')
  await vi.waitFor(() => expect(host.textContent).toContain('프로필을 저장했어요.'))
  expect(writes('/profile')).toHaveLength(1)
  await act(async () => root.render(null))
  qc.clear()
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  expect(host.querySelector<HTMLInputElement>('input[name="headline"]')?.value).toBe('브랜드를 만드는 디자이너')
  expect(profilePreview()?.textContent).toContain('2,400,000원부터')
})

it('저장에 실패하면 열린 업무를 유지하고 성공 뒤 취소하면 저장된 값으로 돌아간다', async () => {
  let attempts = 0
  respond((url, options) => {
    if (url.pathname.endsWith('/profile') && options?.method === 'PUT') {
      return ++attempts === 1 ? failure(503, 'unavailable', '잠시 후 다시 시도해 주세요.') : json({})
    }
    if (url.pathname.endsWith('/profile')) return json({ ...expert, scope: '로고 1개' })
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await click('업무')
  await click('업무 추가')
  await change('input[name="name-new-0"]', '영상 편집')
  await change('textarea[name="scope-new-0"]', '영상 1편')
  await click('미리보기')
  await click('프로필 저장')
  await vi.waitFor(() => expect(host.textContent).toContain('프로필을 저장하지 못했어요.'))
  await click('업무')
  expect(host.querySelector<HTMLTextAreaElement>('textarea[name="scope-new-0"]')?.value).toBe('영상 1편')
  await click('미리보기')
  await click('프로필 저장')
  await vi.waitFor(() => expect(host.textContent).toContain('프로필을 저장했어요.'))
  await click('업무')
  expect(host.querySelector('textarea[name="scope-new-0"]')).toBeNull()
  await clickProfileButton('영상 편집 수정')
  await change('textarea[name="scope-new-0"]', '취소할 범위')
  await click('취소')
  expect(profilePreview()?.textContent).toContain('영상 1편')
  expect(profilePreview()?.textContent).not.toContain('취소할 범위')
})

it('미리보기에서 저장할 때 빠진 업무 범위가 있는 단계와 입력란을 연다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/profile')) return json({ ...expert, scope: '' })
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await click('미리보기')
  await click('프로필 저장')
  const scope = host.querySelector('textarea[name="scope-saved-0"]')
  expect(scope).toBeTruthy()
  expect(document.activeElement).toBe(scope)
  expect(scope?.getAttribute('aria-invalid')).toBe('true')
  expect(host.querySelector('nav[aria-label="프로필 편집 단계"] [aria-current="step"]')?.textContent).toBe('업무')
  expect(host.querySelector('section[aria-label="제공 업무"] [role="alert"]')?.textContent).toContain('범위')
  expect(writes('/profile')).toHaveLength(0)
})

it.each([
  { status: 409, code: 'public_portfolio_required', message: '사진 5장 이상이 있는 전체 공개 카드가 필요합니다.', focused: 'published' },
  { status: 503, code: 'unavailable', message: '프로필을 저장하지 못했어요.', focused: 'save-error' },
])('저장 오류 $code가 돌아오면 미리보기에서 다시 시도할 수 있다', async ({ status, code, message, focused }) => {
  const saving = deferredResponse()
  let attempts = 0
  respond((url, options) => {
    if (url.pathname.endsWith('/profile') && options?.method === 'PUT') {
      return ++attempts === 1 ? saving.response : json({})
    }
    if (url.pathname.endsWith('/profile')) return json({ ...expert, scope: '로고 1개' })
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  expect(host.textContent).toContain('전문가 찾기 공개 조건 미충족')
  await click('미리보기')
  const publication = host.querySelector<HTMLInputElement>('input[name="published"]')
  await act(async () => publication?.click())
  await click('프로필 저장')
  await click('이전 · 작업')
  await saving.finish(failure(status, code, message))
  const form = host.querySelector('form[aria-label="공개 프로필 저장"]')
  expect(form?.querySelector('[role="alert"]')?.textContent).toContain(message)
  expect(document.activeElement?.id).toMatch(new RegExp(`-${focused}$`))
  await act(async () => publication?.click())
  await click('프로필 저장')
  await vi.waitFor(() => expect(form?.textContent).toContain('프로필을 저장했어요.'))
  expect(writes('/profile').map(([, request]) => JSON.parse(String(request?.body)).published)).toEqual([true, false])
})

it('미리보기는 공개된 검증 카드와 허락받은 작업만 보여준다', async () => {
  const assets = Array.from({ length: 5 }, (_, index) => ({ attachment_id: `photo-${index}`, is_photo: true }))
  const card = { id: 'public-card', title: '전체 공개 카드', status: 'ready', visibility: 'public', share_slug: 'public-card', assets }
  const work = {
    title: '허락받은 외부 작업', description: '결과물', contribution: '개발',
    url: 'https://example.com/work', image_url: 'javascript:alert(1)', assets_consent: true,
    client_name: '미허락 고객 이름', feedback: '미허락 피드백', client_name_consent: false, feedback_consent: false,
  }
  respond((url) => {
    if (url.pathname.endsWith('/users/me')) return json(user)
    if (url.pathname.endsWith('/profile')) return json({ ...expert, portfolio: [
      work,
      { ...work, title: '권한 없는 작업', assets_consent: false },
      { ...work, title: '위험한 주소 작업', url: 'javascript:alert(1)' },
    ] })
    return json({ items: [
      card,
      { ...card, id: 'private', title: '비공개 카드', visibility: 'private' },
      { ...card, id: 'link-only', title: '링크 공개 카드', visibility: 'link' },
      { ...card, id: 'incomplete', title: '사진 부족 카드', assets: assets.slice(0, 4) },
    ] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  const preview = profilePreview()
  expect(host.textContent).toContain('전문가 찾기 공개 조건 충족')
  expect(preview?.textContent).toContain('전체 공개 카드')
  expect(preview?.textContent).toContain('허락받은 외부 작업')
  for (const text of ['비공개 카드', '링크 공개 카드', '사진 부족 카드', '권한 없는 작업', '위험한 주소 작업', '미허락 고객 이름', '미허락 피드백']) {
    expect(preview?.textContent).not.toContain(text)
  }
  expect(preview?.querySelector('a[href="https://example.com/work"]')?.getAttribute('rel')).toBe('noopener noreferrer')
  expect(preview?.querySelector('[src^="javascript"], [href^="javascript"]')).toBeNull()
})

it.each([
  ['excluded', '부가세 별도', '200원', '2200'],
  ['included', '부가세 포함', '182원', '2000'],
  ['not_applicable', '부가세 해당 없음', '0원', '2000'],
])('업무 두 개의 예상 비용을 부가세 조건 %s에 맞춰 계산하고 기존 의뢰에 담는다', async (vat, taxLabel, tax, total) => {
  respond((url) => url.pathname.endsWith('/inquiries') ? json(inquiry) : json({}))
  const profile = {
    ...expert,
    vat, price_type: 'fixed', scope: '로고 1종', price: '1150',
    exclusions: '', available_from: null, revisions: null, days: null, originals: '', rights: '',
    services: ['로고 디자인', '영상 편집'],
    service_items: [
      { name: '로고 디자인', scope: '로고 1종', price: '1150', revisions: 2, days: 3 },
      { name: '영상 편집', scope: '영상 1편', price: '850', revisions: 0, days: 5 },
    ],
  }
  await render('/experts', '/experts', <ExpertProfileDrawer profile={profile} wid="ws" canInquire ownProfile={false} onClose={() => {}} />)
  await click('의뢰 범위·비용')
  const choices = [...host.querySelectorAll<HTMLInputElement>('article input[type=checkbox]')]
  expect(choices).toHaveLength(2)
  for (const choice of choices) await act(async () => choice.click())
  const summary = host.querySelector('[aria-live="polite"]')
  expect(summary?.textContent).toContain(taxLabel + tax)
  await click('선택한 업무로 의뢰 작성')
  await click('예상 합계를 예산에 넣기')
  expect(host.querySelector<HTMLInputElement>('input[name="budget"]')?.value).toBe(total)
  await change('input[name="title"]', '신규 작업')
  await change('textarea[name="purpose"]', '브랜드 소개')
  await change('textarea[name="scope"]', '인쇄판도 부탁드려요.')
  await change('textarea[name="deliverables"]', '이미지와 영상')
  await click('의뢰 초안 저장')
  expect(writes('/workspaces/ws/inquiries')).toHaveLength(1)
  const body = JSON.parse(String(writes('/workspaces/ws/inquiries')[0]?.[1]?.body))
  expect(body.scope).toContain('로고 디자인 · 영상 편집')
  expect(body.scope).toContain('인쇄판도 부탁드려요.')
  expect(body.scope).toContain(taxLabel)
  expect(body.budget).toBe(total)
  expect(body.send).toBe(false)
  expect(body).not.toHaveProperty('service_items')
})

it('업무별 정보가 없는 전문가에게 기존 단독 의뢰를 저장한다', async () => {
  respond((url) => url.pathname.endsWith('/inquiries') ? json(inquiry) : json({}))
  const profile = {
    ...expert, vat: 'excluded', scope: '로고 1종', price: null, exclusions: '',
    available_from: null, revisions: null, days: null, originals: '', rights: '',
  }
  await render('/experts', '/experts', <ExpertProfileDrawer
    profile={profile} wid="ws" canInquire ownProfile={false} startInInquiry onClose={() => {}} />)
  expect(button('공개 업무에서 선택')).toBeUndefined()
  await change('input[name="title"]', '로고 요청')
  await change('textarea[name="purpose"]', '행사 안내')
  await change('textarea[name="scope"]', '로고 1종')
  await change('textarea[name="deliverables"]', 'PNG 한 장')
  await click('의뢰 초안 저장')
  const body = JSON.parse(String(writes('/workspaces/ws/inquiries')[0]?.[1]?.body))
  expect(body.scope).toBe('로고 1종')
  expect(body.budget).toBeNull()
})

it('결제 체험은 월·연 플랜만 기억하고 계정과 작업 공간을 바꿔도 섞이지 않는다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/workspaces')) return json([workspace, { ...workspace, id: 'other' }])
    if (url.pathname.endsWith('/me/plan-usage')) {
      if (url.searchParams.get('workspace') === 'forbidden') return failure(404)
      return json(url.searchParams.has('workspace') ? { projects: 3, seats: 2 } : { projects: 1, used: 0, limit: 1024 })
    }
    if (url.pathname.endsWith('/ai/credits')) return json({ balance: 17 })
    return failure(404)
  })
  async function openPage(path: string, account = user as User) {
    await act(async () => root.render(null))
    await render(path, '*', <Routes>
      <Route element={<AppLayout user={account} />}>
        <Route path="/plans" element={<PlansPage />} />
        <Route path="/settings" element={<SettingsPage />} />
      </Route>
    </Routes>)
  }
  async function choosePlan(name: string) {
    const card = [...host.querySelectorAll('article')].find((element) => element.querySelector('h3')?.textContent === name)
    expect(card).toBeTruthy()
    expect(card?.textContent).toContain(name === 'Pro' ? '199,000원 / 년' : '49,900원 / 월')
    if (name === 'Pro') expect(card?.textContent).toContain('39,800원 절약')
    const select = card?.querySelector('button')
    expect(select?.textContent?.trim()).toBe(name + '로 변경')
    expect(select?.disabled).toBe(false)
    await act(async () => select?.click())
  }

  await openPage('/plans?view=compare')
  await vi.waitFor(() => expect(button('연 결제 · 2개월 할인')).toBeTruthy())
  expect(planCard('Free')?.textContent).toContain('현재 플랜')
  expect(planCard('Free')?.querySelector('button')?.textContent?.trim()).toBe('현재 이용 중')
  expect(planCard('Free')?.querySelector('button')?.disabled).toBe(true)
  await click('연 결제 · 2개월 할인')
  await choosePlan('Pro')
  await click('실패 체험')
  expect(host.querySelector('.fh-profile-card')?.textContent).not.toContain('Pro 체험 중')
  await click('결제수단 변경 후 재시도 체험')
  await click('체험에 적용')
  expect(host.querySelector('.fh-profile-card')?.textContent).toContain('Pro 체험 중')
  expect(host.querySelector('.fh-mobile-avatar-btn')?.getAttribute('aria-label')).toContain('Pro 체험 중')

  await openPage('/plans?workspace=ws&view=compare')
  await vi.waitFor(() => expect(button('월 결제')).toBeTruthy())
  expect(host.querySelector('.fh-profile-card')?.textContent).not.toContain('Pro 체험 중')
  expect(planCard('Client Free')?.textContent).toContain('현재 플랜')
  expect(planCard('Client Free')?.querySelector('button')?.textContent?.trim()).toBe('현재 이용 중')
  await choosePlan('Business')
  await click('체험에 적용')
  await vi.waitFor(() => expect(host.querySelector('.fh-profile-card')?.textContent).toContain('Business 체험 중'))
  await openPage('/plans?workspace=other')
  await vi.waitFor(() => expect(host.querySelector('main')?.textContent).toContain('Client Free 체험'))
  expect(host.querySelector('.fh-profile-card')?.textContent).not.toContain('Business 체험 중')
  await openPage('/plans?workspace=forbidden')
  await vi.waitFor(() => expect(host.querySelector('main [role="alert"]')?.textContent).toContain('작업 공간 소유자만'))
  expect(host.querySelector('main')?.textContent).not.toContain('Business 체험 중')

  await openPage('/settings')
  expect(host.querySelector('main')?.textContent).toContain('Pro 체험 중')
  await openPage('/plans')
  await vi.waitFor(() => expect(host.querySelector('main')?.textContent).toContain('199,000원 / 년'))
  expect(host.querySelector('main')?.textContent).toContain('내 멤버십')
  expect(host.querySelector('main')?.textContent).toContain('체험 제공 조건')
  await openPage('/plans', { ...user, id: 'another-user' } as User)
  await vi.waitFor(() => expect(host.querySelector('main')?.textContent).toContain('Free 체험'))
  expect(host.querySelector('.fh-profile-card')?.textContent).not.toContain('Pro 체험 중')
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it('요금제 화면은 실제 사용량과 체험 혜택·가상 충전을 섞지 않는다', async () => {
  const key = 'fh-demo-plan-v1:' + JSON.stringify([user.id, ''])
  localStorage.setItem(key, JSON.stringify({ plan: 'Starter', period: 'month' }))
  respond((url) => {
    if (url.pathname.endsWith('/users/me/plan-usage')) {
      return json({ projects: 3, used: 999 * 1024, limit: 500 * 1024 * 1024, files: [] })
    }
    if (url.pathname.endsWith('/ai/credits')) return json({ balance: 17 })
    if (url.pathname.endsWith('/workspaces')) return json([workspace])
    return failure(404)
  })
  await openPlansPage('/plans')
  await vi.waitFor(() => expect(planText()).toContain('실제 사용량'))
  expect(planText()).toMatch(/진행 프로젝트[\s\S]{0,12}3/)
  expect(planText()).toMatch(/저장 공간[\s\S]{0,20}999 ?KB/)
  expect(planText()).toMatch(/500(\.0)? ?MB/)
  expect(planText()).toContain('개인 AI 잔액')
  expect(host.querySelector('[aria-label="저장 공간 자세히"]')).toBeTruthy()
  expect(host.querySelector('[aria-label="개인 AI 잔액 자세히"]')).toBeTruthy()
  await vi.waitFor(() => expect(planText()).toMatch(/17개/))
  expect(planText()).toContain('체험 제공 조건')
  expect(planText()).toContain('20개')
  expect(planText()).toContain('30GB')
  expect(planText()).toContain('200개')
  expect(planText()).toContain('한도 안내 체험')

  await change('#plan-scenario', 'projects')
  expect(planText()).toMatch(/진행 21개 \/ 체험 한도 20개/)
  expect(planText()).toMatch(/진행 프로젝트[\s\S]{0,12}3/)

  await clickLink('AI 크레딧')
  await vi.waitFor(() => expect(planText()).toMatch(/실제 개인 잔액[\s\S]{0,12}17개/))
  expect(planText()).toMatch(/체험 제공량[\s\S]{0,12}200개/)
  expect(planText()).toMatch(/가상 충전량[\s\S]{0,12}0개/)
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it('연 결제는 확인 전에는 저장하지 않고 적용과 취소 뒤에도 주기를 지킨다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/users/me/plan-usage')) {
      return json({ projects: 1, used: 0, limit: 500 * 1024 * 1024, files: [] })
    }
    if (url.pathname.endsWith('/ai/credits')) return json({ balance: 17 })
    if (url.pathname.endsWith('/workspaces')) return json([workspace])
    return failure(404)
  })
  const key = 'fh-demo-plan-v1:' + JSON.stringify([user.id, ''])
  await openPlansPage('/plans?view=compare')
  await vi.waitFor(() => expect(button('연 결제 · 2개월 할인')).toBeTruthy())
  expect(planCard('Starter')?.textContent).toContain('9,900원')
  await click('연 결제 · 2개월 할인')
  expect(button('연 결제 · 2개월 할인')?.getAttribute('aria-pressed')).toBe('true')
  expect(planCard('Starter')?.textContent).toContain('99,000원')
  expect(planCard('Starter')?.textContent).toContain('년')
  expect(localStorage.getItem(key)).toBeNull()

  await click('Starter로 변경')
  let dialog = host.querySelector('dialog[open]')
  expect(dialog?.textContent).toContain('Starter')
  expect(dialog?.textContent).toContain('연 결제')
  expect(dialog?.textContent).toContain('99,000원')
  await click('취소')
  expect(host.querySelector('dialog[open]')).toBeNull()
  expect(localStorage.getItem(key)).toBeNull()
  expect(planCard('Starter')?.textContent).toContain('99,000원')

  await click('Starter로 변경')
  await click('체험에 적용')
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ plan: 'Starter', period: 'year' })
  await vi.waitFor(() => expect(host.querySelector('.fh-profile-card')?.textContent).toContain('Starter 체험 중'))
  expect(planText()).toContain('Starter')
  expect(planText()).toContain('99,000원')

  await clickLink('요금제 비교')
  await vi.waitFor(() => expect(button('현재 이용 중')).toBeTruthy())
  expect(button('현재 이용 중')?.disabled).toBe(true)
  await click('월 결제')
  await click('월 결제로 변경')
  dialog = host.querySelector('dialog[open]')
  expect(dialog?.textContent).toContain('Starter')
  expect(dialog?.textContent).toContain('월 결제')
  expect(dialog?.textContent).toContain('9,900원')
  await click('취소')
  expect(JSON.parse(localStorage.getItem(key) ?? 'null')).toEqual({ plan: 'Starter', period: 'year' })
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it('충전 실패 뒤 다시 시도하면 가상 충전량만 늘고 실제 잔액은 그대로다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/users/me/plan-usage')) {
      return json({ projects: 1, used: 0, limit: 500 * 1024 * 1024, files: [] })
    }
    if (url.pathname.endsWith('/ai/credits')) return json({ balance: 17 })
    if (url.pathname.endsWith('/workspaces')) return json([workspace])
    return failure(404)
  })
  await openPlansPage('/plans?view=credits')
  await vi.waitFor(() => expect(planText()).toContain('실제 개인 잔액'))
  await vi.waitFor(() => expect(planText()).toMatch(/실제 개인 잔액[\s\S]{0,12}17개/))
  expect(planText()).toMatch(/가상 충전량[\s\S]{0,12}0개/)

  const pack = planRadio('300개 · 8,800원')
  expect(pack, '300개 충전 선택').toBeTruthy()
  await act(async () => pack?.click())
  await click('충전 적용')
  let dialog = host.querySelector('dialog[open]')
  expect(dialog?.textContent).toContain('300개')
  expect(dialog?.textContent).toContain('8,800원')
  await click('실패 체험')
  dialog = host.querySelector('dialog[open]')
  expect(dialog?.textContent).toContain('결제 실패 체험')
  expect(dialog?.textContent).toMatch(/결제.*(못했어요|되지 않았어요)/)
  expect(planText()).toMatch(/가상 충전량[\s\S]{0,12}0개/)

  await click('결제수단 변경 후 재시도 체험')
  await click('체험에 적용')
  await clickLink('AI 크레딧')
  await vi.waitFor(() => expect(planText()).toMatch(/가상 충전량[\s\S]{0,12}300개/))
  expect(planText()).toMatch(/실제 개인 잔액[\s\S]{0,12}17개/)

  await clickLink('결제 내역')
  await vi.waitFor(() => expect(planText()).toContain('300개'))
  expect(planText()).toContain('8,800원')
  expect(fetchMock.mock.calls.every(([, options]) => options?.method === 'GET')).toBe(true)
})

it('개인과 기업 요금제는 서로 다른 탭과 요금제를 쓰고 AI 잔액은 개인 구독에만 보여준다', async () => {
  const personalKey = 'fh-demo-plan-v1:' + JSON.stringify([user.id, ''])
  localStorage.setItem(personalKey, JSON.stringify({ plan: 'Pro', period: 'year' }))
  respond((url) => {
    if (url.pathname.endsWith('/users/me/plan-usage')) {
      const wid = url.searchParams.get('workspace') ?? ''
      return json(wid ? { projects: 2, seats: 3 } : { projects: 1, used: 0, limit: 500 * 1024 * 1024, files: [] })
    }
    if (url.pathname.endsWith('/ai/credits')) return json({ balance: 17 })
    if (url.pathname.endsWith('/workspaces')) return json([workspace])
    return failure(404)
  })
  await openPlansPage('/plans?view=seats')
  await vi.waitFor(() => expect(planText()).toContain('Pro'))
  let tabs = [...host.querySelectorAll('nav[aria-label="구독 설정"] a')].map((item) => item.textContent?.trim())
  expect(tabs).toContain('고객 화면')
  expect(tabs).not.toContain('팀 좌석')
  expect(planText()).not.toContain('Client Free')
  expect(planText()).toContain('개인 AI 잔액')
  expect(host.querySelector('.fh-profile-card')?.textContent).toContain('Pro 체험 중')

  await openPlansPage('/plans?workspace=ws&view=brand')
  await vi.waitFor(() => expect(planText()).toContain('Client Free'))
  tabs = [...host.querySelectorAll('nav[aria-label="구독 설정"] a')].map((item) => item.textContent?.trim())
  expect(tabs).toContain('팀 좌석')
  expect(tabs).not.toContain('고객 화면')
  expect(planText()).not.toContain('Pro')
  expect(planText()).not.toContain('개인 AI 잔액')
  expect(planText()).toContain('내부 좌석')
  await vi.waitFor(() => expect(host.querySelector('.fh-profile-card')?.textContent).toContain('Client Free 체험'))
  expect(fetchMock.mock.calls.some(([url]) => String(url).includes('/users/me/plan-usage?workspace=ws'))).toBe(true)
})

it('S6-07 외부 작업은 제한을 확인하고 목록에 넣은 뒤 편집할 수 있다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/profile')) return json(expert)
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await openProfilePanel('외부 작업')
  await click('작업 추가')
  const workForm = 'form[aria-label="작업 추가"]'
  await change(`${workForm} input[name=title]`, '가'.repeat(101))
  await change(`${workForm} textarea[name=description]`, '작업 설명')
  await change(`${workForm} textarea[name=contribution]`, '맡은 역할')
  await change(`${workForm} input[name=url]`, 'https://example.com')
  const consent = host.querySelector<HTMLInputElement>(`${workForm} input[name=assets_consent]`)
  await act(async () => consent?.click())
  await click('목록에 추가')
  expect(host.querySelector(`${workForm} [role=alert]`)?.textContent).toContain('100자')
  expect(button('작업 수정')).toBeUndefined()
  await change(`${workForm} input[name=title]`, '첫 작업')
  await click('목록에 추가')
  await click('작업 수정')
  const form = 'form[aria-label="작업 수정"]'
  const title = host.querySelector<HTMLInputElement>(`${form} input[name=title]`)
  expect(title?.value).toBe('첫 작업')
  expect(host.querySelector<HTMLInputElement>(`${form} input[name=assets_consent]`)?.checked).toBe(true)
  await change(`${form} input[name=title]`, '바꾼 작업')
  await click('목록에 수정 반영')
  expect(host.querySelector('section[aria-label="외부 작업"] li strong')?.textContent).toBe('바꾼 작업')
})

it('URL.parse가 없는 브라우저에서 외부 작업 주소를 검증하고 추가한다', async () => {
  vi.stubGlobal('URL', class extends URL {})
  Object.defineProperty(URL, 'parse', { value: undefined })
  respond((url) => {
    if (url.pathname.endsWith('/profile')) return json(expert)
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await openProfilePanel('외부 작업')
  await click('작업 추가')
  const form = 'form[aria-label="작업 추가"]'
  await change(`${form} input[name=title]`, '외부 작업')
  await change(`${form} textarea[name=description]`, '작업 설명')
  await change(`${form} textarea[name=contribution]`, '맡은 역할')
  await change(`${form} input[name=url]`, 'ftp://example.com')
  async function expectFieldError(name: string, message: string) {
    await click('목록에 추가')
    const field = host.querySelector(`${form} [name=${name}]`)
    const error = host.querySelector(`${form} [role=alert]`)
    expect(error?.textContent).toContain(message)
    expect(document.activeElement).toBe(field)
    expect(field?.getAttribute('aria-invalid')).toBe('true')
    expect(field?.getAttribute('aria-describedby')).toBe(error?.id)
    expect(host.querySelector('section[aria-label="외부 작업"] li strong')).toBeNull()
  }
  await expectFieldError('url', '작업 주소를 확인해 주세요.')
  await change(`${form} input[name=url]`, 'https://example.com')
  await change(`${form} input[name=image_url]`, 'ftp://example.com/photo.png')
  await expectFieldError('image_url', '이미지 주소를 확인해 주세요.')
  await change(`${form} input[name=image_url]`, 'https://example.com/photo.png')
  await change(`${form} input[name=client_name]`, '고객')
  await change(`${form} textarea[name=feedback]`, '피드백')
  for (const [name, message] of [
    ['assets_consent', '작업물 공개 권한'],
    ['client_name_consent', '고객 이름 공개 동의'],
    ['feedback_consent', '피드백 공개 동의'],
  ] as const) {
    await expectFieldError(name, message)
    await act(async () => host.querySelector<HTMLInputElement>(`${form} input[name=${name}]`)?.click())
  }
  await click('목록에 추가')
  expect(host.querySelector('section[aria-label="외부 작업"] li strong')?.textContent).toBe('외부 작업')
})

it('작업 단계의 미완성 입력을 보존하고 추가·제거를 프로필 저장에 반영한다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/profile')) return json({ ...expert, scope: '로고 1개' })
    if (url.pathname.endsWith('/users/me')) return json(user)
    return json({ items: [] })
  })
  await render('/client-profile', '/client-profile', <ProfileEditor />)
  await click('작업')
  await click('작업 추가')
  const form = 'form[aria-label="작업 추가"]'
  await change(`${form} input[name=title]`, '새 대표작')
  await click('미리보기로')
  await click('프로필 저장')
  expect(writes('/profile')).toHaveLength(0)
  expect(host.querySelector('nav[aria-label="프로필 편집 단계"] [aria-current="step"]')?.textContent).toBe('작업')
  expect(host.querySelector<HTMLInputElement>(`${form} input[name=title]`)?.value).toBe('새 대표작')
  await change(`${form} textarea[name=description]`, '고객 작업 설명')
  await change(`${form} textarea[name=contribution]`, '담당 범위')
  await change(`${form} input[name=url]`, 'https://example.com/work')
  await act(async () => host.querySelector<HTMLInputElement>(`${form} input[name=assets_consent]`)?.click())
  await click('목록에 추가')
  expect(profilePreview()?.textContent).toContain('새 대표작')
  await click('미리보기로')
  await click('프로필 저장')
  await vi.waitFor(() => expect(host.textContent).toContain('프로필을 저장했어요.'))
  expect(JSON.parse(String(writes('/profile')[0]?.[1]?.body)).portfolio).toMatchObject([
    { title: '새 대표작', assets_consent: true, url: 'https://example.com/work' },
  ])
  await click('이전 · 작업')
  await clickProfileButton('새 대표작 프로필에서 제거')
  expect(profilePreview()?.textContent).not.toContain('새 대표작')
  await click('미리보기로')
  await click('프로필 저장')
  expect(JSON.parse(String(writes('/profile')[1]?.[1]?.body)).portfolio).toEqual([])
})

it('S7-QA-02 작업 공간을 바꾸면 이전 초대 링크와 양식이 사라진다', async () => {
  respond((url, options) => {
    if (url.pathname.endsWith('/users/me')) return json(user)
    if (url.pathname.endsWith('/workspaces')) return json([workspace, { ...workspace, id: 'other', name: '작업 공간 B' }])
    if (options?.method === 'POST' && url.pathname.endsWith('/invitations')) return json({ token: 'first-link' }, 201)
    return json([])
  })
  await render('/client/team?workspace=ws', '/client/:section', <ClientServicePage />)
  const form = 'form[aria-label="팀원 초대"]'
  await change(`${form} input[name=email]`, 'a@example.com')
  await change(`${form} select[name=role]`, 'viewer')
  await click('초대 링크 만들기')
  expect(host.querySelector<HTMLInputElement>('input[readonly]')?.value).toContain('first-link')
  await change('.cs-workspace select', 'other')
  expect(host.querySelector('input[readonly]')).toBeNull()
  expect(host.querySelector<HTMLInputElement>(`${form} input[name=email]`)?.value).toBe('')
  expect(host.querySelector<HTMLSelectElement>(`${form} select[name=role]`)?.value).not.toBe('viewer')
})

it.each(['quote_superseded', 'quote_recheck_required'])('S7-QA-03 %s 응답 직후 이전 견적 수락을 차단한다', async (code) => {
  const refreshed = deferredResponse()
  let conflict = false
  const quote = {
    id: 'quote', seq: 1, accepted_at: null, preparation: { state: 'ready', readiness_revision: 'old' },
    payload: { amount: '10000', vat: 'excluded', scope: '범위', deliverables: '결과물', revisions: 2 },
  }
  const quoted = { ...inquiry, status: 'quoted', latest_quote_id: 'quote', quotes: [quote] }
  respond((url, options) => {
    if (options?.method === 'POST') {
      conflict = true
      return failure(409, code)
    }
    if (url.pathname.endsWith('/inquiry')) return json(quoted)
    return conflict ? refreshed.response : json([quoted])
  })
  await render('/inquiries?inquiry=inquiry', '/inquiries', <InquiriesView wid="ws" canAccept />)
  const buttonText = '이 견적으로 계약 확정·프로젝트 만들기'
  await act(async () => host.querySelector<HTMLInputElement>('input[name=confirm]')?.click())
  await click(buttonText)
  expect(fetchMock.mock.calls.filter(([url]) => String(url).endsWith('/inquiries?wid=ws'))).toHaveLength(2)
  expect(button(buttonText)?.disabled).toBe(true)
  expect(host.querySelector<HTMLInputElement>('input[name=confirm]')?.checked).toBe(false)
  await act(async () => submit(button(buttonText)?.form))
  expect(writes('/quotes/quote/accept')).toHaveLength(1)
  const newQuote = code === 'quote_superseded'
    ? { ...quote, id: 'quote-new', seq: 2 }
    : { ...quote, preparation: { ...quote.preparation, readiness_revision: 'new' } }
  await refreshed.finish(json([{ ...quoted, latest_quote_id: newQuote.id, quotes: [newQuote] }]))
  expect(button(buttonText)?.disabled).toBe(false)
  expect(host.querySelector<HTMLInputElement>('input[name=confirm]')?.checked).toBe(false)
})

it('클라이언트 프로젝트에는 발행된 청구서의 PDF 링크만 표시한다', async () => {
  const project = {
    id: 'project', name: '프로젝트', can_finance: true, tasks: [], deliveries: [], extra_quotes: [], revisions: {},
    invoices: [
      { id: 'valid', status: 'issued', number: 'INV-1', title: '발행본', total: '1000', paid_amount: '0', balance: '1000' },
      { id: 'cancelled', status: 'cancelled', number: 'INV-2', title: '취소본' },
    ],
  }
  respond((url) => url.pathname.endsWith('/client-service/projects/project') ? json(project) : failure(404))
  await render('/project', '/project', <ClientProjectView id="project" section="finance" />)
  expect(host.textContent).toContain('취소본')
  expect(host.querySelector('a[href$="/invoices/valid/pdf"]')?.textContent).toContain('청구서 PDF 보기')
  expect(host.querySelector('a[href$="/invoices/cancelled/pdf"]')).toBeNull()
})

it('S7-QA-04 추가 견적의 409 오류를 확인 창에 표시하고 프로젝트를 다시 조회한다', async () => {
  const refresh = deferredResponse()
  let conflict = false
  const project = {
    id: 'project', name: '프로젝트', can_terms: true, can_finance: true,
    tasks: [], deliveries: [], invoices: [], revisions: {},
    extra_quotes: [{ id: 'extra', title: '추가 작업', amount: '30000', accepted: false }],
  }
  respond((url, options) => {
    if (url.pathname.endsWith('/extra/accept') && options?.method === 'POST') {
      conflict = true
      return failure(409, 'billing_closed', '정산이 마감됐어요.')
    }
    if (url.pathname.endsWith('/client-service/projects/project')) return conflict ? refresh.response : json(project)
    return failure(404)
  })
  await render('/project', '/project', <ClientProjectView id="project" section="finance" />)
  await click('추가 견적 수락')
  await click('수락하기')
  expect(host.querySelector('dialog [role=alert]')?.textContent).toBe('정산이 마감됐어요.')
  expect(fetchMock.mock.calls.slice(fetchMock.mock.calls.findIndex(([url]) => String(url).endsWith('/extra/accept')) + 1)
    .some(([url]) => String(url).endsWith('/client-service/projects/project'))).toBe(true)
  await refresh.finish(json({ ...project, extra_quotes: [{ ...project.extra_quotes[0], accepted: true }] }))
  expect(button('수락하기')?.disabled).toBe(true)
  expect(button('추가 견적 수락')).toBeUndefined()
})

it('S7-QA-06 핀을 제출하는 동안 추가·수정·삭제를 잠그고 실패하면 초안을 남긴다', async () => {
  const pending = deferredResponse()
  respond((url, options) => {
    if (url.pathname.endsWith('/users/me')) return json(user)
    if (options?.method === 'POST') return pending.response
    return json({ drafts: publicProject.drafts, choice: null })
  })
  await render('/project', '/project', <ClientDraftBoard projectId="project" canApprove />)
  await act(async () => pickPin())
  await change('[aria-label="1번 핀 의견"]', '제출할 핀')
  await click('1개를 수정 요청 1회로 제출')
  expect(host.querySelector<HTMLInputElement>('[aria-label="1번 핀 의견"]')?.disabled).toBe(true)
  expect(host.querySelector('[aria-label="시안에 핀 추가"]')).toBeNull()
  expect(button('삭제')?.disabled).toBe(true)
  await pending.finish(failure(503))
  expect(host.querySelector<HTMLInputElement>('[aria-label="1번 핀 의견"]')?.value).toBe('제출할 핀')
  expect(button('삭제')?.disabled).toBe(false)
})

it('S7-QA-08 열람자 화면에 협의·초안 쓰기 양식이 없다', async () => {
  respond((url) => {
    if (url.pathname.endsWith('/workspaces')) return json([{ ...workspace, role: 'viewer' }])
    if (url.pathname.endsWith('/users/me')) return json(user)
    const sent = { ...inquiry, status: 'sent', messages: [{ id: 'msg', actor_name: '전문가', body: '읽을 수 있는 메시지', created_at: date }] }
    if (url.pathname.endsWith('/inquiry')) return json(sent)
    return json([sent, { ...inquiry, id: 'draft-inquiry', payload: { ...inquiry.payload, title: '읽을 수 있는 초안' } }])
  })
  await render('/client/inquiries?inquiry=inquiry', '/client/:section', <ClientServicePage />)
  expect(host.textContent).toContain('읽을 수 있는 메시지')
  expect(button('메시지 전송')).toBeUndefined()
  await click('의뢰·견적 보기')
  expect(button('초안 저장')).toBeUndefined()
  expect(button('전문가에게 전송')).toBeUndefined()
})

it.each([false, true])('S7-QA-08 초대 미리보기에 의견 작성 권한을 그대로 표시한다 %s', async (canComment) => {
  respond((url) => url.pathname.endsWith('/users/me') ? json(user) : json({
    status: 'pending', invite_kind: 'project_review', target_project_name: '초대 프로젝트',
    email_matches: true, requires_email_verification: false,
    granted_permissions: { can_comment: canComment, can_review: false },
  }))
  await render('/client/invite?token=invite-token', '/client/invite', <ClientInvitePage />)
  const permissions = host.querySelector('[aria-label="초대 사전 정보"]')
  expect(permissions?.textContent).toContain('허용되는 권한')
  expect(permissions?.textContent?.includes('의견 작성')).toBe(canComment)
})

it('S7-QA-09 같은 조건 재검색과 다시 시도 버튼으로 실패한 검색을 재요청한다', async () => {
  let attempts = 0
  respond((url) => {
    if (url.pathname.endsWith('/users/me')) return json(user)
    if (!url.searchParams.has('q')) return json([])
    return ++attempts < 3 ? failure(503) : json([expert])
  })
  await render('/client/experts', '/client/experts', <ExpertsView wid="ws" canInquire />)
  await change('input[name=q]', '브랜드')
  await click('조건으로 찾기')
  expect(button('다시 시도')).toBeTruthy()
  await click('조건으로 찾기')
  expect(attempts).toBe(2)
  await click('다시 시도')
  expect(attempts).toBe(3)
  expect(host.textContent).toContain(expert.name)
})
