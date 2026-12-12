// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { meKey } from '../api/auth'
import { actionQueueKey, clientServiceKey } from '../api/clientService'
import type { ProjectDraft } from '../api/invoices'
import { keys } from '../api/projects'
import { projectCalendarKey, type EventOut } from '../api/projectCalendar'
import { CREATION_JOB_TYPE_HINT } from '../components/CreationJobType'
import { NewProjectDialog } from '../components/ProjectForm'
import { GuestOnly } from '../components/RouteGuards'
import { ClientProjectView } from './ClientProjectView'
import { ContractProjectPage } from './ContractProjectPage'
import { RegisterPage } from './RegisterPage'

let host: HTMLDivElement
let root: Root
let qc: QueryClient
const fetchMock = vi.fn<typeof fetch>()
const postCalls = () => fetchMock.mock.calls.filter(([, req]) => req?.method === 'POST' || req?.method === 'PATCH')
const obligation = { id: 'obligation', title: '최종 원본 제출', due_date: '2026-12-19' }
const previous = { starts: '2026-12-18T01:00:00Z', ends: '2026-12-18T02:00:00Z' }
const proposal: EventOut = {
  id: 'revision', project_id: 'project', project_name: '웹 프로젝트', client_name: '거래처', title: '최종 발표 변경',
  notes: '', starts_at: '2026-12-23T03:00:00Z', ends_at: '2026-12-23T04:00:00Z', visibility: 'shared',
  state: 'pending', responded_by: null, responded_at: null, supersedes_event_id: 'prior',
  previous_starts_at: previous.starts, previous_ends_at: previous.ends,
  source_task_id: 'task', source_task_title: '발표 자료 작업', source_task_due_date: '2026-12-18',
  source_obligation_id: obligation.id, source_obligation_title: obligation.title, source_obligation_due_date: obligation.due_date,
  proposed_due_date: '2026-12-23', created_at: '2026-12-06T01:00:00Z',
}

function LocationProbe() {
  const { pathname, search } = useLocation()
  return <output data-location={pathname + search} />
}

async function render(path: string, page: ReactNode) {
  await act(async () => {
    root.render(<QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{page}<LocationProbe /></MemoryRouter>
    </QueryClientProvider>)
  })
}

function input(label: string, value: string) {
  const field = [...host.querySelectorAll('label')].find((node) => node.textContent === label)?.control
  expect(field).toBeInstanceOf(HTMLInputElement)
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
  field!.dispatchEvent(new Event('input', { bubbles: true }))
}

function control(label: string, tag: 'button' | 'input') {
  const element = tag === 'button'
    ? [...host.querySelectorAll('button')].find((node) => node.textContent === label)
    : [...host.querySelectorAll('label')].find((node) => node.textContent?.trim() === label)?.control
  expect(element).toBeDefined()
  return element!
}

function choose(label: string, value: string) {
  const field = [...host.querySelectorAll('label')].find((node) => node.textContent?.trim().startsWith(label))?.control
  expect(field).toBeInstanceOf(HTMLSelectElement)
  const select = field as HTMLSelectElement
  select.value = value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

async function check(assertion: () => void) {
  await vi.waitFor(async () => { await act(async () => {}); assertion() })
}

beforeEach(() => {
  notifyManager.setScheduler(queueMicrotask)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    configurable: true,
    value(this: HTMLDialogElement) { this.open = true },
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity }, mutations: { gcTime: 0 } } })
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  qc.clear()
  fetchMock.mockReset()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

describe('직군 없이 회원가입', () => {
  it('opens each consent document without submitting or changing the selected consent', async () => {
    await render('/register', <RegisterPage />)
    const terms = control('[필수] 이용약관 동의', 'input') as HTMLInputElement
    const privacy = control('[필수] 개인정보 수집·이용 동의', 'input') as HTMLInputElement
    await act(async () => control('이용약관 보기', 'button').click())
    expect(host.querySelector('dialog[open] h2')?.textContent).toBe('이용약관')
    await act(async () => host.querySelector<HTMLButtonElement>('dialog button[aria-label="닫기"]')?.click())
    await act(async () => control('수집·이용 안내 보기', 'button').click())
    expect(host.querySelector('dialog[open] h2')?.textContent).toBe('개인정보 수집·이용 안내')
    expect(terms.checked).toBe(false)
    expect(privacy.checked).toBe(false)
    expect(postCalls()).toHaveLength(0)
  })

  it.each([
    ['일을 받기 · 내 프리랜서 업무 시작', '/dashboard', false],
    ['나중에 선택', '/dashboard', false],
    ['나중에 선택', '/client/invite?token=test-invite&tab=deliveries', true],
    ['나중에 선택', '/projects/direct?tab=schedule', true],
  ])('%s 가입 후 %s로 이동한다', async (choice, destination, hasNext) => {
    qc.setQueryData(meKey, null)
    fetchMock.mockResolvedValue(Response.json({ preferred_mode: 'freelancer', job_type: null }))
    const next = hasNext ? '?next=' + encodeURIComponent(destination) : ''
    await render('/register' + next, <Routes>
      <Route element={<GuestOnly />}><Route path="/register" element={<RegisterPage />} /></Route>
      <Route path="*" element={<p>가입 완료</p>} />
    </Routes>)
    expect(host.querySelector('select')).toBeNull()
    if (hasNext) expect(host.querySelector('a[href^="/login"]')?.getAttribute('href')).toBe('/login' + next)
    if (choice === '나중에 선택') {
      const hint = document.getElementById(control(choice, 'input').getAttribute('aria-describedby') ?? '')
      expect(hint?.textContent).toContain('초대 링크가 있으면 가입 후 초대 화면으로 돌아가요.')
      expect(hint?.textContent).toContain('홈 대시보드에서 시작하며, 언제든 프리랜서 업무나 의뢰 공간을 선택할 수 있어요.')
    }
    await act(async () => {
      control(choice, 'input').click()
      input('이름', '홍길동')
      input('이메일', 'test@example.test')
      input('비밀번호', 'test-pass')
      control('[필수] 이용약관 동의', 'input').click()
      control('[필수] 개인정보 수집·이용 동의', 'input').click()
    })
    await act(async () => control('계정 만들기', 'button').click())
    await check(() => expect(host.querySelector('output')?.dataset.location).toBe(destination))
    expect(postCalls()).toHaveLength(1)
    expect(postCalls()[0]?.[0]).toBe('/api/v1/auth/register')
    expect(JSON.parse(String(postCalls()[0]?.[1]?.body))).toMatchObject({ job_type: null, preferred_mode: 'freelancer' })
  })
})

describe('첫 프로젝트 직군 선택', () => {
  it('계약 기반 초안의 직군을 비우면 상단 미확정 목록에 표시하고 직군 필드로 이동한다', async () => {
    const draft: ProjectDraft = {
      contract_id: 'contract', contract_title: '디자인 계약', version_no: 1, name: '브랜드 디자인',
      client_id: 'client', job_type: 'design', start_date: null, due_date: null, contract_amount: '100000',
      payment_terms_text: null, payment_terms: [{ stage: 'balance', label: '잔금', amount: '100000', requirement: null, seq: 1 }],
      tasks: [], linked_project_id: null,
    }
    qc.setQueryData(meKey, { job_type: null })
    qc.setQueryData(keys.clients, [{ id: 'client', name: '거래처' }])
    qc.setQueryData(keys.projectList('all'), { items: [] })
    fetchMock.mockImplementation(async (url) => {
      if (url === '/api/v1/contracts/contract/project-draft') return Response.json(draft)
      throw new Error(String(url))
    })
    await render('/contracts/contract/project', <Routes>
      <Route path="/contracts/:contractId/project" element={<ContractProjectPage />} />
    </Routes>)
    await check(() => expect(host.querySelector('#project-job-type')).toBeInstanceOf(HTMLSelectElement))
    const jobSelect = host.querySelector<HTMLSelectElement>('#project-job-type')!
    const submit = control('확인하고 프로젝트 생성', 'button') as HTMLButtonElement
    await act(async () => control('청구 단계별 금액과 청구할 시점을 확인했습니다', 'input').click())
    expect(submit.disabled).toBe(false)
    await act(async () => choose('직업군', ''))
    expect(submit.disabled).toBe(true)
    expect(host.querySelector('.form-problems li')?.textContent).toBe(CREATION_JOB_TYPE_HINT)
    jobSelect.scrollIntoView = vi.fn()
    await act(async () => control('미확정 1건 남음', 'button').click())
    const jobTypeCombobox = host.querySelector('button[role="combobox"][aria-label="직업군 · 프로젝트 기본 양식"]')
    expect(document.activeElement).toBe(jobTypeCombobox)
    await act(async () => choose('직업군', 'dev'))
    expect(host.querySelector('.form-problems')).toBeNull()
    expect(submit.disabled).toBe(false)
  })

  it('계약서 작업을 미리 채우고 확인 화면에 남긴 편집 작업만 저장한다', async () => {
    const draft: ProjectDraft = {
      contract_id: 'contract', contract_title: '웹 계약', version_no: 1, name: '웹사이트 제작',
      client_id: null, job_type: 'design', start_date: null, due_date: null, contract_amount: '100000',
      payment_terms_text: null, payment_terms: [{ stage: 'balance', label: '잔금', amount: '100000', requirement: null, seq: 1 }],
      tasks: [
        { title: '모바일 시안', label: '디자인', due_date: null },
        { title: '반응형 웹 구현', label: '개발', due_date: null },
      ],
      linked_project_id: null,
    }
    qc.setQueryData(meKey, { job_type: 'design' })
    qc.setQueryData(keys.clients, [{ id: 'unrelated', name: '다른 거래처' }, { id: 'client', name: '계약 거래처' }])
    qc.setQueryData(keys.projectList('all'), { items: [] })
    fetchMock.mockImplementation(async (url) => {
      if (url === '/api/v1/contracts/contract/project-draft') return Response.json(draft)
      if (url === '/api/v1/contracts/contract/project') return Response.json({ id: 'new-project' })
      throw new Error(String(url))
    })
    await render('/contracts/contract/project', <Routes>
      <Route path="/contracts/:contractId/project" element={<ContractProjectPage />} />
      <Route path="/projects/:id" element={<p>생성 완료</p>} />
    </Routes>)
    await check(() => expect(host.querySelector('#project-client')).toBeInstanceOf(HTMLSelectElement))
    const submit = control('확인하고 프로젝트 생성', 'button') as HTMLButtonElement
    await act(async () => control('청구 단계별 금액과 청구할 시점을 확인했습니다', 'input').click())
    expect(submit.disabled).toBe(true)
    const taskFields = host.querySelectorAll<HTMLInputElement>('.edit-rows input[aria-label="작업명"]')
    expect([...taskFields].map((field) => field.value)).toEqual(['모바일 시안', '반응형 웹 구현'])
    await act(async () => {
      choose('등록된 거래처', 'client')
      taskFields[0]!.closest('li')?.querySelector<HTMLButtonElement>('button[aria-label="작업 삭제"]')?.click()
    })
    const taskTitle = host.querySelector<HTMLInputElement>('input[aria-label="작업명"]')!
    expect(taskTitle.value).toBe('반응형 웹 구현')
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(taskTitle, '반응형 웹 구현 및 확인')
      taskTitle.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => submit.click())
    await check(() => expect(host.querySelector('output')?.dataset.location).toBe('/projects/new-project'))
    const createRequest = postCalls().find(([url]) => url === '/api/v1/contracts/contract/project')
    expect(JSON.parse(String(createRequest?.[1]?.body))).toMatchObject({
      client_id: 'client',
      tasks: [{ title: '반응형 웹 구현 및 확인', label: '개발', due_date: null }],
    })
  })

  it.each([false, true])('기본 직군 저장 선택 %s에 맞춰 생성 후 PATCH를 보낸다', async (remember) => {
    qc.setQueryData(keys.clients, [])
    fetchMock.mockImplementation(async (url, request) => {
      if (request?.method === 'POST') return Response.json({ id: 'new-project' })
      if (request?.method === 'PATCH') return Response.json({ job_type: 'design' })
      if (url === '/api/v1/clients') return Response.json([])
      throw new Error(String(url))
    })
    await render('/projects', <Routes>
      <Route path="/projects" element={<NewProjectDialog defaultJobType={null} onClose={() => {}} />} />
      <Route path="/projects/:id" element={<p>생성 완료</p>} />
    </Routes>)
    const checkbox = control('이 직군을 내 기본 직군으로도 저장', 'input') as HTMLInputElement
    expect(checkbox.checked).toBe(false)
    expect(host.textContent).toContain('이 프로젝트의 직군을 선택해 주세요')
    await act(async () => {
      input('프로젝트명', '첫 프로젝트')
      input('거래처 이름', '거래처')
      control('프로젝트 만들기', 'button').click()
    })
    expect(postCalls()).toHaveLength(0)
    await act(async () => {
      choose('직업군', 'design')
      if (remember) checkbox.click()
    })
    await act(async () => control('프로젝트 만들기', 'button').click())
    expect(postCalls()).toHaveLength(0)
    await act(async () => control('나중에 입력하고 저장', 'button').click())
    await check(() => expect(host.querySelector('output')?.dataset.location).toBe('/projects/new-project'))
    expect(postCalls().map(([url, req]) => [url, req?.method])).toEqual(remember
      ? [['/api/v1/projects', 'POST'], ['/api/v1/users/me', 'PATCH']]
      : [['/api/v1/projects', 'POST']])
    expect(JSON.parse(String(postCalls()[0]?.[1]?.body))).toMatchObject({ job_type: 'design' })
    if (remember) expect(JSON.parse(String(postCalls()[1]?.[1]?.body))).toEqual({ job_type: 'design' })
  })

  it('수정 횟수를 정하지 않아도 프로젝트를 만들 수 있다', async () => {
    qc.setQueryData(keys.clients, [])
    qc.setQueryData(meKey, { job_type: 'design' })
    fetchMock.mockImplementation(async (url, request) => {
      if (request?.method === 'POST') return Response.json({ id: 'new-project' })
      if (url === '/api/v1/clients') return Response.json([])
      throw new Error(String(url))
    })
    await render('/projects', <Routes>
      <Route path="/projects" element={<NewProjectDialog defaultJobType="design" onClose={() => {}} />} />
      <Route path="/projects/:id" element={<p>생성 완료</p>} />
    </Routes>)
    expect(host.textContent).toContain('계약 조건과 작업 세부 사항')
    expect(host.querySelector('input[name="revision-policy"]:checked')).toHaveProperty('value', 'unspecified')
    await act(async () => {
      input('프로젝트명', '첫 프로젝트')
      input('거래처 이름', '거래처')
      control('프로젝트 만들기', 'button').click()
    })
    expect(postCalls()).toHaveLength(0)
    await act(async () => control('나중에 입력하고 저장', 'button').click())
    await check(() => expect(postCalls()).toHaveLength(1))
    expect(JSON.parse(String(postCalls()[0]?.[1]?.body))).toMatchObject({
      revision_policy: 'unspecified', included_revisions: null, use_template: false,
    })
  })
})

describe('프로젝트 입력 오류와 선택 항목 확인', () => {
  async function openForm() {
    qc.setQueryData(keys.clients, [])
    fetchMock.mockImplementation(async (_url, request) => request?.method === 'POST'
      ? Response.json({ id: 'new-project' }) : Response.json([]))
    await render('/projects', <NewProjectDialog defaultJobType="education" onClose={() => {}} />)
    await act(async () => {
      input('프로젝트명', '서비스 기획 교육')
      input('거래처 이름', '검수 거래처')
    })
  }

  it('8자리 날짜를 변환하고 선택 항목 확인 취소 시 입력을 보존하며 승인 후 한 번만 생성한다', async () => {
    await openForm()
    await act(async () => input('최종 납기 (선택)', '20270101'))
    await act(async () => control('프로젝트 만들기', 'button').click())
    expect(postCalls()).toHaveLength(0)
    expect(host.textContent).toContain('완료하시겠습니까?')
    expect(host.textContent).not.toContain('아직 입력하지 않은 선택 항목')
    await act(async () => control('돌아가서 입력', 'button').click())
    expect(host.querySelector('details')?.open).toBe(true)
    const start = [...host.querySelectorAll('label')].find((label) => label.textContent === '시작일 (선택)')!
    expect(start.parentElement?.classList.contains('field-needs-attention')).toBe(false)
    expect(start.parentElement?.textContent).not.toContain('나중에 작성')
    expect(start.control?.getAttribute('aria-invalid')).toBeNull()
    expect(host.querySelector<HTMLInputElement>('input[placeholder="YYYY-MM-DD"]')?.value).toBe('2027-01-01')
    await act(async () => control('프로젝트 만들기', 'button').click())
    await act(async () => control('나중에 입력하고 저장', 'button').click())
    await check(() => expect(postCalls()).toHaveLength(1))
    expect(JSON.parse(String(postCalls()[0]?.[1]?.body))).toMatchObject({
      due_date: '2027-01-01', start_date: null, usage_scope: null, revision_policy: 'unspecified',
    })
  })

  it('존재하지 않는 날짜와 필수 항목 누락은 구체적으로 표시하고 확인으로 우회하지 못한다', async () => {
    await openForm()
    await act(async () => {
      input('프로젝트명', '')
      input('최종 납기 (선택)', '20270230')
    })
    await act(async () => control('프로젝트 만들기', 'button').click())
    expect(postCalls()).toHaveLength(0)
    expect(host.textContent).not.toContain('완료하시겠습니까?')
    expect(host.textContent).toContain('실제 날짜를 입력해 주세요')
    expect(host.querySelectorAll('[aria-invalid="true"]').length).toBe(2)
    expect(document.activeElement).toBe(host.querySelector('[tabindex="-1"][role="alert"]'))
    await act(async () => input('프로젝트명', '다시 입력'))
    expect(host.querySelectorAll('[aria-invalid="true"]').length).toBe(1)
    await act(async () => input('최종 납기 (선택)', '20270228'))
    expect(host.querySelectorAll('[aria-invalid="true"]').length).toBe(0)
  })
})

describe('공유 일정 변경과 연결 기한', () => {
  const month = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit' }).format(new Date())
  const eventsKey = [...projectCalendarKey, 'project', month]
  const projectKey = clientServiceKey('/projects/project')
  const engineKey = ['deal-engine', 'project']
  const project = { id: 'project', name: '웹 프로젝트', deliveries: [], tasks: [], status: 'active', owner: false, can_approve: true }

  it.each([
    { name: '기존 작업 유지', task: 'task', choice: undefined, sentObligation: 'obligation' },
    { name: '기존 작업에서 자동 선택', task: 'task', choice: 'task', sentObligation: undefined },
    { name: '새 작업으로 변경', task: 'new-task', choice: undefined, sentObligation: undefined },
    { name: '원본 작업 해제', task: '', choice: undefined, sentObligation: undefined },
    { name: '새 작업에서 의무 직접 선택', task: 'new-task', choice: 'obligation', sentObligation: 'obligation' },
    { name: '새 작업에서 의무 연결 안 함', task: 'new-task', choice: 'none', sentObligation: null },
  ])('$name 변경 제안의 작업과 의무 값을 구별해 보낸다', async ({ task, choice, sentObligation }) => {
    const date = month + '-15'
    const original = {
      ...proposal, id: 'prior', title: '기존 확정 일정', state: 'accepted', supersedes_event_id: null,
      starts_at: date + 'T01:00:00Z', ends_at: date + 'T02:00:00Z',
    } satisfies EventOut
    const ownerProject = {
      ...project, owner: true, tasks: [
        { id: 'task', title: '기존 작업', due_date: date, client_visible: true },
        { id: 'new-task', title: '새 작업', due_date: date, client_visible: true },
      ],
    }
    qc.setQueryData(eventsKey, [original])
    qc.setQueryData(projectKey, ownerProject)
    qc.setQueryData(engineKey, { obligations: [obligation] })
    qc.setQueryData(clientServiceKey('/projects/project/professional-records'), { records: [] })
    fetchMock.mockImplementation(async (url, request) => {
      if (request?.method === 'POST') return Response.json(proposal)
      if (String(url).startsWith('/api/v1/project-calendar?')) return Response.json([proposal])
      if (url === '/api/v1/client-service/projects/project') return Response.json(ownerProject)
      throw new Error(String(url))
    })
    await render('/projects/project?tab=schedule', <ClientProjectView id="project" embedded section="schedule" />)
    await act(async () => host.querySelector<HTMLButtonElement>('button.calendar-event[aria-label^="기존 확정 일정"]')!.click())
    await act(async () => control('변경 제안', 'button').click())
    const obligationInput = host.querySelector<HTMLSelectElement>('[name=source_obligation_id]')!
    expect(obligationInput.value).toBe(obligation.id)
    expect([...obligationInput.options].find((option) => option.value === 'task')?.text).toBe('작업에 연결된 항목 사용')
    await act(async () => {
      choose('연결할 원본 작업', task)
      if (choice) choose('연결 계약 항목', choice)
    })
    if (task !== 'task' && !choice) expect(obligationInput.value).toBe('task')
    await act(async () => control('변경 제안 보내기', 'button').click())
    await check(() => expect(postCalls()[0]?.[0]).toBe('/api/v1/projects/project/calendar-events/prior/revision'))
    const body = JSON.parse(String(postCalls()[0]?.[1]?.body))
    expect(body.source_task_id).toBe(task || null)
    if (sentObligation === undefined) expect(body).not.toHaveProperty('source_obligation_id')
    else expect(body.source_obligation_id).toBe(sentObligation)
    await check(() => expect(host.querySelector('dialog')).toBeNull())
  })

  it('일정 확인 권한만 있으면 변경 정보를 볼 수 있고 결정 버튼은 숨긴다', async () => {
    qc.setQueryData(eventsKey, [proposal])
    qc.setQueryData(projectKey, { ...project, can_approve: false })
    qc.setQueryData(clientServiceKey('/projects/project/professional-records'), { records: [] })
    await render('/client/projects/project?tab=schedule', <ClientProjectView id="project" />)
    await act(async () => control('제안 확인', 'button').click())
    const dialog = host.querySelector('dialog')!
    expect(dialog.textContent).toContain('수락 시 반영 예정 기한 2026-12-23')
    const labels = [...dialog.querySelectorAll('button')].map((node) => node.textContent)
    expect(labels).not.toContain('일정 수락')
    expect(labels).not.toContain('거절')
    expect(postCalls()).toHaveLength(0)
  })

  it.each(['accepted', 'declined'] as const)('변경 전후 정보 확인 후 %s 처리 시 관련 쿼리를 갱신한다', async (decision) => {
    const invalidate = vi.spyOn(qc, 'invalidateQueries')
    qc.setQueryData(eventsKey, [proposal])
    qc.setQueryData(projectKey, project)
    qc.setQueryData(clientServiceKey('/projects/project/professional-records'), { records: [] })
    qc.setQueryData(engineKey, { obligations: [obligation] })
    qc.setQueryData(keys.tasks('project'), [])
    qc.setQueryData(actionQueueKey, [])
    const decidedEvent = {
      ...proposal,
      state: decision,
      starts_at: month + '-23T03:00:00Z',
      ends_at: month + '-23T04:00:00Z',
    }
    fetchMock.mockImplementation(async (url, request) => {
      if (request?.method === 'POST') return Response.json(decidedEvent)
      if (String(url).startsWith('/api/v1/project-calendar?')) {
        return Response.json(decision === 'accepted' ? [decidedEvent] : [])
      }
      if (url === '/api/v1/client-service/projects/project') return Response.json(project)
      throw new Error(String(url))
    })
    await render('/client/projects/project?tab=schedule', <ClientProjectView id="project" />)
    const verifyDetails = (element: ParentNode & Node) => {
      expect(element.textContent).toMatch(/기존 확정 시간.*2026\. 12\. 18\..*10:00.*11:00.*제안 시간.*2026\. 12\. 23\..*12:00.*13:00/)
      expect(element.textContent).toContain('발표 자료 작업 · 현재 기한 2026-12-18')
      expect(element.textContent).toContain('최종 원본 제출 · 현재 기한 2026-12-19')
      expect(element.textContent).toContain('수락 시 반영 예정 기한 2026-12-23')
    }
    verifyDetails(host.querySelector('article')!)
    await act(async () => control('제안 확인', 'button').click())
    verifyDetails(host.querySelector('dialog')!)
    expect(host.querySelector('dialog')?.textContent).toContain('수락 전까지 기존 일정이 유지됩니다.')
    await act(async () => control(decision === 'accepted' ? '일정 수락' : '거절', 'button').click())
    await check(() => expect(host.querySelector('dialog')).toBeNull())
    expect(postCalls()[0]?.[0]).toBe('/api/v1/projects/project/calendar-events/revision/decision')
    expect(JSON.parse(String(postCalls()[0]?.[1]?.body))).toEqual({ decision })
    for (const queryKey of [projectCalendarKey, engineKey, keys.tasks('project'), actionQueueKey, projectKey]) {
      expect(invalidate).toHaveBeenCalledWith({ queryKey })
    }
    expect(qc.getQueryState(engineKey)?.isInvalidated).toBe(true)
    if (decision === 'accepted') {
      const eventButton = host.querySelector<HTMLButtonElement>('button.calendar-event[aria-label^="최종 발표 변경"]')
      expect(eventButton).not.toBeNull()
      await act(async () => eventButton!.click())
      const detail = host.querySelector('dialog')?.textContent
      expect(detail).toContain('고객 공유 · 확정')
      expect(detail).not.toContain('수락 전까지 기존 일정이 유지됩니다.')
      expect(detail).not.toContain('수락 시 반영 예정 기한')
    }
  })
})
