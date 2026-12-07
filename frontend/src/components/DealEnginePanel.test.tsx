// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { actionQueueKey, clientServiceKey, useCS } from '../api/clientService'
import type { AiDraft, AiDraftsResponse, DealEngineSummary } from '../api/dealEngine'
import { keys, useTasks } from '../api/projects'
import { DealEnginePanel } from './DealEnginePanel'

const projectId = 'project'
const draftsPath = '/api/v1/projects/project/ai/drafts'
const fetchMock = vi.fn<typeof fetch>()

const quoteDraft: AiDraft = {
  id: 'quote',
  project_id: projectId,
  event_kind: 'quote_draft',
  mode: 'llm',
  model_id: 'test-model',
  input_tokens: 1234,
  output_tokens: 0,
  estimated_cost_krw: '1234.50',
  status: 'suggested',
  source_scope_version_id: null,
  source_delivery_version_id: null,
  summary: '견적 검토 초안',
  items: [
    { id: 'selected', title: '포함 범위', classification: 'quote_clause', rationale: '기존 문구', source_ref: 'scope:1', selected: true },
    { id: 'excluded', title: '검수 조건', classification: 'quote_clause', rationale: '검수 확인', source_ref: 'scope:1', selected: true },
  ],
  citations: [{ source_type: 'scope_version', source_id: '1', label: '합의 범위 v1', excerpt: '범위' }],
  created_at: '2026-12-06T01:00:00Z',
}
const staleDraft: AiDraft = {
  ...quoteDraft,
  id: 'material',
  event_kind: 'material_gap_check',
  mode: 'rule_fallback',
  model_id: null,
  input_tokens: null,
  output_tokens: null,
  estimated_cost_krw: null,
  status: 'stale',
  summary: '자료 검토 초안',
  items: [{ ...quoteDraft.items[0]!, classification: 'material_followup' }],
}
const meetingDraft: AiDraft = {
  ...staleDraft,
  id: 'meeting',
  event_kind: 'meeting_notes_summary',
  status: 'applied',
  summary: '회의 검토 초안',
  items: [
    { ...quoteDraft.items[0]!, classification: 'action_task', deadline: '미정' },
    { ...quoteDraft.items[0]!, id: 'dated-task', classification: 'action_task', deadline: '2026-12-16' },
    { ...quoteDraft.items[0]!, id: 'question', classification: 'open_question', deadline: null },
    { ...quoteDraft.items[0]!, id: 'change', classification: 'scope_change_candidate' },
  ],
}
const draftList: AiDraftsResponse = {
  ai_external_enabled: false,
  ai_call_budget: 20,
  ai_calls_used: 2,
  drafts: [quoteDraft, staleDraft, meetingDraft],
  usage_summary: {
    total_drafts: 42,
    llm_calls: 2,
    fallback_calls: 40,
    total_input_tokens: 2345,
    total_output_tokens: 876,
    total_estimated_cost_krw: '2345.67',
  },
}

const engine: DealEngineSummary = {
  project_id: projectId,
  project_name: '프로젝트',
  job_type: 'design',
  specialty: null,
  viewer_permissions: { is_owner: true, can_review: false, can_terms: false, can_finance: false },
  active_scope_version_id: null,
  scope_versions: [],
  obligations: [],
  change_proposals: [],
  entitlements: [],
  members: [],
  states: {
    lifecycle: 'active',
    work_closed_at: null,
    settlement_closed_at: null,
    closure_reason: null,
    closure_note: '',
    derived_flags: {
      materials_missing: false, awaiting_review: false, pending_changes: false,
      external_conflict: false, unbilled: false, receivable_outstanding: false, overdue_review: false,
    },
    money_summary: null,
  },
}

let host: HTMLDivElement
let root: Root
let qc: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  notifyManager.setScheduler(queueMicrotask)
  fetchMock.mockImplementation(async (url, req) => {
    if (url === draftsPath) return Response.json(draftList)
    if (url === `${draftsPath}/generate` || url === `${draftsPath}/quote`) return Response.json(quoteDraft)
    if (url === `${draftsPath}/quote/apply`) return Response.json({})
    if (String(url).endsWith('/manager-recovery')) return Response.json([])
    if (url === `/api/v1/projects/${projectId}/engine` && req?.method === 'GET') return Response.json(engine)
    throw new Error(`Unexpected request: ${req?.method} ${url}`)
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
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

async function render(isOwner = true, extra?: ReactNode) {
  qc.setQueryData(['deal-engine', projectId], { ...engine, viewer_permissions: { ...engine.viewer_permissions, is_owner: isOwner } })
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DealEnginePanel projectId={projectId} initialSubTab="ai" />
        {extra}
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function button(name: string, scope: ParentNode = host) {
  const node = [...scope.querySelectorAll('button')].find((element) => element.textContent === name)
  expect(node).toBeDefined()
  return node!
}

function card(summary: string) {
  const node = [...host.querySelectorAll('.de-ai-section .de-list > li')]
    .find((element) => element.querySelector(':scope > strong')?.textContent === summary)
  expect(node).toBeDefined()
  return node!
}

function setField(field: HTMLTextAreaElement | HTMLInputElement, value: string) {
  const prototype = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype
  Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(field, value)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

function writes() {
  return fetchMock.mock.calls.flatMap(([path, req]) => req?.method === 'POST' || req?.method === 'PATCH'
    ? [{ path, method: req.method, body: JSON.parse(String(req.body)) as unknown }]
    : [])
}

function TaskAndConversationProbe() {
  const tasks = useTasks(projectId)
  const conversation = useCS<{ messages: { body: string }[] }>(`/projects/${projectId}/conversation`)
  return <output>
    {tasks.data?.map((task) => task.title).join(', ')}
    {conversation.data?.messages.map((message) => message.body).join(', ')}
  </output>
}

describe('거래 엔진 AI 초안', () => {
  it('프로젝트 전체 누적 사용량과 초안별 모델·토큰·예상 비용을 표시한다', async () => {
    await render()

    const usage = host.querySelector('[aria-label="프로젝트 누적 AI 사용량"]')
    const metrics = [...usage!.querySelectorAll('dl > div')].map((cell) =>
      [cell.querySelector('dt')?.textContent, cell.querySelector('dd')?.textContent],
    )
    expect(metrics).toEqual([
      ['총 생성', '42건'],
      ['LLM / 규칙 기반', '2건 / 40건'],
      ['누적 토큰', '입력 2,345 · 출력 876 토큰'],
      ['누적 예상 비용', '2,345.67원'],
    ])

    const quote = card(quoteDraft.summary)
    for (const label of ['A-02 견적·조건 초안', '견적 조건', '모델 test-model', '입력 1,234 · 출력 0 토큰', '예상 비용 1,234.50원']) {
      expect(quote.textContent).toContain(label)
    }
    const material = card(staleDraft.summary)
    for (const label of ['A-03 자료 누락 확인', '자료 보완 요청', '모델 미제공', '토큰 미제공']) {
      expect(material.textContent).toContain(label)
    }
    const meeting = card(meetingDraft.summary)
    for (const label of ['A-07 회의록·전사문 정리', '후속 작업', '미결 질문', '범위 변경 후보']) {
      expect(meeting.textContent).toContain(label)
    }
  })

  it('A-07 항목은 기한 미정과 추출된 기한을 표시하고 값이 없는 항목은 생략한다', async () => {
    await render()

    const meeting = card(meetingDraft.summary)
    const deadlines = [...meeting.querySelectorAll('.de-ai-items .de-kind-tag')]
      .map((badge) => badge.textContent)
      .filter((text) => text?.startsWith('기한:'))
    expect(deadlines).toEqual(['기한: 미정', '기한: 2026-12-16'])
  })

  it.each([null, undefined])('누적 사용량이 %s여도 초안 목록을 표시한다', async (usage_summary) => {
    qc.setQueryData(['ai-drafts', projectId], { ...draftList, usage_summary })
    await render()

    expect(host.querySelector('[aria-label="프로젝트 누적 AI 사용량"]')).toBeNull()
    expect(card(meetingDraft.summary)).toBeDefined()
  })

  it.each([
    ['A-02 견적·조건 초안', 'quote_draft'],
    ['A-03 자료 누락 확인', 'material_gap_check'],
  ])('%s 버튼은 해당 사건으로 생성만 요청한다', async (label, eventKind) => {
    await render()
    await act(async () => button(label).click())

    expect(writes()).toEqual([{ path: `${draftsPath}/generate`, method: 'POST', body: { event_kind: eventKind } }])
    expect(fetchMock.mock.calls.filter(([path]) => path === draftsPath)).toHaveLength(2)
  })

  it('A-07은 안내와 연결된 입력창에서 붙여 넣은 텍스트만 전송한다', async () => {
    await render()
    const field = host.querySelector('textarea')!
    const hint = document.getElementById(field.getAttribute('aria-describedby') ?? '')
    const generate = button('A-07 회의록·전사문 정리')
    expect(field.labels?.item(0)?.textContent).toBe('회의록 또는 전사문')
    expect(field.maxLength).toBe(12_000)
    expect(hint?.textContent?.trim()).toBe('자동 녹음 수집을 하지 않으며 입력한 내용만 사용합니다. 외부 모델 전송 전 이메일·연락처·계좌번호는 자동 마스킹됩니다.')
    expect(generate.disabled).toBe(true)

    await act(async () => setField(field, '   '))
    expect(generate.disabled).toBe(true)
    expect(writes()).toEqual([])

    const sourceText = '  다음 주 시안을 전달하기로 함\n최종 검수 담당자는?'
    await act(async () => setField(field, sourceText))
    await act(async () => generate.click())
    expect(writes()).toEqual([{
      path: `${draftsPath}/generate`, method: 'POST', body: { event_kind: 'meeting_notes_summary', source_text: sourceText },
    }])
    expect(field.value).toBe('')
  })

  it('선택한 항목의 문구를 저장한 뒤 선택 ID만 명시적으로 반영한다', async () => {
    await render()
    const quote = card(quoteDraft.summary)
    const excluded = quote.querySelector<HTMLInputElement>('[aria-label="검수 조건 반영 선택"]')!
    await act(async () => excluded.click())
    const selected = quote.querySelector<HTMLInputElement>('[aria-label="포함 범위 반영 선택"]')!
    await act(async () => selected.click())
    expect(button('선택한 0건 반영', quote).disabled).toBe(true)
    await act(async () => selected.click())
    await act(async () => button('문구 편집', quote).click())

    const rationale = quote.querySelector<HTMLInputElement>('[aria-label="초안 항목 내용"]')!
    await act(async () => setField(rationale, '확정 일정으로 문구 수정'))
    expect(writes()).toEqual([])
    await act(async () => button('선택한 1건 반영', quote).click())

    expect(writes()).toEqual([
      {
        path: `${draftsPath}/quote`,
        method: 'PATCH',
        body: {
          status: 'edited',
          items: [{ ...quoteDraft.items[0], rationale: '확정 일정으로 문구 수정' }, { ...quoteDraft.items[1], selected: false }],
        },
      },
      { path: `${draftsPath}/quote/apply`, method: 'POST', body: { selected_item_ids: ['selected'] } },
    ])
  })

  it('초안 반영 후 작업·대화를 즉시 다시 조회하고 관련 캐시를 무효화한다', async () => {
    const projectPath = `/projects/${projectId}`
    const conversationPath = `${projectPath}/conversation`
    const tasksUrl = `/api/v1${projectPath}/tasks`
    const conversationUrl = `/api/v1/client-service${conversationPath}`
    const inactiveKeys = [
      keys.project(projectId), keys.projectList('all'), keys.dashboard,
      clientServiceKey(projectPath), actionQueueKey,
    ]
    for (const key of inactiveKeys) qc.setQueryData(key, {})
    qc.setQueryData(keys.tasks(projectId), [])
    qc.setQueryData(clientServiceKey(conversationPath), { messages: [] })

    const originalFetch = fetchMock.getMockImplementation()!
    fetchMock.mockImplementation(async (url, req) => {
      if (url === `${draftsPath}/quote/apply`) {
        return Response.json({ created_task_ids: ['task'], posted_message_ids: ['message'] })
      }
      if (url === tasksUrl) return Response.json([{ id: 'task', title: '반영된 작업' }])
      if (url === conversationUrl) return Response.json({ messages: [{ id: 'message', body: '반영된 메시지' }] })
      return originalFetch(url, req)
    })
    await render(true, <TaskAndConversationProbe />)
    expect(host.querySelector('output')?.textContent).toBe('')
    expect(fetchMock.mock.calls.some(([url]) => url === tasksUrl || url === conversationUrl)).toBe(false)

    await act(async () => button('선택한 2건 반영', card(quoteDraft.summary)).click())

    expect(writes()).toHaveLength(1)
    expect(host.querySelector('output')?.textContent).toBe('반영된 작업반영된 메시지')
    expect(fetchMock.mock.calls.filter(([url]) => url === tasksUrl || url === conversationUrl).map(([url]) => url))
      .toEqual([tasksUrl, conversationUrl])
    for (const key of inactiveKeys) expect(qc.getQueryState(key)?.isInvalidated).toBe(true)
  })

  it('범위가 바뀐 초안의 선택·편집·반영을 차단한다', async () => {
    await render()
    const stale = card(staleDraft.summary)
    expect(stale.textContent).toContain('범위 변경됨 (재생성 필요)')
    expect(stale.querySelector('input, button')).toBeNull()
  })

  it('프로젝트 소유자가 아니면 AI 초안을 조회하거나 생성할 수 없다', async () => {
    await render(false)
    expect(host.querySelector('.de-ai-section')).toBeNull()
    expect(fetchMock.mock.calls.some(([path]) => String(path).startsWith(draftsPath))).toBe(false)
  })
})
