// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { analysisKeys, type AnalysisView, type LlmStatus } from '../api/analysis'
import { sessionStorageKey, syncSessionAcrossTabs, type User } from '../api/auth'
import type { ContractDetail } from '../api/contracts'
import { aiCreditsKey, type AiCreditSummary, type AiDraft, type AiProjectDraft } from '../api/dealEngine'
import { keys } from '../api/projects'
import { AiManagerWidget, openAiManager } from '../components/AiManagerWidget'
import { AnalysisCard } from '../components/AnalysisCard'
import { ContractAiWorkspace } from '../components/ContractAiWorkspace'
import { ContractToast } from '../components/Toast'
import { onAppToast, showToast } from '../lib/toast'
import { SettingsPage } from './SettingsPage'

const USER: User = {
  id: 'u-credit-1',
  email: 'credit@example.com',
  name: '김프리',
  job_type: 'design',
  preferred_mode: 'freelancer',
  default_llm_mode: 'commercial',
  commercial_llm_model: null,
  commercial_llm_api_base: null,
  has_commercial_llm_api_key: false,
  local_llm_model: null,
  local_llm_api_base: null,
  has_local_llm_api_key: false,
  llm_models: [],
  issuer_name: '김프리',
  issuer_display_name: null,
  issuer_contact: null,
  issuer_email: null,
  issuer_phone: null,
  bank_name: null,
  bank_account: null,
  bank_account_holder: null,
  profile_urls: [],
  has_resident_number: false,
  resident_first_six: null,
  resident_seventh: null,
  email_verified: true,
  email_verified_at: '2026-12-01T00:00:00Z',
}

const SAMPLE_CREDITS: AiCreditSummary = {
  balance: 27,
  initial_grant: 30,
  costs: { ai_chat: 1, extract_brief: 2, project_draft: 2, contract_analysis: 3 },
  has_server_ai: true,
  active_model: 'gemini-2.5-flash',
  using_personal_key: false,
  ledger: [
    {
      id: 'l-2',
      delta: -3,
      balance_after: 27,
      action_kind: 'contract_analysis',
      label: '계약서 독소조항 분석',
      project_id: null,
      note: '계약서 독소조항 분석',
      created_at: '2026-12-07T04:30:00Z',
    },
    {
      id: 'l-1',
      delta: 30,
      balance_after: 30,
      action_kind: 'signup_bonus',
      label: '가입 기본 지급',
      project_id: null,
      note: '가입 기본 제공 30크레딧',
      created_at: '2026-12-07T04:00:00Z',
    },
  ],
}

function makeQc() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(aiCreditsKey, SAMPLE_CREDITS)
  return qc
}

function renderSettings(qc: QueryClient) {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/settings#ai']}>
        <Routes>
          <Route element={<Outlet context={USER} />}>
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('AI 크레딧 원장 및 AI 매니저 자유 대화 UI', () => {
  it('공자는 탭 없이 단일 입력창, 잔여 크레딧, 빠른 실행을 보여준다', () => {
    const qc = makeQc()
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AiManagerWidget user={USER} defaultOpen />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('공자')
    expect(html).toContain('크레딧 27')
    expect(html).not.toContain('role="tablist"')
    expect(html).not.toContain('요구서 내용은 AI 분석에 사용돼요')
    expect(html).toContain('<textarea')
    expect(html).toContain('공자에게 보낼 메시지')
    expect(html).not.toContain('초안 추출')
    expect(html).not.toContain('gemini-2.5-flash')
    expect(html).toContain('이번 달 미수금 얼마야?')
    expect(html).toContain('내일 오후 3시 미팅 일정 추가해 줘')
    expect(html).toContain('이번 주 마감 일정 알려줘')
  })

  it('기본 모드에서도 무료 일정 추가 예시를 보여준다', () => {
    const qc = makeQc()
    qc.setQueryData(aiCreditsKey, { ...SAMPLE_CREDITS, balance: 0 })
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <AiManagerWidget user={USER} defaultOpen />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('기본 모드 (무료)')
    expect(html).toContain('내일 오후 3시 미팅 일정 추가해 줘')
    expect(html).toContain('이번 달 미수금 얼마야?')
  })

  it('SettingsPage는 서비스 AI 크레딧 잔액·차감 기준·사용 원장만 보여주고 개인 API 키 입력은 노출하지 않는다', () => {
    const html = renderSettings(makeQc())
    expect(html).toContain('AI 크레딧')
    expect(html).toContain('공자 AI 활성')
    expect(html).toContain('27')
    expect(html).toContain('/ 30 크레딧')
    expect(html).toContain('공자 질문 1크레딧')
    expect(html).toContain('요구서 할 일 추출 2크레딧')
    expect(html).toContain('프로젝트 AI 초안 2크레딧')
    expect(html).toContain('계약 조건 검토 3크레딧')
    expect(html).toContain('계약서 독소조항 분석')
    expect(html).toContain('가입 기본 제공 30크레딧')
    expect(html).not.toContain('API Key')
    expect(html).not.toContain('본인 API 키')
    expect(html).not.toContain('모델 추가')
  })

  it('잔액 조회 중에는 잔액이나 사용 내역을 지어내지 않는다', () => {
    const html = renderSettings(new QueryClient())
    expect(html).toContain('잔액 확인 중…')
    expect(html).not.toContain('잔여 크레딧')
    expect(html).not.toContain('/ 30 크레딧')
    expect(html).not.toContain('최근 사용 내역')
  })

  it.each([
    [false, '서비스 AI 미연결'],
    [true, '남은 크레딧 없음'],
  ])('서비스 연결(%s)과 크레딧 소진을 구분한다', (connected, label) => {
    const qc = makeQc()
    qc.setQueryData(aiCreditsKey, { ...SAMPLE_CREDITS, balance: 0, has_server_ai: connected, ledger: [] })
    expect(renderSettings(qc)).toContain(label)
  })
})

describe('공자 AI 작업 흐름', () => {
  const projects = {
    items: [
      { id: 'A', name: '프로젝트 A', client: { name: '고객 A' } },
      { id: 'B', name: '프로젝트 B', client: { name: '고객 B' } },
    ],
    total: 2,
  }
  const draft: AiDraft = {
    id: 'draft-1', project_id: 'A', event_kind: 'requirements_to_tasks', status: 'suggested',
    source_scope_version_id: null, source_delivery_version_id: null, mode: 'rule_fallback',
    summary: '요구서에 할 일이 있어요.', created_at: '2026-12-07T09:30:00Z', citations: [],
    items: [
      { id: 'dated', classification: 'action_task', title: '시안 전달', rationale: '', source_ref: '', selected: true, deadline: '2026-12-09' },
      { id: 'undated', classification: 'action_task', title: '파일 정리', rationale: '', source_ref: '', selected: false },
    ],
  }
  const contract: ContractDetail = {
    id: 'c-1', title: '테스트 계약서', status: 'ready', job_type: 'design', client: null,
    version_id: 'v-1', version_no: 1, failure_reason: null, page_count: 1, uploaded_at: '2026-12-07T09:30:00Z',
    file: { name: '계약서.pdf', size_bytes: 80 }, job: null, fields: [], pages: [],
  }
  let host: HTMLDivElement
  let root: Root
  let qc: QueryClient

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    notifyManager.setScheduler(queueMicrotask)
    host = document.body.appendChild(document.createElement('div'))
    root = createRoot(host)
    qc = makeQc()
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    host.remove()
    qc.clear()
    vi.unstubAllGlobals()
    notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  })

  function render(content: ReactNode) {
    return act(async () => root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>{content}</MemoryRouter>
      </QueryClientProvider>,
    ))
  }

  function button(label: string) {
    const control = [...host.querySelectorAll('button')].find((element) => element.textContent === label)
    if (!control) throw new Error(`버튼을 찾지 못했어요. ${label}`)
    return control
  }

  it('SMTP 인증 요청이 성공하면 메일함을 확인하라는 안내를 보여준다', async () => {
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path) => Response.json(
      path === '/api/v1/auth/email-verification/requests'
        ? { email: USER.email, delivery_channel: 'smtp' }
        : { email: USER.email, email_verified: false },
    )))
    await render(<Routes>
      <Route element={<Outlet context={USER} />}>
        <Route index element={<SettingsPage />} />
      </Route>
    </Routes>)
    await act(async () => button('이메일 인증 요청').click())
    const card = host.querySelector('[aria-label="이메일 인증"]')
    expect(card?.textContent).toContain('인증 메일을 보냈어요. 메일함을 확인해 주세요.')
  })

  const composerLabel = '공자에게 보낼 메시지'

  function input(label: string) {
    const control = host.querySelector<HTMLInputElement | HTMLTextAreaElement>(`input[aria-label="${label}"], textarea[aria-label="${label}"]`)
    if (!control) throw new Error(`입력란을 찾지 못했어요. ${label}`)
    return control
  }

  function typeText(label: string, value: string) {
    const control = input(label)
    return act(async () => {
      const prototype = control instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
      Object.getOwnPropertyDescriptor(prototype, 'value')?.set?.call(control, value)
      control.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }

  function sendMessage() {
    return act(async () => host.querySelector<HTMLButtonElement>('[aria-label="전송"]')?.click())
  }

  function selectProject(id: string) {
    return act(async () => {
      const control = host.querySelector<HTMLSelectElement>('#ai-widget-project')!
      control.value = id
      control.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  function dragFile(target: EventTarget, type: string, file: File, relatedTarget: EventTarget | null = null) {
    const event = new MouseEvent(type, { bubbles: true, cancelable: true, relatedTarget })
    Object.defineProperty(event, 'dataTransfer', {
      value: { types: ['Files'], files: type === 'drop' ? [file] : [] },
    })
    target.dispatchEvent(event)
    return event
  }

  function chooseFile(file: File) {
    return act(async () => {
      const control = input('요구서 파일 선택')
      Object.defineProperty(control, 'files', { configurable: true, value: [file] })
      control.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }

  it.each(['드롭', '파일 선택'])('%s으로 첨부할 때 질문을 작업 초안 요청에 함께 보낸다', async (method) => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    const fetchMock = vi.fn<typeof fetch>(async (path) =>
      path === '/api/v1/ai/project-draft'
        ? Response.json({ error: { code: 'validation_error' } }, { status: 422 })
        : Response.json(SAMPLE_CREDITS),
    )
    vi.stubGlobal('fetch', fetchMock)
    await render(<AiManagerWidget user={USER} defaultOpen />)
    const requestText = '이 파일 내용을 정리해 줘'
    const file = new File(['웹사이트 제작'], 'super-b.txt')
    await typeText(composerLabel, requestText)
    if (method === '드롭') {
      const popup = host.querySelector('.ai-chat-popup')!
      await act(async () => { dragFile(popup, 'drop', file) })
    } else {
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="요구서 파일 첨부"]')?.click())
      await chooseFile(file)
    }
    expect(host.querySelector('.ai-chat-foot [aria-pressed]')).toBeNull()
    expect(input(composerLabel).value).toBe(requestText)
    await sendMessage()
    const form = fetchMock.mock.calls.find(([path]) => path === '/api/v1/ai/project-draft')?.[1]?.body
    if (!(form instanceof FormData)) throw new Error('파일과 텍스트를 담은 FormData가 필요해요.')
    expect(form.get('source_text')).toBe(requestText)
    expect(form.get('file')).toBe(file)
    expect(input(composerLabel).value).toBe(requestText)
    expect(host.querySelector('.ai-attached-file')?.textContent).toContain(file.name)
  })

  it('프로젝트 없이 파일과 텍스트를 분석하고 편집한 초안으로 새 프로젝트를 만든다', async () => {
    const created = { id: 'super-b', name: '수퍼비 웹사이트' }
    const projectDraft: AiProjectDraft = {
      project_name: '수퍼비', client_name: '수퍼비', job_type: 'design', due_date: '2026-12-30',
      contract_amount: '0', summary: '웹사이트 제작 요청이에요.', mode: 'llm',
      model_id: 'test-model', credits_used: 2, credits_remaining: 25,
      tasks: [
        { id: 'design', title: '시안 전달', classification: 'action_task', rationale: '첫 시안', deadline: '2026-12-15', selected: true },
        { id: 'question', title: '문구 확인', classification: 'open_question', rationale: '', selected: true },
      ],
    }
    let applied = false
    let draftRequests = 0
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/ai/project-draft') {
        draftRequests += 1
        if (draftRequests === 1) {
          return Response.json({ error: { code: 'file_too_large', message: '요구서 파일은 10MB 이하로 올려 주세요.' } }, { status: 413 })
        }
        return Response.json(projectDraft)
      }
      if (path === '/api/v1/ai/project-draft/apply') {
        applied = true
        return Response.json({
          project_id: created.id, project_name: created.name, client_name: '수퍼비 스튜디오',
          created_task_ids: ['task-1'], dated_task_count: 1, href: '/projects/super-b',
        })
      }
      if (path === '/api/v1/projects?limit=100&status=active') {
        return Response.json(applied ? { items: [created, ...projects.items], total: 3 } : projects)
      }
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      return Response.json(path === '/api/v1/projects/super-b' ? created : {})
    })
    vi.stubGlobal('fetch', fetchMock)
    qc.setQueryData(keys.projectList('active'), projects)

    await render(<AiManagerWidget user={USER} defaultOpen />)
    await selectProject('')
    const file = new File(['웹사이트 제작'], 'super-b.txt')
    await chooseFile(file)
    const requestText = '이걸로 수퍼비라는 프로젝트 만들어줘'
    await typeText(composerLabel, requestText)
    await sendMessage()
    expect(host.textContent).toContain('10MB 이하')
    expect(input(composerLabel).value).toBe(requestText)
    expect(host.querySelector('.ai-attached-file')?.textContent).toContain(file.name)
    await sendMessage()

    const draftCalls = fetchMock.mock.calls.filter(([path]) => path === '/api/v1/ai/project-draft')
    expect(draftCalls).toHaveLength(2)
    const draftRequest = draftCalls[1]?.[1]
    expect(draftRequest).toMatchObject({ method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } })
    const form = draftRequest?.body
    if (!(form instanceof FormData)) throw new Error('파일과 텍스트를 담은 FormData가 필요해요.')
    expect(form.get('file')).toBe(file)
    expect(form.get('source_text')).toBe(requestText)
    expect(host.textContent).toContain('새 프로젝트 초안')
    expect(host.textContent).toContain(projectDraft.summary)
    expect(host.textContent).toContain('2크레딧 사용')
    expect(host.textContent).toContain('작업 보드 2건 · 달력 마감일 1건')
    expect(input(composerLabel).value).toBe('')
    expect(host.querySelector('[aria-label="첨부 파일 제거"]')).toBeNull()
    expect(input('프로젝트명').value).toBe('수퍼비')
    expect(input('거래처').value).toBe('수퍼비')
    expect(input('최종 마감').value).toBe('2026-12-30')
    expect(input('계약 금액').value).toBe('')

    await typeText('프로젝트명', created.name)
    await typeText('거래처', '수퍼비 스튜디오')
    const question = [...host.querySelectorAll('label')].find((label) => label.textContent?.includes('문구 확인'))
    await act(async () => question?.querySelector('input')?.click())
    expect(host.textContent).toContain('작업 보드 1건 · 달력 마감일 1건')
    const applyButton = button('프로젝트 만들고 작업 1건 등록')
    const amountError = '숫자만 원 단위로 입력해 주세요 (예: 2,500,000)'
    for (const invalid of ['250만원', '1.5', '-250', '123456789012345']) {
      await typeText('계약 금액', invalid)
      expect(host.querySelector('[role="alert"]')?.textContent).toBe(amountError)
      expect(applyButton.disabled).toBe(true)
      await act(async () => applyButton.click())
    }
    expect(fetchMock.mock.calls.some(([path]) => path === '/api/v1/ai/project-draft/apply')).toBe(false)
    await typeText('계약 금액', '2,500,000원')
    expect(host.textContent).not.toContain(amountError)
    expect(applyButton.disabled).toBe(false)
    await act(async () => button('프로젝트 만들고 작업 1건 등록').click())
    const applyRequest = fetchMock.mock.calls.find(([path]) => path === '/api/v1/ai/project-draft/apply')?.[1]
    expect(applyRequest?.method).toBe('POST')
    expect(JSON.parse(String(applyRequest?.body))).toEqual({
      name: created.name, client_name: '수퍼비 스튜디오', due_date: '2026-12-30',
      job_type: 'design', contract_amount: '2500000',
      tasks: [{ title: '시안 전달', due_date: '2026-12-15', memo: '첫 시안' }],
    })
    expect(host.querySelector<HTMLSelectElement>('#ai-widget-project')?.value).toBe(created.id)
    expect(host.querySelector('.ai-extract-done a[href="/projects/super-b"]')?.textContent).toBe('작업 보드 보기')
    expect(host.textContent).toContain('수퍼비 웹사이트 프로젝트를 만들고 작업 1건을 등록했어요.')
    expect(host.querySelectorAll('.ai-chat-body a[href="/projects/super-b"]')).toHaveLength(1)
  })

  it('채팅 입력란에 놓은 일반 텍스트의 기본 동작을 유지한다', async () => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    await render(<AiManagerWidget user={USER} defaultOpen />)

    const event = new Event('drop', { bubbles: true, cancelable: true })
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['text/plain'], files: [] } })
    await act(async () => { input(composerLabel).dispatchEvent(event) })

    expect(event.defaultPrevented).toBe(false)
  })

  it('선택한 프로젝트가 활성 목록에서 사라지면 남은 프로젝트나 일반 대화로 보낸다', async () => {
    const projectListKey = keys.projectList('active')
    qc.setQueryData(projectListKey, projects)
    const requests: unknown[] = []
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path, init) => {
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (path !== '/api/v1/ai/chat') return Response.json({})
      const request = JSON.parse(String(init?.body))
      requests.push(request)
      const activeProjects = qc.getQueryData<typeof projects>(projectListKey)?.items ?? []
      if (request.project_id && !activeProjects.some((project) => project.id === request.project_id)) {
        return Response.json({ error: { code: 'not_found' } }, { status: 404 })
      }
      return Response.json({ reply: '확인했어요', credits_used: 0, links: [] })
    }))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await selectProject('B')
    await selectProject('A')

    await act(async () => {
      qc.setQueryData(projectListKey, { items: projects.items.slice(1), total: 1 })
    })
    await typeText(composerLabel, '프로젝트 일정은 언제인가요?')
    await sendMessage()
    expect(requests[0]).toMatchObject({ project_id: 'B' })
    expect(input(composerLabel).value).toBe('')

    await selectProject('')
    await selectProject('B')
    await act(async () => {
      qc.setQueryData(projectListKey, { items: [], total: 0 })
    })
    await typeText(composerLabel, '일반 질문이 있어요')
    await sendMessage()
    expect(requests[1]).toMatchObject({ project_id: null })
    expect(input(composerLabel).value).toBe('')
  })

  it('파일을 채팅창에 드래그하면 버킷이 열리고 TXT를 놓으면 작업 초안에 첨부한다', async () => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    await render(<AiManagerWidget user={USER} defaultOpen />)
    const popup = host.querySelector('.ai-chat-popup')!
    const child = popup.querySelector('.ai-chat-body')!
    const file = new File(['요구서'], 'brief.TXT')

    await act(async () => {
      dragFile(popup, 'dragenter', file)
      dragFile(child, 'dragenter', file)
      dragFile(popup, 'dragleave', file, child)
      expect(dragFile(child, 'dragover', file).defaultPrevented).toBe(true)
    })
    expect(host.querySelector('.ai-drop-bucket[role="region"][aria-label="파일 드롭 버킷"]')?.textContent)
      .toContain('새 프로젝트 초안으로 바로 분석할 수 있어요')

    await act(async () => {
      dragFile(child, 'dragenter', file)
      dragFile(child, 'dragleave', file)
    })
    expect(host.querySelector('.ai-drop-bucket')).toBeNull()
    await act(async () => { dragFile(popup, 'dragenter', file) })
    await act(async () => { window.dispatchEvent(new Event('dragend')) })
    expect(host.querySelector('.ai-drop-bucket')).toBeNull()
    await act(async () => { dragFile(popup, 'dragenter', file) })
    await act(async () => { dragFile(window, 'drop', file) })
    expect(host.querySelector('.ai-drop-bucket')).toBeNull()
    await act(async () => { dragFile(child, 'dragenter', file) })
    await act(async () => {
      expect(dragFile(child, 'drop', file).defaultPrevented).toBe(true)
    })
    expect(host.querySelector('.ai-drop-bucket')).toBeNull()
    expect(host.querySelector('.ai-attached-file')?.textContent).toContain(file.name)
    expect(host.querySelector('.ai-chat-foot [aria-pressed]')).toBeNull()
    expect(document.activeElement).toBe(input(composerLabel))
  })

  it('지원하지 않는 파일을 놓으면 첨부를 건너뛰고 경고한다', async () => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    const toast = vi.fn()
    const stop = onAppToast(toast)
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      const popup = host.querySelector('.ai-chat-popup')!
      const file = new File(['프로그램'], 'setup.exe')
      await act(async () => { dragFile(popup, 'dragenter', file) })
      expect(host.querySelector('.ai-drop-bucket')).not.toBeNull()
      await act(async () => { dragFile(popup, 'drop', file) })
      expect(host.querySelector('.ai-drop-bucket')).toBeNull()
      expect(host.querySelector('.ai-attached-file')).toBeNull()
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        text: 'PDF, DOCX, TXT, MD 파일만 올릴 수 있어요.', tone: 'warning',
      }))
    } finally {
      stop()
    }
  })

  it.each(['파일 선택', '드롭'])('%s에서 10MB를 넘는 파일을 첨부하면 경고한다', async (method) => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    const toast = vi.fn()
    const stop = onAppToast(toast)
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      const file = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'brief.pdf')
      if (method === '파일 선택') await chooseFile(file)
      else await act(async () => { dragFile(host.querySelector('.ai-chat-popup')!, 'drop', file) })
      expect(host.querySelector('.ai-attached-file')).toBeNull()
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        text: expect.stringContaining('10MB'), tone: 'warning',
      }))
    } finally {
      stop()
    }
  })

  it('파일 선택에서 EXE 파일 첨부를 거절하고 경고한다', async () => {
    qc.setQueryData(keys.projectList('active'), { items: [], total: 0 })
    const toast = vi.fn()
    const stop = onAppToast(toast)
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      await chooseFile(new File(['프로그램'], 'setup.exe'))
      expect(host.querySelector('.ai-attached-file')).toBeNull()
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        text: 'PDF, DOCX, TXT, MD 파일만 올릴 수 있어요.', tone: 'warning',
      }))
    } finally {
      stop()
    }
  })

  it('Enter로 보내고 Shift+Enter와 IME 조합 키는 입력을 유지한다', async () => {
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({ reply: '확인했어요', credits_used: 0, links: [] }))
    vi.stubGlobal('fetch', fetchMock)
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await typeText(composerLabel, '첫 줄')
    const press = async (key: string, options?: KeyboardEventInit) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...options })
      await act(async () => { input(composerLabel).dispatchEvent(event) })
      return event.defaultPrevented
    }

    expect(await press('Enter', { shiftKey: true })).toBe(false)
    // jsdom does not insert a newline as the default textarea key action.
    await typeText(composerLabel, '첫 줄\n둘째 줄')
    for (const ime of [{ isComposing: true }, { keyCode: 229 }]) {
      expect(await press('Enter', ime)).toBe(false)
      await press('Escape', ime)
      expect(host.querySelector('.ai-chat-popup')).not.toBeNull()
    }
    const chatCalls = () => fetchMock.mock.calls.filter(([path]) => path === '/api/v1/ai/chat')
    expect(chatCalls()).toHaveLength(0)
    expect(input(composerLabel).value).toBe('첫 줄\n둘째 줄')
    expect(await press('Enter')).toBe(true)
    expect(chatCalls()).toHaveLength(1)
    expect(JSON.parse(String(chatCalls()[0]?.[1]?.body))).toMatchObject({ message: '첫 줄\n둘째 줄' })
    expect(input(composerLabel).value).toBe('')

    await press('Escape')
    expect(host.querySelector('.ai-chat-popup')).toBeNull()
    expect(document.activeElement?.getAttribute('aria-label')).toBe('공자 열기')
  })

  it('2,001자 질문을 막고 422로 거절된 질문은 다음 요청 기록에 보내지 않는다', async () => {
    const requests: unknown[] = []
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path, init) => {
      if (path !== '/api/v1/ai/chat') return Response.json({})
      requests.push(JSON.parse(String(init?.body)))
      if (requests.length === 1) return Response.json({ error: { code: 'validation_error' } }, { status: 422 })
      return Response.json({ reply: '확인했어요', credits_used: 0, links: [] })
    }))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await typeText(composerLabel, '가'.repeat(2001))
    expect(host.querySelector('.ai-chat-foot .field-error[role="alert"]')?.textContent)
      .toBe('질문은 2,000자까지 보낼 수 있어요.')
    await sendMessage()
    expect(requests).toHaveLength(0)
    await typeText(composerLabel, '가'.repeat(2000))
    await sendMessage()
    expect(requests[0]).toMatchObject({ message: '가'.repeat(2000), history: [] })
    expect(input(composerLabel).value).toHaveLength(2000)
    await typeText(composerLabel, '수정한 질문')
    await sendMessage()
    expect(requests[1]).toMatchObject({ message: '수정한 질문', history: [] })
    await typeText(composerLabel, '이어지는 질문')
    await sendMessage()
    expect(requests[2]).toMatchObject({ history: [
      { role: 'user', content: '수정한 질문' }, { role: 'assistant', content: '확인했어요' },
    ] })
  })

  it.each([
    ['B', '/api/v1/projects/B/ai/extract-brief', '프로젝트 B 초안'],
    ['', '/api/v1/ai/project-draft', '새 프로젝트 초안'],
  ])('업로드가 실패하면 첨부와 입력을 유지하고 변경한 대상(%s)으로 보낸다', async (target, endpoint, summary) => {
    qc.setQueryData(keys.projectList('active'), projects)
    const forms: [string, FormData][] = []
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path, init) => {
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (!(init?.body instanceof FormData)) return Response.json({})
      forms.push([String(path), init.body])
      if (path === '/api/v1/projects/A/ai/extract-brief') {
        return Response.json({ error: {
          code: 'file_too_large', message: '요구서 파일은 10MB 이하로 올려 주세요.',
        } }, { status: 413 })
      }
      return Response.json(target ? { ...draft, project_id: target } : {
        project_name: '새 프로젝트', client_name: '', summary: '요구서 처리 완료', tasks: [],
      })
    }))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await typeText(composerLabel, '금요일까지 시안 전달')
    const file = new File(['요구서'], 'brief.txt')
    const fileInput = input('요구서 파일 선택')
    await chooseFile(file)
    await sendMessage()
    expect(host.textContent).toContain('10MB 이하')
    expect(input(composerLabel).value).toBe('금요일까지 시안 전달')
    await selectProject(target)
    expect(input('요구서 파일 선택')).toBe(fileInput)
    expect(input(composerLabel).value).toBe('금요일까지 시안 전달')
    const attachment = host.querySelector('.ai-attached-file')
    expect(attachment?.textContent).toContain(file.name)
    expect(attachment?.textContent).toContain(`${summary} · 2크레딧`)
    expect(host.querySelector('.ai-chat-foot [aria-pressed]')).toBeNull()
    await sendMessage()
    expect(forms.map(([path, form]) => [path, form.get('source_text'), form.get('file')])).toEqual([
      ['/api/v1/projects/A/ai/extract-brief', '금요일까지 시안 전달', file],
      [endpoint, '금요일까지 시안 전달', file],
    ])
    expect(input(composerLabel).value).toBe('')
    expect(host.querySelector('[aria-label="첨부 파일 제거"]')).toBeNull()
  })

  it('요구서와 명시적인 정리 요청을 자동으로 초안으로 보내고 일반 질문은 대화로 보낸다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    const requests: { path: string; text: unknown }[] = []
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path, init) => {
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (path === '/api/v1/ai/chat') {
        requests.push({ path, text: JSON.parse(String(init?.body)).message })
        return Response.json({ reply: '확인했어요', credits_used: 0, links: [] })
      }
      if (path === '/api/v1/projects/A/ai/extract-brief' && init?.body instanceof FormData) {
        requests.push({ path, text: init.body.get('source_text') })
        return Response.json(draft)
      }
      if (path === '/api/v1/projects/A') return Response.json({ ...projects.items[0], contract_id: 'contract-a' })
      return Response.json({})
    }))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    const quickChips = host.querySelector('.ai-quick-chips')?.textContent
    for (const label of ['연결된 계약서에서 가져오기', '피드백 범위 분류', '진행 보고 초안', '이번 달 미수금 얼마야?', '내일 오후 3시 미팅 일정 추가해 줘']) {
      expect(quickChips).toContain(label)
    }
    expect(quickChips).not.toContain('요구서 파일 올리기')

    const briefs = [
      '시안 제작\n\n문구 확인\n파일 전달',
      '메인 배너 교체랑 모바일 오류 수정 할 일로 정리해줘',
      '이 요구서 내용 작업으로 뽑아줘',
    ]
    const chats = [
      '이번 달 미수금 얼마야?',
      '내일 오후 3시 미팅 일정 추가해 줘',
      '이번 주 마감 일정 알려줘',
      '계약서에 있는 작업 보여줘',
      '정리된 작업 리스트 보여줘',
      '작업을 어떻게 정리해',
      '왜 작업을 정리해',
      '어떤 방법으로 작업을 정리해',
      '무슨 방법으로 작업을 정리해',
      '작업을 정리해 주는 게 가능해?',
      '가'.repeat(2000),
    ]
    for (const message of [...briefs, ...chats]) {
      await typeText(composerLabel, message)
      await sendMessage()
    }
    expect(requests).toEqual([
      ...briefs.map((text) => ({ path: '/api/v1/projects/A/ai/extract-brief', text })),
      ...chats.map((text) => ({ path: '/api/v1/ai/chat', text })),
    ])
  })

  it('프로젝트 미선택 시 생성 요청은 새 프로젝트 초안으로 보내고 질문은 대화로 보낸다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/ai/project-draft') return Response.json({
        project_name: '수퍼비', client_name: '', summary: '새 프로젝트 준비', tasks: [],
      })
      return Response.json({ reply: '확인했어요', credits_used: 0, links: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await selectProject('')
    const request = '이걸로 수퍼비라는 프로젝트 만들어줘'
    const questions = [
      '어떻게 새 프로젝트를 만들어',
      '왜 새 프로젝트를 등록해',
      '어떤 방법으로 프로젝트를 생성해',
      '무슨 방법으로 프로젝트를 추가해',
      '프로젝트 만들어 줄래요?',
      '첫 줄\n\n둘째 줄',
    ]
    for (const question of questions) {
      await typeText(composerLabel, question)
      await sendMessage()
    }

    await typeText(composerLabel, request)
    await sendMessage()
    const calls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(calls.map(([path]) => path)).toEqual([
      ...questions.map(() => '/api/v1/ai/chat'),
      '/api/v1/ai/project-draft',
    ])
    expect((calls.at(-1)?.[1]?.body as FormData).get('source_text')).toBe(request)
  })

  it('작업 가져오기로 열면 한 줄도 초안으로 보내고 전송에 실패하면 다시 보낼 수 있다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    const endpoint = '/api/v1/projects/A/ai/extract-brief'
    let attempts = 0
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === endpoint) {
        if (++attempts === 1) throw new TypeError('Failed to fetch')
        return Response.json(draft)
      }
      return Response.json({ reply: '확인했어요', credits_used: 0, links: [] })
    })
    vi.stubGlobal('fetch', fetchMock)
    await render(<AiManagerWidget user={USER} />)
    await act(async () => openAiManager({ projectId: 'A', focusBrief: true }))
    expect(host.querySelector<HTMLSelectElement>('#ai-widget-project')?.value).toBe('A')
    await typeText(composerLabel, '시안 전달')
    await sendMessage()
    expect(input(composerLabel).value).toBe('시안 전달')
    await sendMessage()
    expect(input(composerLabel).value).toBe('')
    await typeText(composerLabel, '작업 보여줘')
    await sendMessage()
    const calls = fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST')
    expect(calls.map(([path]) => path)).toEqual([endpoint, endpoint, '/api/v1/ai/chat'])
    for (const [, init] of calls.slice(0, 2)) {
      expect((init?.body as FormData).get('source_text')).toBe('시안 전달')
    }
  })

  it.each(['입력 비우기', '팝업 닫기'])('%s 뒤에는 한 줄 요구서를 대화로 보낸다', async (reset) => {
    qc.setQueryData(keys.projectList('active'), projects)
    const fetchMock = vi.fn<typeof fetch>(async () => Response.json({
      reply: '확인했어요', credits_used: 0, links: [],
    }))
    vi.stubGlobal('fetch', fetchMock)
    await render(<AiManagerWidget user={USER} />)
    await act(async () => openAiManager({ projectId: 'A', focusBrief: true }))
    await typeText(composerLabel, '시안 전달')

    if (reset === '입력 비우기') {
      await typeText(composerLabel, '')
      await typeText(composerLabel, '시안 전달')
    } else {
      await act(async () => {
        input(composerLabel).dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      })
      expect(host.querySelector('.ai-chat-popup')).toBeNull()
      await act(async () => host.querySelector<HTMLButtonElement>('[aria-label="공자 열기"]')?.click())
    }

    await sendMessage()
    expect(fetchMock.mock.calls.filter(([, init]) => init?.method === 'POST').map(([path]) => path))
      .toEqual(['/api/v1/ai/chat'])
  })

  it('프로젝트를 바꿔도 이전 대화를 보내지 않고 다른 탭 인증 변경 시 대화와 초안을 지운다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    const stop = syncSessionAcrossTabs(qc)
    const requests: unknown[] = []
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path, init) => {
      if (path !== '/api/v1/ai/chat') return Response.json({})
      requests.push(JSON.parse(String(init?.body)))
      return Response.json({ reply: '프로젝트 응답', credits_used: 0, links: [] })
    }))
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      await typeText(composerLabel, 'A에서 한 질문')
      await sendMessage()
      await selectProject('B')
      expect(host.textContent).not.toContain('A에서 한 질문')
      await typeText(composerLabel, 'B에서 한 질문')
      await sendMessage()
      expect(requests[1]).toMatchObject({ project_id: 'B', history: [] })
      await typeText(composerLabel, '보내지 않은 질문')
      await act(async () => {
        window.dispatchEvent(new StorageEvent('storage', { key: sessionStorageKey, newValue: 'test:signed-in' }))
      })
      expect(input(composerLabel).value).toBe('')
      expect(host.textContent).not.toContain('프로젝트 응답')
    } finally {
      stop()
    }
  })

  it.each([false, true])('일정 응답의 created가 %s일 때 등록 토스트를 구분한다', async (created) => {
    const toast = vi.fn()
    const stop = onAppToast(toast)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path) => Response.json(path === '/api/v1/ai/chat'
      ? { reply: '일정을 확인했어요', credits_used: 0, links: [], executed_actions: [
        { id: 'e', type: 'create_calendar_event', title: '미팅', href: '/dashboard', created },
      ] }
      : {})))
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      await act(async () => button('내일 오후 3시 미팅 일정 추가해 줘').click())
      if (created) expect(toast).toHaveBeenCalledWith(expect.objectContaining({ text: '달력에 일정을 등록했어요: 미팅' }))
      else expect(toast).not.toHaveBeenCalled()
    } finally {
      stop()
    }
  })

  async function extractWidgetDraft(response: AiDraft) {
    qc.setQueryData(keys.projectList('active'), projects)
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/projects/A/ai/extract-brief') return Response.json(response)
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (path === '/api/v1/projects?limit=100&status=active') return Response.json(projects)
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)

    await render(<AiManagerWidget user={USER} defaultOpen />)
    await typeText(composerLabel, '요구서 내용 정리해줘')
    await sendMessage()
    expect(host.textContent).toContain('프로젝트 A 초안')
    return fetchMock
  }

  it('다른 프로젝트를 선택하고 등록을 연달아 눌러도 원래 프로젝트에 한 번만 등록한다', async () => {
    const fetchMock = await extractWidgetDraft(draft)
    expect(host.textContent).toContain('작업 보드 1건 · 달력 마감일 1건')

    const project = host.querySelector<HTMLSelectElement>('#ai-widget-project')!
    await act(async () => {
      project.value = 'B'
      project.dispatchEvent(new Event('change', { bubbles: true }))
    })
    expect(project.value).toBe('B')
    await act(async () => {
      const apply = button('선택한 항목 등록')
      apply.click()
      apply.click()
    })
    expect(fetchMock.mock.calls.filter(([, options]) => options?.method === 'POST').slice(1)).toEqual([
      ['/api/v1/projects/A/ai/drafts/draft-1/apply', expect.objectContaining({
        body: JSON.stringify({ selected_item_ids: ['dated'] }),
      })],
    ])
    expect(host.querySelector('a[href="/projects/A"]')?.textContent).toBe('작업 보드 보기')
  })

  it('계약서 화면에서 연결된 원문을 파일 첨부 없이 작업 초안으로 요청한다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    qc.setQueryData<AnalysisView>(analysisKeys.view(contract.id), { analysis: null, latest_job: null })
    const fetchMock = vi.fn<typeof fetch>(async (path) =>
      Response.json(path === '/api/v1/projects/A/ai/extract-brief' ? draft : {}),
    )
    vi.stubGlobal('fetch', fetchMock)
    await render(
      <MotionConfig skipAnimations>
        <ContractAiWorkspace
          contract={{ ...contract, project_id: 'A' }}
          confirmed
          renderSummaryGrid={() => null}
          onShowBlock={() => {}}
        />
      </MotionConfig>,
    )
    await act(async () => button('작업 초안').click())
    await vi.waitFor(() => expect(host.textContent).toContain('연결된 계약서에서 가져오기'))
    await act(async () => button('연결된 계약서에서 가져오기').click())
    const request = fetchMock.mock.calls.find(([path]) => path === '/api/v1/projects/A/ai/extract-brief')
    const form = request?.[1]?.body
    expect(form).toBeInstanceOf(FormData)
    expect((form as FormData).get('from_contract')).toBe('true')
    expect((form as FormData).has('file')).toBe(false)
    expect(host.textContent).toContain('시안 전달')
  })

  it('계약서 화면에서 연결된 프로젝트의 미등록 초안을 다시 연다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    qc.setQueryData(['ai-drafts', 'A'], { drafts: [draft] })
    qc.setQueryData<AnalysisView>(analysisKeys.view(contract.id), { analysis: null, latest_job: null })
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async () => Response.json({ drafts: [draft] })))
    await render(
      <MotionConfig skipAnimations>
        <ContractAiWorkspace
          contract={{ ...contract, project_id: 'A' }}
          confirmed
          renderSummaryGrid={() => null}
          onShowBlock={() => {}}
        />
      </MotionConfig>,
    )
    await act(async () => button('작업 초안').click())
    await vi.waitFor(() => expect(host.textContent).toContain('프로젝트 작업 초안 열기'))
    await act(async () => button('프로젝트 작업 초안 열기').click())
    expect(host.textContent).toContain('시안 전달')
  })

  it.each([
    ['0', false],
    ['0.00', false],
    ['3', true],
  ])('LLM 초안의 추정 비용이 %s원일 때 크레딧 사용 표시를 구분한다', async (cost, showsCredits) => {
    await extractWidgetDraft({ ...draft, mode: 'llm', estimated_cost_krw: cost })
    expect(host.textContent?.includes('2크레딧 사용')).toBe(showsCredits)
  })

  const reportBody = '안녕하세요. 진행 상황을 공유드려요.\n\n시안을 검토하고 있어요.'
  const reportDraft: AiDraft = {
    ...draft, event_kind: 'schedule_status_report',
    items: [{
      ...draft.items[0]!, classification: 'status_report', title: '클라이언트 진행 상황 보고 초안',
      rationale: reportBody, deadline: null,
    }],
  }

  async function generateStatusReport() {
    qc.setQueryData(keys.projectList('active'), projects)
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path) => Response.json(
      path === '/api/v1/projects/A/ai/drafts/generate' ? reportDraft : {},
    )))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await act(async () => button('진행 보고 초안').click())
  }

  it('진행 보고 초안은 본문과 프로젝트 대화 등록 안내를 보여준다', async () => {
    await generateStatusReport()
    expect(host.textContent).toContain(reportBody)
    expect(host.textContent).not.toContain('작업 보드 0건')
    expect(host.textContent).toContain('프로젝트 대화 등록 1건')
    expect(button('프로젝트 대화에 올리기').disabled).toBe(false)
  })

  it('클립보드 API가 없는 LAN 환경에서 보고서 본문만 복사한다', async () => {
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    const execCommand = Object.getOwnPropertyDescriptor(document, 'execCommand')
    const copy = vi.fn(() => {
      const textarea = document.activeElement as HTMLTextAreaElement
      expect(textarea.readOnly).toBe(true)
      expect(textarea.value.slice(textarea.selectionStart, textarea.selectionEnd)).toBe(reportBody)
      return true
    })
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined })
    Object.defineProperty(document, 'execCommand', { configurable: true, value: copy })
    const toast = vi.fn()
    const unsubscribe = onAppToast(toast)
    try {
      await generateStatusReport()
      button('복사').focus()
      await act(async () => button('복사').click())
      expect(copy).toHaveBeenCalledWith('copy')
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ text: '초안을 클립보드에 복사했어요.' }))
      expect(button('복사됨')).toBe(document.activeElement)
      expect(document.querySelectorAll('textarea')).toHaveLength(1)
    } finally {
      unsubscribe()
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
      else Reflect.deleteProperty(navigator, 'clipboard')
      if (execCommand) Object.defineProperty(document, 'execCommand', execCommand)
      else Reflect.deleteProperty(document, 'execCommand')
    }
  })

  it('AI 설정 조회 후 현재 프로젝트의 기존 한도로 AI 분석을 켠다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    let enabled: boolean | undefined
    const fetchMock = vi.fn<typeof fetch>(async (path, init) => {
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (path === '/api/v1/projects/A/ai/settings' && init?.method === 'PUT') enabled = true
      if (path === '/api/v1/projects/A/ai/drafts') {
        return Response.json({ ai_external_enabled: enabled, ai_call_budget: 12, drafts: [] })
      }
      if (path === '/api/v1/projects/A/ai/extract-brief') return Response.json(draft)
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)
    const toast = vi.fn()
    const unsubscribe = onAppToast(toast)
    try {
      await render(<AiManagerWidget user={USER} defaultOpen />)
      expect(host.querySelector('.ai-consent-bar')).toBeNull()
      enabled = false
      await act(async () => qc.invalidateQueries({ queryKey: ['ai-drafts', 'A'] }))
      await typeText(composerLabel, '요구서 내용 정리해줘')
      await sendMessage()
      expect(host.textContent).toContain('기본 규칙 정리 · AI 분석을 켜면 더 정확해요')
      await act(async () => button('AI 분석 켜기').click())
      expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects/A/ai/settings', expect.objectContaining({
        method: 'PUT', body: JSON.stringify({ ai_external_enabled: true, ai_call_budget: 12 }),
      }))
      expect(host.querySelector('.ai-consent-bar')).toBeNull()
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        text: 'AI 분석을 켰어요. 이제 문서와 질문을 AI로 정리해요.',
      }))
    } finally {
      unsubscribe()
    }
  })

  it('AI 분석 동의가 꺼진 프로젝트에서는 예상 차감을 보여 주지 않는다', async () => {
    qc.setQueryData(keys.projectList('active'), projects)
    let enabled = false
    vi.stubGlobal('fetch', vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/ai/credits') return Response.json(SAMPLE_CREDITS)
      if (path === '/api/v1/projects/A/ai/drafts') {
        return Response.json({ ai_external_enabled: enabled, ai_call_budget: 12, drafts: [] })
      }
      return Response.json({})
    }))
    await render(<AiManagerWidget user={USER} defaultOpen />)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    })

    expect(host.querySelector('.ai-consent-bar')?.textContent).toContain('기본 정리만 실행돼요')
    expect(host.textContent).not.toContain('예상 잔액')
    expect(host.textContent).not.toContain('AI 사용 시')

    // 동의를 켜면 유료 AI가 가능해지므로 다시 예상 차감을 보여 준다
    enabled = true
    await act(async () => qc.invalidateQueries({ queryKey: ['ai-drafts', 'A'] }))
    expect(host.querySelector('.ai-consent-bar')).toBeNull()
    expect(host.textContent).toContain('AI 사용 시 1개 차감 · 예상 잔액 26개')
  })

  it('같은 토스트를 연달아 보내면 알림 한 개로 병합한다', async () => {
    await render(<ContractToast />)
    await act(async () => {
      showToast('초안을 복사하지 못했어요.', { tone: 'warning' })
      showToast('초안을 복사하지 못했어요.', { tone: 'warning' })
      showToast('초안을 복사하지 못했어요.', { tone: 'warning' })
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const toasts = host.querySelectorAll('[data-sonner-toast]')
    expect(toasts).toHaveLength(1)
    expect(toasts[0]?.textContent).toContain('초안을 복사하지 못했어요.')

    await act(async () => {
      showToast('첫 번째 알림')
      showToast('두 번째 알림')
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    expect(host.querySelectorAll('[data-sonner-toast][data-visible="true"]')).toHaveLength(2)
  })

  it('클립보드 쓰기 권한이 거부되면 복사 실패를 알린다', async () => {
    const writeText = vi.fn().mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'))
    const clipboard = Object.getOwnPropertyDescriptor(navigator, 'clipboard')
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } })
    const toast = vi.fn()
    const unsubscribe = onAppToast(toast)
    try {
      await extractWidgetDraft(draft)
      await act(async () => button('복사').click())
      expect(writeText).toHaveBeenCalledWith(expect.stringContaining('시안 전달'))
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({
        text: '초안을 복사하지 못했어요.',
        tone: 'warning',
      }))
      expect(button('복사')).toBeDefined()
    } finally {
      unsubscribe()
      if (clipboard) Object.defineProperty(navigator, 'clipboard', clipboard)
      else Reflect.deleteProperty(navigator, 'clipboard')
    }
  })

  it('계약 작업 초안 중 프로젝트 선택을 잠그고 기본값이 바뀌어도 초안의 프로젝트에 등록한다', async () => {
    const projectListKey = keys.projectList('active')
    const reorderedProjects = { ...projects, items: [...projects.items].reverse() }
    qc.setQueryData(projectListKey, projects)
    qc.setQueryData<AnalysisView>(analysisKeys.view(contract.id), { analysis: null, latest_job: null })
    let respondToExtraction: (response: Response) => void = () => {}
    const extraction = new Promise<Response>((resolve) => { respondToExtraction = resolve })
    const fetchMock = vi.fn<typeof fetch>(async (path) => {
      if (path === '/api/v1/projects/A/ai/extract-brief') return extraction
      if (path === '/api/v1/projects?limit=100&status=active') return Response.json(reorderedProjects)
      return Response.json({})
    })
    vi.stubGlobal('fetch', fetchMock)
    const toast = vi.fn()
    const unsubscribe = onAppToast(toast)
    try {
      await render(
        <MotionConfig skipAnimations>
          <ContractAiWorkspace contract={contract} confirmed renderSummaryGrid={() => null} onShowBlock={() => {}} />
        </MotionConfig>,
      )
      await act(async () => button('작업 초안').click())
      await vi.waitFor(() => expect(host.querySelector('#contract-brief-project')).not.toBeNull())
      const select = host.querySelector<HTMLSelectElement>('#contract-brief-project')!
      const input = host.querySelector<HTMLTextAreaElement>('#contract-brief-text')!
      expect(select.value).toBe('A')
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(input, '요구서 내용')
        input.dispatchEvent(new Event('input', { bubbles: true }))
      })
      await act(async () => button('할 일 · 마감일 추출하기').click())
      expect(select.disabled).toBe(true)
      await act(async () => {
        qc.setQueryData(projectListKey, reorderedProjects)
        respondToExtraction(Response.json(draft))
      })
      expect(select.disabled).toBe(false)
      expect(select.value).toBe('B')
      await act(async () => button('선택한 2건 보드·달력에 등록').click())
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/projects/A/ai/drafts/draft-1/apply',
        expect.objectContaining({ method: 'POST', body: JSON.stringify({ selected_item_ids: ['dated', 'undated'] }) }),
      )
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ link: '/projects/A?tab=schedule' }))
    } finally {
      unsubscribe()
    }
  })

  it('동의해도 3크레딧 미만이면 시작할 수 없고, 3크레딧이면 시작할 수 있다', async () => {
    qc.setQueryData<AnalysisView>(analysisKeys.view(contract.id), { analysis: null, latest_job: null })
    qc.setQueryData<LlmStatus>(analysisKeys.status, {
      commercial: { available: true, provider: 'gemini', model: null },
      local: { available: false, provider: null, model: null },
    })
    qc.setQueryData(aiCreditsKey, { ...SAMPLE_CREDITS, balance: 1 })

    await render(<AnalysisCard contract={contract} />)
    const consent = host.querySelector<HTMLInputElement>('input[type="checkbox"]')!
    await act(async () => consent.click())
    expect(consent.checked).toBe(true)
    expect(host.textContent).toContain('계약 검토에 3크레딧이 필요해요 (현재 1크레딧 남음)')
    expect(button('계약 분석 시작').disabled).toBe(true)

    await act(async () => { qc.setQueryData(aiCreditsKey, { ...SAMPLE_CREDITS, balance: 3 }) })
    expect(button('계약 분석 시작').disabled).toBe(false)
  })
})
