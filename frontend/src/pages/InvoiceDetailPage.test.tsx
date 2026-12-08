import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { invoiceKeys, type InvoiceDetail } from '../api/invoices'
import { addDaysIso, todayKstIso } from '../lib/format'
import { InvoiceDetailPage } from './InvoiceDetailPage'

const today = todayKstIso()
const initialInvoice: InvoiceDetail = {
  id: 'invoice',
  invoice_no: 'INV-TEST',
  title: '웹사이트 구축',
  status: 'issued',
  project_id: 'project',
  project_name: '웹사이트 제작',
  client_name: '거래처',
  total: '1200000',
  paid_amount: '0',
  balance: '1200000',
  payment_status: 'unpaid',
  is_overdue: false,
  issue_date: today,
  due_date: today,
  created_at: today,
  subtotal: '1200000',
  tax_amount: '0',
  withholding_amount: '0',
  adjustment_note: null,
  items: [],
  payments: [],
  snapshot: null,
  replaces_invoice_id: null,
  replaced_by_invoice_id: null,
  cancelled_at: null,
  cancel_reason: null,
  version: today,
  issue_version: 1,
}

function renderInvoice(changes: Partial<InvoiceDetail>) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(invoiceKeys.detail(initialInvoice.id), { ...initialInvoice, ...changes })
  return renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/invoices/invoice']}>
        <Routes>
          <Route element={<Outlet context={{}} />}>
            <Route path="/invoices/:invoiceId" element={<InvoiceDetailPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('인보이스 안내 문구', () => {
  it('기한이 지났더라도 완납된 인보이스에서는 입금 감사 인사만 제공한다', () => {
    const html = renderInvoice({ payment_status: 'paid', paid_amount: '1200000', balance: '0', due_date: addDaysIso(today, -1) })
    expect(html).toContain('입금 감사 인사')
    expect(html).not.toContain('연체 정중 독촉')
    expect(html).not.toContain('입금 리마인드')
    expect(html).not.toContain('발행 안내')
  })

  it('지급 기한 당일에는 미입금 리마인드만 제공한다', () => {
    const html = renderInvoice({})
    expect(html).toContain('입금 리마인드')
    expect(html).not.toContain('연체 정중 독촉')
    expect(html).not.toContain('입금 감사 인사')
  })

  it('기한이 지나고 입금이 남아 있을 때 연체 안내를 제공한다', () => {
    const html = renderInvoice({
      payment_status: 'partial',
      paid_amount: '600000',
      balance: '600000',
      is_overdue: true,
      due_date: addDaysIso(today, -1),
    })
    expect(html).toContain('연체 정중 독촉')
    expect(html).not.toContain('입금 리마인드')
    expect(html).not.toContain('입금 감사 인사')
  })

  it('입금이 없고 청구액이 0원이면 입금 감사 인사를 제공하지 않는다', () => {
    const html = renderInvoice({ total: '0', paid_amount: '0', balance: '0', payment_status: 'paid' })
    expect(html).not.toContain('입금 감사 인사')
    expect(html).not.toContain('입금 리마인드')
  })
})
