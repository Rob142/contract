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
import { InvoiceDetailPage } from '../pages/InvoiceDetailPage'
import { InvoiceFormPage } from '../pages/InvoiceFormPage'

const date = '2026-12-08'
const issuer = { issuer_name: '홍길동', issuer_email: 'hong@example.com', bank_name: '은행', bank_account: '1234' }
const zeroTotalDraft: InvoiceDetail = {
  id: 'inv', project_id: 'project', project_name: '홈페이지', client_name: '고객사',
  invoice_no: null, title: '홈페이지 선금', status: 'draft', total: '0',
  paid_amount: '0', balance: '0', payment_status: 'unpaid', is_overdue: false,
  issue_date: null, due_date: date, created_at: date, subtotal: '1000', tax_amount: '0',
  withholding_amount: '1000', adjustment_note: null, payments: [],
  snapshot: null, replaces_invoice_id: null, replaced_by_invoice_id: null,
  cancelled_at: null, cancel_reason: null, version: '2026-12-08T00:00:00Z', issue_version: 1,
  items: [{
    id: 'item', position: 0, kind: 'payment_stage', description: '선금', detail: null, quantity: '1',
    unit_price: '1000', amount: '1000', payment_term_id: 'term', task_id: null,
    basis_confirmation_required: false, basis_note: null, basis_confirmed_at: null,
  }],
}
const candidates: BillingCandidates = {
  project_id: 'project', contract_version_id: null, tasks: [],
  payment_terms: [{
    payment_term_id: 'term', seq: 1, stage: 'deposit', label: '선금', amount: '1000',
    requirement: null, billed_amount: '0', drafted_amount: '0', carried_amount: '0', remaining_amount: '1000',
  }],
}
const fetchMock = vi.fn<typeof fetch>()
let qc: QueryClient
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('fetch', fetchMock)
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  notifyManager.setScheduler(queueMicrotask)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(meKey, issuer)
  qc.setQueryData(keys.projectList('all'), { items: [] })
  qc.setQueryData(clientServiceKey('/projects/project'), { deliveries: [] })
  qc.setQueryData(invoiceKeys.detail('inv'), zeroTotalDraft)
  qc.setQueryData(invoiceKeys.candidates('project'), candidates)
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
  vi.unstubAllGlobals()
})

async function render(path: string) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route element={<Outlet context={issuer} />}>
            <Route path="/invoices/new" element={<InvoiceFormPage />} />
            <Route path="/invoices/:invoiceId" element={<InvoiceDetailPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function button(label: string) {
  return [...host.querySelectorAll('button')].find((node) => node.textContent?.trim() === label)
}

function posts(path: string) {
  return fetchMock.mock.calls.filter(([url, init]) => init?.method === 'POST' && url === '/api/v1' + path)
}

it('양수 항목이 있어도 원천징수 후 청구 총액이 0원이면 발행을 막는다', async () => {
  await render('/invoices/inv')
  expect(button('발행')?.disabled).toBe(false)
  await act(async () => button('발행')?.click())
  expect(button('0원 발행')?.disabled).toBe(true)
  expect(host.querySelector('[aria-label="발행 전 점검"]')?.textContent).toContain('청구할 금액이 1원 이상이어야')
  await act(async () => host.querySelector('#issue-form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(posts('/invoices/inv/issue')).toHaveLength(0)
})

it('지급 조건이 없는 단계도 청구 금액을 비우면 저장을 막는다', async () => {
  await render('/invoices/new?project=project&term=term')
  expect(button('초안 저장')?.disabled).toBe(false)
  const amount = [...host.querySelectorAll('label')].find((node) => node.textContent?.trim() === '청구 금액')?.control
  if (!(amount instanceof HTMLInputElement)) throw new Error('청구 금액 입력란을 찾을 수 없어요.')
  const enterAmount = async (value: string) => {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(amount, value)
      amount.dispatchEvent(new Event('input', { bubbles: true }))
    })
  }
  await enterAmount('')
  expect(button('초안 저장')?.disabled).toBe(true)
  expect(host.textContent).toContain('선택한 지급 단계의 청구 금액을 입력해 주세요')
  await act(async () => amount.form?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })))
  expect(posts('/invoices')).toHaveLength(0)

  await enterAmount('750')
  expect(button('초안 저장')?.disabled).toBe(false)
  await act(async () => button('초안 저장')?.click())
  expect(posts('/invoices')).toHaveLength(1)
  expect(JSON.parse(String(posts('/invoices').at(0)?.[1]?.body))).toMatchObject({
    items: [{ payment_term_id: 'term', unit_price: '750' }],
  })
})
