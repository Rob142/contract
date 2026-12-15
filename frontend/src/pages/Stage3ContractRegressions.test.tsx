// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MotionConfig } from 'motion/react'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { analysisKeys, type AnalysisView } from '../api/analysis'
import { meKey } from '../api/auth'
import { contractKeys, type ContractDetail } from '../api/contracts'
import { aiCreditsKey } from '../api/dealEngine'
import type { ProjectDraft } from '../api/invoices'
import { keys } from '../api/projects'
import type { RevisionDraft } from '../api/revision'
import { PdfViewer } from '../components/PdfViewer'
import { ContractDetailPage } from './ContractDetailPage'
import { ContractProjectPage } from './ContractProjectPage'
import { RevisionPage } from './RevisionPage'

const getDocument = vi.hoisted(() => vi.fn())
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({ GlobalWorkerOptions: {}, getDocument }))

const fetchMock = vi.fn<typeof fetch>()
const contract: ContractDetail = {
  id: 'contract', title: '디자인 계약', status: 'needs_review', job_type: 'design', client: null,
  version_id: 'v2', version_no: 2, failure_reason: null, page_count: 1, uploaded_at: '2026-06-01T00:00:00Z',
  file: { name: '계약서.pdf', size_bytes: 80 }, job: null, fields: [], pages: [],
}
let host: HTMLDivElement
let root: Root
let qc: QueryClient

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', () => 0)
  notifyManager.setScheduler(queueMicrotask)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  getDocument.mockImplementation(() => ({
    promise: Promise.resolve({ numPages: 1 }),
    destroy: async () => {},
  }))
})

afterEach(async () => {
  await act(async () => root.unmount())
  qc.clear()
  host.remove()
  fetchMock.mockReset()
  getDocument.mockReset()
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

async function render(path: string, route: string, page: ReactNode) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <MotionConfig skipAnimations>
          <Routes>
            <Route path={route} element={page} />
            <Route path="/projects/:id" element={<p>저장 완료</p>} />
          </Routes>
        </MotionConfig>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function field<T extends HTMLElement>(selector: string): T {
  const element = host.querySelector<T>(selector)
  expect(element, selector).not.toBeNull()
  return element!
}

function button(label: string) {
  const element = [...host.querySelectorAll('button')].find((node) => node.textContent?.trim() === label)
  expect(element, label).toBeDefined()
  return element!
}

function input(element: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  setter?.call(element, value)
  element.dispatchEvent(new Event('input', { bubbles: true }))
}

function requestBody(path: string) {
  const call = fetchMock.mock.calls.find(([url]) => url === '/api/v1' + path)
  return call ? JSON.parse(String(call[1]?.body)) : undefined
}

it('수정 계약 초안이 바뀌면 새 금액과 지급 단계, 연결을 다시 확인한 뒤 제출한다', async () => {
  const initial: RevisionDraft = {
    project_id: 'project', contract_id: contract.id, contract_title: contract.title, project_start_date: null,
    from_version: { id: 'v1', version_no: 1, contract_amount: '100000', due_date: null },
    to_version: { id: 'v2', version_no: 2, contract_amount: '100000', due_date: null },
    project_version: '2026-06-01T00:00:00Z',
    old_terms: [{
      term_id: 'old', seq: 1, stage: 'deposit', label: '이전 선금', amount: '40000',
      billed: '10000', drafted: '0', invoices: [], must_carry: true,
    }],
    new_terms: [
      { key: 'deposit', stage: 'deposit', label: '선금', amount: '40000' },
      { key: 'balance', stage: 'balance', label: '잔금', amount: '60000' },
    ],
    proposed_carry: [{ from_term_id: 'old', to_key: 'deposit' }],
    payment_terms_text: null,
  }
  const refreshed: RevisionDraft = {
    ...initial,
    project_version: '2026-06-02T00:00:00Z',
    to_version: { ...initial.to_version, contract_amount: '200000', due_date: '2026-06-22' },
    new_terms: [
      { key: 'deposit', stage: 'deposit', label: '새 선금', amount: '50000' },
      { key: 'balance', stage: 'balance', label: '새 잔금', amount: '150000' },
    ],
    proposed_carry: [{ from_term_id: 'old', to_key: 'balance' }],
  }
  let draft = initial
  qc.setQueryData(keys.project('project'), { id: 'project', contract_id: contract.id })
  qc.setQueryData(contractKeys.detail(contract.id), contract)
  fetchMock.mockImplementation(async (url) => {
    if (url === '/api/v1/projects/project/revision-draft') return Response.json(draft)
    if (url === '/api/v1/projects/project/revise-contract') return Response.json({ id: 'project' })
    throw new Error(String(url))
  })
  await render('/projects/project/revision', '/projects/:projectId/revision', <RevisionPage />)
  await vi.waitFor(() => expect(button('수정 계약 반영').disabled).toBe(true))
  const checkbox = () => field<HTMLInputElement>('input[type="checkbox"]')
  const carry = () => field<HTMLSelectElement>('.carry-select select')
  await act(async () => checkbox().click())
  expect(button('수정 계약 반영').disabled).toBe(false)
  expect(carry().value).toBe('deposit')

  const draftKey = ['revision-draft', 'project', 'v2']
  await act(async () => qc.refetchQueries({ queryKey: draftKey }))
  expect(checkbox().checked).toBe(true)
  draft = refreshed
  await act(async () => qc.refetchQueries({ queryKey: draftKey }))

  expect(checkbox().checked).toBe(false)
  expect(button('수정 계약 반영').disabled).toBe(true)
  expect(host.textContent).toContain('초안이 바뀌었어요')
  expect(carry().value).toBe('balance')
  await act(async () => button('수정 계약 반영').click())
  expect(requestBody('/projects/project/revise-contract')).toBeUndefined()
  await act(async () => checkbox().click())
  await act(async () => button('수정 계약 반영').click())
  await vi.waitFor(() => expect(requestBody('/projects/project/revise-contract')).toMatchObject({
    version: refreshed.project_version,
    contract_amount: '200000',
    due_date: '2026-06-22',
    payment_terms: [
      { key: 'deposit', label: '새 선금', amount: '50000' },
      { key: 'balance', label: '새 잔금', amount: '150000' },
    ],
    carry: [{ from_term_id: 'old', to_key: 'balance' }],
  }))
})

it('납기 없는 프로젝트를 선택하면 앞서 선택한 프로젝트의 날짜가 저장되지 않는다', async () => {
  const draft: ProjectDraft = {
    contract_id: contract.id, contract_title: contract.title, version_no: 2, name: '디자인 계약',
    client_id: null, job_type: 'design', start_date: null, due_date: null, contract_amount: '100000',
    payment_terms_text: null, payment_terms: [{ stage: 'balance', label: '잔금', amount: '100000', requirement: null, seq: 1 }],
    tasks: [], linked_project_id: null,
  }
  qc.setQueryData(meKey, { job_type: 'design' })
  qc.setQueryData(keys.clients, [])
  qc.setQueryData(keys.projectList('all'), { items: [
    { id: 'A', name: '프로젝트 A', status: 'active', client: { name: '거래처 A' }, start_date: '2026-05-10', due_date: '2026-06-01' },
    { id: 'B', name: '프로젝트 B', status: 'active', client: { name: '거래처 B' }, start_date: null, due_date: null },
  ] })
  fetchMock.mockImplementation(async (url) => {
    if (url === '/api/v1/contracts/contract/project-draft') return Response.json(draft)
    if (url === '/api/v1/contracts/contract/project') return Response.json({ id: 'B' })
    throw new Error(String(url))
  })
  await render('/contracts/contract/project', '/contracts/:contractId/project', <ContractProjectPage />)
  const select = await vi.waitFor(() => field<HTMLSelectElement>('select'))
  const selectTarget = (id: string) => act(async () => {
    select.value = id
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await selectTarget('A')
  const dueDate = field<HTMLInputElement>('#project-due-date')
  expect(dueDate.value).toBe('2026-06-01')
  await act(async () => input(dueDate, '2026-06-13'))
  expect(dueDate.value).toBe('2026-06-13')
  await selectTarget('B')
  await act(async () => field<HTMLInputElement>('#terms-confirm').click())
  await act(async () => button('확인하고 프로젝트에 연결').click())
  await vi.waitFor(() => expect(requestBody('/contracts/contract/project')).toMatchObject({
    project_id: 'B', name: '프로젝트 B', start_date: null, due_date: null,
  }))
})

it.each(['failed', 'cancelled', 'succeeded'] as const)('분석이 %s로 끝나면 크레딧 잔액을 다시 읽는다', async (status) => {
  const job: NonNullable<AnalysisView['latest_job']> = {
    id: 'job', kind: 'analyze', stage: null, status: 'queued', attempts: 0, max_attempts: 2,
    error_code: null, created_at: contract.uploaded_at, started_at: null, finished_at: null, cancel_requested: false,
  }
  const creditSummary = { balance: 3, has_server_ai: true }
  let balance = 3
  let analysis: AnalysisView = { analysis: null, latest_job: null }
  const readyContract: ContractDetail = { ...contract, status: 'ready' }
  seedContract(readyContract)
  qc.setQueryData(aiCreditsKey, creditSummary)
  qc.setQueryData(analysisKeys.status, { commercial: { available: true, provider: 'gemini' } })
  qc.setQueryData(analysisKeys.view(contract.id), analysis)
  fetchMock.mockImplementation(async (url) => {
    if (url === '/api/v1/ai/credits') return Response.json({ ...creditSummary, balance })
    if (url === '/api/v1/contracts/contract') return Response.json(readyContract)
    if (url === '/api/v1/contracts/contract/analysis') return Response.json(analysis)
    if (url === '/api/v1/contracts/contract/analyze') {
      balance = 0
      analysis = { analysis: null, latest_job: job }
      return Response.json({ job_id: job.id })
    }
    throw new Error(String(url))
  })
  await render('/contracts/contract', '/contracts/:contractId', <ContractDetailPage />)
  await act(async () => field<HTMLInputElement>('input[type="checkbox"]').click())
  await act(async () => button('계약 분석 시작').click())
  await vi.waitFor(() => {
    expect(host.textContent).toContain('계약서를 분석하고 있어요')
    expect(qc.getQueryData(aiCreditsKey)).toMatchObject({ balance: 0 })
  })

  if (status !== 'succeeded') balance = 3
  analysis = {
    latest_job: { ...job, status },
    analysis: status === 'succeeded' ? {
      job_id: job.id, analyzed_at: contract.uploaded_at, llm_mode: 'commercial', provider: 'gemini',
      model_id: null, job_type: 'design', rules_version: null, prompt_version: null,
      counts: { total: 0, caution: 0, needs_check: 0, confirmed: 0 }, results: [],
    } : null,
  }
  await act(async () => qc.refetchQueries({ queryKey: analysisKeys.view(contract.id) }))
  await vi.waitFor(() => expect(fetchMock.mock.calls.filter(([url]) => url === '/api/v1/ai/credits')).toHaveLength(2))
  if (status === 'succeeded') {
    expect(host.querySelector('#analysis-title')).toBeNull()
  } else {
    expect(button('계약 분석 시작').disabled).toBe(false)
  }
})

function seedContract(data: ContractDetail) {
  qc.setQueryData(contractKeys.detail(contract.id), data)
  qc.setQueryData(contractKeys.text(contract.id, contract.version_id), { pages: [] })
  qc.setQueryData(analysisKeys.view(contract.id), { analysis: null, latest_job: null })
  qc.setQueryData(analysisKeys.status, { commercial: { available: false } })
  qc.setQueryData(aiCreditsKey, { balance: 0, has_server_ai: false })
}

it('분석 중에는 프로젝트 초안으로 이동할 수 없고 분석이 끝나면 링크가 열린다', async () => {
  seedContract({ ...contract, status: 'analyzing' })
  await render('/contracts/contract', '/contracts/:contractId', <ContractDetailPage />)
  const projectLink = 'a[href="/contracts/contract/project"]'
  expect(host.querySelector(projectLink)).toBeNull()
  await act(async () => { qc.setQueryData(contractKeys.detail(contract.id), { ...contract, status: 'analyzed' }) })
  expect(field(projectLink).textContent).toBe('프로젝트 생성')
})

it.each([
  ['선금 30% · 잔금 60%', '합계'],
  ['선금 -20% · 잔금 80%', '0%보다'],
  ['선금 -20% · 잔금 120%', '0%보다'],
  ['선금 0% · 잔금 100%', '0%보다'],
])('올바르지 않은 지급 비율(%s)은 계약 조건 확인 전에 안내한다', async (invalid, error) => {
  const fields: ContractDetail['fields'] = [
    { key: 'contract_amount', confirmed_value: null, extracted_value: '100000', evidence: null, status: 'unconfirmed', confirmed_at: null },
    { key: 'final_due_date', confirmed_value: null, extracted_value: '2026-06-01', evidence: null, status: 'unconfirmed', confirmed_at: null },
  ]
  seedContract({ ...contract, fields })
  fetchMock.mockImplementation(async (url) => {
    if (url === '/api/v1/contracts/contract/fields') return Response.json({ ...contract, status: 'ready' })
    throw new Error(String(url))
  })
  await render('/contracts/contract', '/contracts/:contractId', <ContractDetailPage />)
  const terms = field<HTMLInputElement>('#review-payment-terms')
  await act(async () => {
    input(terms, invalid)
    field<HTMLInputElement>('#review-confirm').click()
  })
  expect(button('확인 완료').disabled).toBe(true)
  expect(field('#review-payment-terms-message').textContent).toContain(error)
  await act(async () => field('form:has(#review-payment-terms)').dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(requestBody('/contracts/contract/fields')).toBeUndefined()

  for (const valid of ['검수 후 일주일 내 지급', '선금 33.3% · 중도금 33.3% · 잔금 33.4%']) {
    await act(async () => input(terms, valid))
    expect(button('확인 완료').disabled).toBe(false)
  }
  const preset = [...host.querySelectorAll<HTMLInputElement>('input[name="payment-mode"]')]
    .find((radio) => radio.parentElement?.textContent?.includes('선금 50%'))!
  await act(async () => preset.click())
  await act(async () => button('확인 완료').click())
  await vi.waitFor(() => expect(requestBody('/contracts/contract/fields')).toMatchObject({
    confirm: true, values: { payment_terms: '계약 체결 후 선금 50% · 검수 완료 후 잔금 50%' },
  }))
})

it('원본 PDF 요청이 실패해도 뷰어에서 같은 원본을 다시 불러온다', async () => {
  const url = '/api/v1/contracts/contract/file'
  getDocument.mockImplementationOnce(() => ({
    promise: Promise.reject(new Error('503 Service Unavailable')),
    destroy: async () => {},
  }))
  await render('/pdf', '/pdf', <PdfViewer url={url} page={1} onPageChange={() => {}} />)
  expect(host.textContent).toContain('PDF를 표시할 수 없어요')
  await act(async () => button('다시 불러오기').click())
  const expectedOptions = {
    url,
    withCredentials: true,
    cMapUrl: '/pdfjs/cmaps/',
    cMapPacked: true,
    standardFontDataUrl: '/pdfjs/standard_fonts/',
  }
  expect(getDocument.mock.calls).toEqual([[expectedOptions], [expectedOptions]])
  expect(host.textContent).not.toContain('PDF를 표시할 수 없어요')
  expect(field('canvas').getAttribute('aria-label')).toBe('원본 1쪽')
  expect(host.textContent).toContain('1 / 1쪽')
})
