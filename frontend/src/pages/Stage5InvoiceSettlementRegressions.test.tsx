// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { meKey } from '../api/auth'
import { clientServiceKey } from '../api/clientService'
import { invoiceKeys, type BillingCandidates, type InvoiceDetail } from '../api/invoices'
import { keys } from '../api/projects'
import { sharingKeys } from '../api/sharing'
import { InvoiceDetailPage } from './InvoiceDetailPage'
import { InvoiceFormPage } from './InvoiceFormPage'
import { InvoicesPage } from './InvoicesPage'
import { SettlementPage } from './SettlementPage'

const date = '2026-12-08'
const issuer = { issuer_name: '홍길동', issuer_email: 'hong@example.com', bank_name: '은행', bank_account: '1234' }
const stage: InvoiceDetail['items'][number] = {
  id: 'item', position: 0, kind: 'payment_stage', description: '선금', detail: null, quantity: '1',
  unit_price: '1000', amount: '1000', payment_term_id: 'term', task_id: null,
  basis_confirmation_required: false, basis_note: null, basis_confirmed_at: null,
}
const draft: InvoiceDetail = {
  id: 'inv', project_id: 'project', project_name: '홈페이지', client_name: '고객사',
  invoice_no: null, title: '홈페이지 선금', status: 'draft', total: '1000',
  paid_amount: '0', balance: '1000', payment_status: 'unpaid', is_overdue: false,
  issue_date: null, due_date: date, created_at: date, subtotal: '1000', tax_amount: '0',
  withholding_amount: '0', adjustment_note: null, items: [stage], payments: [],
  snapshot: null, replaces_invoice_id: null, replaced_by_invoice_id: null,
  cancelled_at: null, cancel_reason: null, version: '2026-12-08T00:00:00Z', issue_version: 7,
}
const issued: InvoiceDetail = { ...draft, status: 'issued', invoice_no: 'INV-1', issue_date: date }
const candidates: BillingCandidates = {
  project_id: 'project', contract_version_id: null, payment_terms: [{
    payment_term_id: 'term', seq: 1, stage: 'deposit', label: '선금', amount: '1000',
    requirement: null, billed_amount: '0', drafted_amount: '0', carried_amount: '0', remaining_amount: '1000',
  }], tasks: [],
}
const fetchMock = vi.fn<typeof fetch>()
let qc: QueryClient
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  notifyManager.setScheduler(queueMicrotask)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(meKey, issuer)
  qc.setQueryData(keys.projectList('all'), { items: [] })
  qc.setQueryData(clientServiceKey('/projects/project'), { deliveries: [] })
  qc.setQueryData(invoiceKeys.detail('inv'), draft)
  qc.setQueryData(invoiceKeys.candidates('project'), candidates)
  qc.setQueryData([...sharingKeys.income, 'months=6'], { months: [] })
  qc.setQueryData([...sharingKeys.paymentSchedule, 'all'], [])
  fetchMock.mockImplementation(async () => Response.json({}, { status: 404 }))
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  qc.clear()
  fetchMock.mockReset()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

async function render(url: string) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <Routes>
          <Route element={<Outlet context={issuer} />}>
            <Route path="/invoices" element={<InvoicesPage />} />
            <Route path="/invoices/new" element={<InvoiceFormPage />} />
            <Route path="/invoices/:invoiceId/edit" element={<InvoiceFormPage />} />
            <Route path="/invoices/:invoiceId" element={<InvoiceDetailPage />} />
            <Route path="/settlement" element={<SettlementPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function button(label: string) {
  return [...host.querySelectorAll('button')].find((node) => node.textContent?.trim() === label || node.getAttribute('aria-label') === label)
}

async function click(label: string) {
  const target = button(label)
  expect(target?.disabled, label).toBe(false)
  await act(async () => target?.click())
}

function field(label: string) {
  const wrapper = [...host.querySelectorAll('label')].find((node) => node.textContent?.trim() === label)
  const input = wrapper?.control ?? host.querySelector(`input[aria-label="${label}"]`)
  if (!(input instanceof HTMLInputElement)) throw new Error(`입력란 없음: ${label}`)
  return input
}

async function enter(label: string, value: string) {
  const input = field(label)
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function settled(assertion: () => void) {
  await vi.waitFor(async () => {
    await act(async () => {})
    assertion()
  })
}

function requests(method: string, path: string) {
  return fetchMock.mock.calls.filter(([url, init]) => init?.method === method && url === '/api/v1' + path)
}

function submitted(method: string, path: string) {
  return JSON.parse(String(requests(method, path).at(-1)?.[1]?.body))
}

const conflict = () => Response.json({ error: { code: 'version_conflict' } }, { status: 409 })

it('지급 조건이 없는 단계는 발행할 수 있고, 409 뒤 최신 금액과 발행 버전으로 다시 확인한다', async () => {
  const latest = { ...draft, issue_version: 8, subtotal: '1500', total: '1500' }
  fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/v1/invoices/inv/issue') {
      return requests('POST', '/invoices/inv/issue').length === 1 ? conflict() : Response.json(issued)
    }
    return Response.json(init?.method === 'GET' ? latest : {})
  })
  await render('/invoices/inv')
  await click('발행')
  await click('1,000원 발행')
  await settled(() => expect(host.textContent).toContain('초안이 변경되어 최신 금액을 다시 확인해 주세요'))
  expect(submitted('POST', '/invoices/inv/issue')).toEqual({ due_date: date, version: 7 })
  expect(requests('GET', '/invoices/inv')).toHaveLength(1)
  await click('1,500원 발행')
  await settled(() => expect(submitted('POST', '/invoices/inv/issue')).toEqual({ due_date: date, version: 8 }))
})

it('서버가 확인을 요구한 지급 단계가 미확인 상태면 발행을 막는다', async () => {
  qc.setQueryData(invoiceKeys.detail('inv'), { ...draft, items: [{ ...stage, basis_confirmation_required: true }] })
  await render('/invoices/inv')
  await click('발행')
  expect(button('1,000원 발행')?.disabled).toBe(true)
  expect(host.textContent).toContain('아직 조건을 확인하지 않은 단계가 있어요')
  expect(requests('POST', '/invoices/inv/issue')).toHaveLength(0)
})

it.each([true, false])('편집 시 지급 조건 확인 표시는 서버 항목 플래그를 따른다 (%s)', async (required) => {
  qc.setQueryData(invoiceKeys.detail('inv'), { ...draft, items: [{ ...stage, basis_confirmation_required: required }] })
  qc.setQueryData(invoiceKeys.candidates('project'), {
    ...candidates, payment_terms: [{ ...candidates.payment_terms[0], requirement: required ? null : '계약서 참고 문구' }],
  })
  await render('/invoices/inv/edit')
  expect(host.textContent?.includes('지급 조건을 확인했습니다')).toBe(required)
  expect(host.textContent?.includes('지급 조건 확인 체크가 비어 있어요')).toBe(required)
})

it('입금 전송 중에는 Esc, 닫기, 다시 열기, 재제출을 막고 한 번만 기록한다', async () => {
  qc.setQueryData(invoiceKeys.detail('inv'), issued)
  let respond: (value: Response) => void = () => {}
  fetchMock.mockImplementation(async (url) => url === '/api/v1/invoices/inv/payments'
    ? new Promise<Response>((resolve) => { respond = resolve })
    : Response.json({ ...issued, balance: '0', paid_amount: '1000', payment_status: 'paid' }))
  await render('/invoices/inv')
  await click('+ 입금 기록')
  await act(async () => field('통장 등에서 실제 입금을 확인했습니다').click())
  const form = host.querySelector('#payment-form')
  await act(async () => {
    for (let i = 0; i < 2; i++) form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  await settled(() => expect(button('기록 중…')?.disabled).toBe(true))
  await act(async () => {
    host.querySelector('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }))
    button('닫기')?.click()
    button('+ 입금 기록')?.click()
  })
  expect(host.querySelectorAll('dialog[open]')).toHaveLength(1)
  expect(button('취소')?.disabled).toBe(true)
  expect(button('+ 입금 기록')?.disabled).toBe(true)
  const calls = requests('POST', '/invoices/inv/payments')
  expect(calls).toHaveLength(1)
  expect(new Headers(calls[0]?.[1]?.headers).get('Idempotency-Key')).toBeTruthy()
  await act(async () => respond(Response.json({ ...issued, balance: '0', paid_amount: '1000', payment_status: 'paid' })))
  await settled(() => expect(host.querySelector('dialog')).toBeNull())
})

it('입금 응답이 끊긴 뒤 같은 내용으로 다시 시도하면 전송 키가 유지된다', async () => {
  qc.setQueryData(invoiceKeys.detail('inv'), issued)
  fetchMock.mockImplementation(async (url) => {
    if (url !== '/api/v1/invoices/inv/payments') return Response.json(issued)
    if (requests('POST', '/invoices/inv/payments').length === 1) throw new TypeError('network interrupted')
    return Response.json({ ...issued, balance: '0', paid_amount: '1000', payment_status: 'paid' })
  })
  await render('/invoices/inv')
  await click('+ 입금 기록')
  await act(async () => field('통장 등에서 실제 입금을 확인했습니다').click())
  await click('입금 기록')
  await settled(() => expect(host.querySelector('dialog [role="alert"]')).not.toBeNull())
  await click('닫기')
  await click('+ 입금 기록')
  await act(async () => field('통장 등에서 실제 입금을 확인했습니다').click())
  await click('입금 기록')
  await settled(() => expect(requests('POST', '/invoices/inv/payments')).toHaveLength(2))
  const keys = requests('POST', '/invoices/inv/payments')
    .map(([, init]) => new Headers(init?.headers).get('Idempotency-Key'))
  expect(keys[0]).toBeTruthy()
  expect(keys[1]).toBe(keys[0])
})

it('세금 프리셋은 항목 금액과 시간제 수량에 따라 다시 계산하고, 직접 입력한 금액은 유지한다', async () => {
  qc.setQueryData(invoiceKeys.candidates('project'), {
    ...candidates,
    tasks: [{ task_id: 'task', title: '시간 작업', hours: '1.50', hourly_rate: '100', billed_amount: '0', status: 'done', completed_at: null }],
  })
  await render('/invoices/new?project=project&term=term')
  await click('+ 부가세 10%')
  expect(field('세액').value).toBe('100')
  await enter('청구 금액', '505')
  expect(field('세액').value).toBe('51')
  const task = [...host.querySelectorAll('label')].find((label) => label.textContent?.includes('시간 작업'))?.control
  await act(async () => task?.click())
  expect(field('세액').value).toBe('66')
  await click('− 원천징수 3.3%')
  expect(field('원천징수').value).toBe('22')
  await enter('청구 금액', '750')
  expect(field('원천징수').value).toBe('30')
  expect(host.querySelector('.inv-summary-total dd')?.textContent).toBe('870원')
  await enter('원천징수', '55')
  expect(field('조정 근거').value).toBe('')
  await enter('청구 금액', '850')
  expect(field('원천징수').value).toBe('55')
  expect(host.querySelector('.inv-summary-total dd')?.textContent).toBe('945원')
})

it.each([
  ['-100', '마이너스 기호를 넣을 수 없어요'],
  ['12.50', '소수점 없이 원 단위로 입력해 주세요'],
])('추가 금액 %s의 입력을 유지하고 저장을 막는다', async (value, message) => {
  await render('/invoices/new?project=project&term=term')
  await click('+ 항목 추가')
  await enter('항목', '추가 시안')
  await enter('금액', value)
  expect(field('금액').value).toBe(value)
  expect(host.textContent).toContain(message)
  expect(button('초안 저장')?.disabled).toBe(true)
  await act(async () => host.querySelector('form.contract-layout')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(requests('POST', '/invoices')).toHaveLength(0)
  await enter('금액', '1250')
  expect(button('초안 저장')?.disabled).toBe(false)
})

it('같은 이벤트 틱의 초안 제출 두 건을 하나의 키가 포함된 POST로 처리한다', async () => {
  let respond: (value: Response) => void = () => {}
  fetchMock.mockImplementation(async (url) => url === '/api/v1/invoices'
    ? new Promise<Response>((resolve) => { respond = resolve })
    : Response.json({}, { status: 404 }))
  await render('/invoices/new?project=project&term=term')
  expect(button('초안 저장')?.disabled).toBe(false)
  const form = host.querySelector('form.contract-layout')
  await act(async () => {
    for (let i = 0; i < 2; i++) form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }))
  })
  const posts = requests('POST', '/invoices')
  expect(posts).toHaveLength(1)
  expect(new Headers(posts[0]?.[1]?.headers).get('Idempotency-Key')).toBeTruthy()
  await act(async () => respond(Response.json(draft)))
  await settled(() => expect(host.querySelector('h1')?.textContent).toBe('인보이스 초안'))
})

it('초안 수정 409는 폼 입력을 보존하고 최신 버전으로 다시 저장한다', async () => {
  const latest = { ...draft, version: '2026-12-08T01:00:00Z', title: '다른 곳에서 수정한 제목' }
  fetchMock.mockImplementation(async (url, init) => {
    if (url === '/api/v1/invoices/inv') {
      if (init?.method === 'PUT') return requests('PUT', '/invoices/inv').length === 1 ? conflict() : Response.json(latest)
      return Response.json(latest)
    }
    return Response.json({}, { status: 404 })
  })
  await render('/invoices/inv/edit')
  await enter('제목', '보존할 제목')
  await enter('청구 금액', '955')
  await click('초안 저장')
  await settled(() => expect(host.textContent).toContain('최신 초안 버전을 불러왔어요'))
  expect(requests('GET', '/invoices/inv')).toHaveLength(1)
  expect(field('제목').value).toBe('보존할 제목')
  expect(field('청구 금액').value).toBe('955')
  await click('초안 저장')
  await settled(() => expect(submitted('PUT', '/invoices/inv')).toMatchObject({
    title: '보존할 제목', version: latest.version, items: [{ unit_price: '955' }],
  }))
})

it('편집 도중 발행된 경우에도 입력한 내용을 남기고 추가 저장을 막는다', async () => {
  fetchMock.mockImplementation(async (_url, init) => init?.method === 'PUT' ? conflict() : Response.json(issued))
  await render('/invoices/inv/edit')
  await enter('제목', '보존할 제목')
  await click('초안 저장')
  await settled(() => expect(host.textContent).toContain('이미 발행된 인보이스예요'))
  expect(field('제목').value).toBe('보존할 제목')
  expect(button('초안 저장')?.disabled).toBe(true)
  expect(requests('PUT', '/invoices/inv')).toHaveLength(1)
})

it.each(['cancel', 'payments'])('%s 409에서 상세를 즉시 다시 읽는다', async (action) => {
  qc.setQueryData(invoiceKeys.detail('inv'), issued)
  fetchMock.mockImplementation(async (url, init) => {
    if (url === `/api/v1/invoices/inv/${action}`) return conflict()
    if (url === '/api/v1/invoices/inv' && init?.method === 'GET') {
      return Response.json({ ...issued, total: '950', balance: '950' })
    }
    return Response.json({}, { status: 404 })
  })
  await render('/invoices/inv')
  if (action === 'cancel') {
    await click('인보이스 취소')
    await enter('사유', '잘못 발행')
    const confirm = host.querySelector<HTMLButtonElement>('dialog button.btn-danger')
    expect(confirm?.textContent?.trim()).toBe('인보이스 취소')
    await act(async () => confirm?.click())
  } else {
    await click('+ 입금 기록')
    await act(async () => field('통장 등에서 실제 입금을 확인했습니다').click())
    await click('입금 기록')
  }
  await settled(() => expect(host.textContent).toContain('950원'))
  expect(requests('GET', '/invoices/inv')).toHaveLength(1)
})

it('목록은 커서로 다음 페이지를 추가하고 CSV는 같은 필터의 101건을 담는다', async () => {
  const first = Array.from({ length: 100 }, (_, i) => ({ ...issued, id: `row-${i}`, title: `첫 페이지 ${i}` }))
  const second = { ...issued, id: 'last', title: '마지막 인보이스' }
  const seen: URLSearchParams[] = []
  fetchMock.mockImplementation(async (url) => {
    const parsed = new URL(String(url), 'http://localhost')
    if (parsed.pathname !== '/api/v1/invoices') return Response.json({}, { status: 404 })
    seen.push(parsed.searchParams)
    return parsed.searchParams.has('cursor')
      ? Response.json({ items: [second], next_cursor: null })
      : Response.json({ items: first, next_cursor: 'next' })
  })
  let exported: Blob | undefined
  Object.defineProperties(URL, {
    createObjectURL: { configurable: true, value: (blob: Blob) => { exported = blob; return 'blob:invoices' } },
    revokeObjectURL: { configurable: true, value: () => {} },
  })
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
  try {
    await render('/invoices?group=unpaid&month=2026-12&project=project')
    await settled(() => expect(button('더 보기')).toBeDefined())
    expect(host.textContent).not.toContain(second.title)
    await click('CSV 내보내기')
    await settled(() => expect(exported).toBeDefined())
    const csv = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(String(reader.result))
      reader.onerror = () => reject(reader.error)
      if (exported) reader.readAsText(exported)
    })
    expect(csv.split('\n')).toHaveLength(102)
    expect(csv).toContain(second.title)
    expect(host.textContent).not.toContain(second.title)
    await click('더 보기')
    await settled(() => expect(host.textContent).toContain(second.title))
    expect(host.textContent).toContain(first[0]?.title)
    expect(button('더 보기')).toBeUndefined()
    expect(seen.map((params) => params.get('cursor'))).toEqual([null, null, 'next', 'next'])
    expect(seen.every((params) => params.get('group') === 'unpaid' &&
      params.get('month') === '2026-12' && params.get('project_id') === 'project')).toBe(true)
  } finally {
    Reflect.deleteProperty(URL, 'createObjectURL')
    Reflect.deleteProperty(URL, 'revokeObjectURL')
  }
})

it('정산은 실제 입금액과 발행 기준 공급가액·세금을 별도 표시한다', async () => {
  qc.setQueryData([...sharingKeys.income, 'months=12'], {
    paid_total: '3000', subtotal_total: '7777', tax_total: '123', withholding_total: '45', received_total: '9999',
    months: [{ month: '2026-12', paid_total: '3000', received: '9999', billed: '7855' }],
  })
  await render('/settlement')
  for (const [label, amount] of [
    ['총 입금액', '3,000원'], ['발행 공급가액', '7,777원'], ['발행 부가세', '123원'], ['발행 원천징수', '45원'],
  ]) {
    const node = [...host.querySelectorAll('*')].find((el) => el.childElementCount === 0 && el.textContent === label)
    expect(node?.closest('article')?.textContent).toContain(amount)
  }
  expect(host.textContent).not.toContain('9,999원')
})

it('취소된 인보이스는 문서 안에 취소를 표시하고 취소 파일명으로 PDF를 받는다', async () => {
  qc.setQueryData(invoiceKeys.detail('inv'), { ...issued, status: 'cancelled', cancel_reason: '정정' })
  await render('/invoices/inv')
  expect(host.querySelector('article.doc-page')?.textContent).toContain('취소된 인보이스예요.')
  const pdf = host.querySelector<HTMLAnchorElement>('a[download="INV-1-취소.pdf"]')
  expect(pdf?.getAttribute('href')).toBe('/api/v1/invoices/inv/pdf?download=true')
})
