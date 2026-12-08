import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { analysisKeys, type AnalysisView } from '../api/analysis'
import { meKey, type User } from '../api/auth'
import { contractKeys, type ContractDetail, type ContractList } from '../api/contracts'
import { type InfiniteData } from '@tanstack/react-query'
import { invoiceKeys, type InvoiceList } from '../api/invoices'
import { keys, type Dashboard } from '../api/projects'
import { sharingKeys } from '../api/sharing'
import { AnalysisPage } from './AnalysisPage'
import { ContractDetailPage } from './ContractDetailPage'
import { ContractsPage } from './ContractsPage'
import { InvoicesPage } from './InvoicesPage'
import { SettlementPage } from './SettlementPage'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

describe('Stitch Stage 3 (AnalysisPage ai_1, InvoicesPage & SettlementPage _3)', () => {
  it('AnalysisPage renders dual draft mode tabs, quick clause copy, and clean Korean labels without internal prompt jargon', () => {
    const qc = makeQc()
    const contractId = 'c-101'
    qc.setQueryData<ContractDetail>(contractKeys.detail(contractId), {
      id: contractId,
      title: '브라이트앱 수정 계약서',
      job_type: 'design',
      status: 'analyzed',
      version_no: 2,
      version_id: 'v-2',
      project_id: null,
      created_at: '2026-12-01T00:00:00Z',
      updated_at: '2026-12-06T00:00:00Z',
      fields: [],
      versions: [],
      job: null,
      extraction: null,
      page_count: 3,
      contract_amount: '3000000',
      final_due_date: '2026-12-30',
      client_name: '브라이트앱',
    } as unknown as ContractDetail)

    qc.setQueryData<AnalysisView>(analysisKeys.view(contractId), {
      analysis: {
        job_id: 'j-1',
        analyzed_at: '2026-12-06T09:00:00Z',
        llm_mode: 'commercial',
        provider: 'openai',
        model_id: 'gpt-5',
        job_type: 'design',
        rules_version: '1',
        prompt_version: '1',
        counts: { total: 2, caution: 1, needs_check: 0, confirmed: 1 },
        results: [
          {
            id: 'r-1',
            rule_id: 'DES-001',
            rule_title: '수정 횟수',
            importance: 'high',
            status: 'found',
            review_level: 'caution',
            risk_level: 'high',
            title: '수정 횟수 제한 없음',
            explanation: '제4조에 최종 검수 전까지 수정 횟수 제한이 명시되어 있지 않습니다.',
            user_action: '시안 확정 후 포함 수정 횟수를 정하세요.',
            suggestion: '수정 횟수를 3회로 명시하고 초과 수정은 별도 협의합니다.',
            evidence: [{ page_no: 2, block_key: 'p2-b001', quote: '수정 횟수는 제한하지 않는다.', valid: true }],
            validation_status: 'passed',
          },
          {
            id: 'r-2',
            rule_id: 'COM-002',
            rule_title: '대금 지급',
            importance: 'medium',
            status: 'found',
            review_level: 'confirmed',
            risk_level: 'low',
            title: '지급 일정 명시됨',
            explanation: '선금 50%, 잔금 50% 조건이 확인되었습니다.',
            user_action: null,
            suggestion: null,
            evidence: [],
            validation_status: 'passed',
          },
        ],
      },
      latest_job: null,
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/contracts/${contractId}/analysis`]}>
          <Routes>
            <Route path="/contracts/:contractId/analysis" element={<AnalysisPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('브라이트앱 수정 계약서')
    expect(html).toContain('클라이언트 전달용')
    expect(html).toContain('AI 재작성용')
    expect(html).toContain('전달 문구 복사')
    expect(html).toContain('문구 복사')
    expect(html).toContain('수정 요청에 포함')
    expect(html).not.toContain('수정 프롬프트에 포함')
    expect(html).toContain('수정 횟수를 3회로 명시하고 초과 수정은 별도 협의합니다.')
    expect(html).toContain(`/contracts/${contractId}?page=2&amp;block=p2-b001`)
  })

  it('ContractsPage renders 4 clickable KPIs, inline 3-step upload card, and Stitch card-row contract list', () => {
    const qc = makeQc()
    qc.setQueryData(meKey, { id: 'u-1', name: '김서연', job_type: 'design' } as User)
    qc.setQueryData<ContractList>(contractKeys.list('all', ''), {
      items: [
        {
          id: 'c-55',
          title: '모드 스튜디오 리뉴얼 계약서',
          job_type: 'design',
          status: 'analyzed',
          page_count: 4,
          uploaded_at: '2026-12-05T09:00:00Z',
          client: { id: 'cl-1', name: '모드 스튜디오' },
          project_id: null,
        },
      ],
      counts: { all: 1, needs_review: 0, processing: 0, ready: 0, analyzed: 1, failed: 0 },
    } as unknown as ContractList)

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/contracts']}>
          <ContractsPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('전체 계약서')
    expect(html).toContain('AI 검토 완료')
    expect(html).toContain('모드 스튜디오 리뉴얼 계약서')
    expect(html).toContain('4쪽')
    expect(html).toContain('분석 완료')
    expect(html).toContain('프로젝트 만들기')
    expect(html).not.toContain('분석은 이렇게 진행돼요')
  })

  it('InvoicesPage renders Stitch _3 2-column financial view with 6-month chart and payment companion', () => {
    const qc = makeQc()
    qc.setQueryData<InfiniteData<InvoiceList>>([...invoiceKeys.list('all', '', ''), 'pages'], { pageParams: [null], pages: [{
      items: [
        {
          id: 'inv-1',
          invoice_no: 'INV-2026-009',
          title: '잔금 청구',
          project_id: 'p-1',
          project_name: '모드 스튜디오 웹 리뉴얼',
          status: 'issued',
          total: '1500000',
          paid_amount: '0',
          balance: '1500000',
          due_date: '2026-12-01',
          payment_status: 'unpaid',
          is_overdue: true,
        },
      ],
      counts: { all: 1, outstanding: 1, draft: 0, unpaid: 1, partial: 0, paid: 0, overdue: 1, cancelled: 0 },
      kpis: {
        billed_this_month: '3000000',
        paid_total: '4500000',
        outstanding_total: '1500000',
        overdue_count: 1,
        overdue_balance: '1500000',
      },
    } as unknown as InvoiceList] })
    qc.setQueryData([...sharingKeys.income, 'months=6'], {
      received_total: '4500000',
      months: [
        { month: '2026-11', received: '2000000', paid_total: '2000000', billed: '2000000' },
        { month: '2026-12', received: '2500000', billed: '3000000' },
      ],
    })
    qc.setQueryData([...sharingKeys.paymentSchedule, 'all'], [
      {
        project_id: 'p-1',
        name: '모드 스튜디오 웹 리뉴얼',
        job_type: 'design',
        payment_expected_date: '2026-12-20',
        contract_amount: '3000000',
        has_payment_terms: true,
      },
    ])
    qc.setQueryData([...sharingKeys.evidence, ''], [])

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/invoices']}>
          <InvoicesPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('INV-2026-009')
    expect(html).toContain('모드 스튜디오 웹 리뉴얼')
    expect(html).toContain('1,500,000원')
    expect(html).toContain('지급 기한 경과')
    expect(html).toContain('최근 6개월 수입')
    expect(html).toContain('지급 예정 · 정산 증빙')
    expect(html).toContain('CSV 내보내기')
    expect(html).not.toContain('입금은 직접 확인해 주세요')
  })

  it.each(['empty', 'draft', 'cancelled', 'paid'] as const)(
    'InvoicesPage shows the billing action and truthful payment badge for %s history',
    (history) => {
      const qc = makeQc()
      qc.setQueryData<InfiniteData<InvoiceList>>([...invoiceKeys.list('all', '', ''), 'pages'], { pageParams: [null], pages: [{
        items: [],
        next_cursor: null,
        counts: {
          all: history === 'empty' ? 0 : 1,
          outstanding: 0,
          draft: Number(history === 'draft'),
          unpaid: 0,
          partial: 0,
          paid: Number(history === 'paid'),
          overdue: 0,
          cancelled: Number(history === 'cancelled'),
        },
        kpis: {
          billed_this_month: '0',
          paid_total: history === 'paid' ? '300000' : '0',
          outstanding_total: '0',
          overdue_count: 0,
          overdue_balance: '0',
        },
      }] })
      qc.setQueryData<Pick<Dashboard, 'todos'>>(keys.dashboard, {
        todos: [{
          kind: 'stage_to_bill',
          target: 'invoice_new',
          target_id: 'p-1',
          title: '선금 40% 청구하기',
          detail: '다정 로스터리 · 1,200,000원',
          tone: 'action',
        }],
      })

      const html = renderToStaticMarkup(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/invoices']}>
            <InvoicesPage />
          </MemoryRouter>
        </QueryClientProvider>,
      )

      const summary = html.split('aria-label="청구 요약"')[1]?.split('</section>')[0]
      expect(summary).toBeDefined()
      expect(summary?.includes('>완납</span>')).toBe(history === 'paid')
      expect(html).toContain('작성할 인보이스 1건')
      expect(html).toContain('선금 40% 청구하기')
      expect(html).toContain('href="/invoices/new?project=p-1"')
    },
  )

  it('SettlementPage renders tax KPI strip and interactive vertical monthly bar chart', () => {
    const qc = makeQc()
    qc.setQueryData([...sharingKeys.income, 'months=12'], {
      paid_total: '5000000',
      subtotal_total: '5200000',
      tax_total: '200000',
      withholding_total: '33000',
      months: [
        { month: '2026-11', received: '2000000', paid_total: '2000000', billed: '2000000' },
        { month: '2026-12', received: '3000000', paid_total: '3000000', billed: '3500000' },
      ],
    })
    qc.setQueryData([...sharingKeys.paymentSchedule, 'all'], [])
    qc.setQueryData([...sharingKeys.evidence, ''], [])

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/settlement']}>
          <SettlementPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('월별 수입 차트')
    expect(html).toContain('발행 공급가액')
    expect(html).toContain('5,000,000원')
    expect(html).toContain('CSV 내려받기')
    expect(html).toContain('2026-12-12 입금액 3,000,000원'.replace('2026-12-12', '2026-12'))
  })

  it('ContractDetailPage renders Option 1: 1-line compact filters, severity-first sorting, 2-card pager, and collapsed passed clauses', () => {
    const qc = makeQc()
    const contractId = 'c-ai1'
    qc.setQueryData<ContractDetail>(contractKeys.detail(contractId), {
      id: contractId,
      title: '브라이트앱 용역 변경 계약서',
      job_type: 'design',
      status: 'analyzed',
      version_no: 2,
      version_id: 'v-2',
      project_id: null,
      project_version_no: null,
      client: { id: 'cl-1', name: '브라이트앱' },
      uploaded_at: '2026-12-06T09:00:00Z',
      page_count: 4,
      file: { size_bytes: 120000 },
      pages: [],
      versions: [{ id: 'v-2', version_no: 2 }],
      job: null,
      failure_reason: null,
      previous_values: null,
      fields: [
        { key: 'contract_amount', extracted_value: '4200000', confirmed_value: '4200000', evidence: null },
        { key: 'final_due_date', extracted_value: '2026-12-20', confirmed_value: '2026-12-20', evidence: null },
        { key: 'payment_terms', extracted_value: '선금 50% · 잔금 50%', confirmed_value: '선금 50% · 잔금 50%', evidence: null },
        { key: 'revision_count', extracted_value: '무제한', confirmed_value: '무제한', evidence: null },
      ],
    } as unknown as ContractDetail)

    qc.setQueryData<AnalysisView>(analysisKeys.view(contractId), {
      analysis: {
        job_id: 'j-ai1',
        analyzed_at: '2026-12-06T09:30:00Z',
        llm_mode: 'commercial',
        provider: 'openai',
        model_id: 'gpt-5',
        job_type: 'design',
        rules_version: '1',
        prompt_version: '1',
        counts: { total: 4, caution: 2, needs_check: 1, confirmed: 1 },
        results: [
          {
            id: 'res-ok',
            rule_id: 'COM-001',
            rule_title: '업무 범위',
            importance: 'high',
            status: 'found',
            review_level: 'confirmed',
            risk_level: 'low',
            title: '업무 범위 명확함',
            explanation: '산출물이 명확합니다.',
            user_action: null,
            suggestion: null,
            evidence: [{ page_no: 1, block_key: 'p1-b001', quote: '산출물 목록', valid: true }],
            validation_status: 'passed',
          },
          {
            id: 'res-check',
            rule_id: 'DES-004',
            rule_title: '포트폴리오 공개',
            importance: 'high',
            status: 'not_found',
            review_level: 'needs_check',
            risk_level: 'medium',
            title: '포트폴리오 공개 동의 조항 누락',
            explanation: '출시 후 포트폴리오 공개 가능 단서를 추가하는 것이 안전합니다.',
            user_action: null,
            suggestion: '서비스 정식 출시 후 공개 가능 단서를 추가하세요.',
            evidence: [],
            validation_status: 'passed',
          },
          {
            id: 'res-c1',
            rule_id: 'DES-001',
            rule_title: '수정 횟수',
            importance: 'high',
            status: 'found',
            review_level: 'caution',
            risk_level: 'high',
            title: '제4조 수정 횟수 무제한',
            explanation: '무제한 수정은 일정 지연과 추가 비용 누락으로 이어집니다.',
            user_action: null,
            suggestion: '시안 확정 후 3회로 조정을 요청하세요.',
            evidence: [{ page_no: 2, block_key: 'p2-b001', quote: '횟수 제한 없이 수정', valid: true }],
            validation_status: 'passed',
          },
          {
            id: 'res-c2',
            rule_id: 'COM-005',
            rule_title: '검수 기준',
            importance: 'medium',
            status: 'unclear',
            review_level: 'caution',
            risk_level: 'high',
            title: '검수 기준과 묵시적 승인 누락',
            explanation: '회신 지연 시 자동 승인 조항이 없습니다.',
            user_action: null,
            suggestion: '5영업일 내 회신 없을 시 승인으로 간주하도록 명시하세요.',
            evidence: [{ page_no: 3, block_key: 'p3-b002', quote: '검수 기간 5일', valid: true }],
            validation_status: 'passed',
          },
        ],
      },
      latest_job: null,
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/contracts/${contractId}`]}>
          <Routes>
            <Route path="/contracts/:contractId" element={<ContractDetailPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('프로젝트 생성')
    expect(html).toContain('계약서 더보기 메뉴')
    expect(html).not.toContain('새 프로젝트를 만들거나 기존 프로젝트에')
    expect(html).toContain('다시 분석')
    expect(html).toContain('전체 4')
    expect(html).toContain('주의 2')
    expect(html).toContain('확인 1')
    expect(html).toContain('통과 1')
    // 3개 검토 필요 항목(주의 2 + 확인 1)을 2장씩 페이징 -> 1 / 2 표시, 1페이지 카드에는 주의 2건만 노출되고 3번째 카드 본문은 2페이지에 숨겨짐
    expect(html).toContain('1 / 2')
    expect(html).toContain('제4조 수정 횟수 무제한')
    expect(html).toContain('검수 기준과 묵시적 승인 누락')
    expect(html).toContain('이렇게 요청해 보세요')
    expect(html).not.toContain('출시 후 포트폴리오 공개 가능 단서를 추가하는 것이 안전합니다.')
    expect(html).toContain('문제 없는 조항 1건')
    expect(html).toContain('원문 2쪽 보기')
    expect(html).toContain('계약 조건 확인 (4)')
    expect(html).toContain('보낼 수정 요청')
    expect(html).toContain('수정 요청 보기')
    expect(html).toContain('aria-label="선택한 조항 3개"')
    expect(html.match(/aria-label="[^"]+ 수정 요청에 포함"/g)).toHaveLength(2)
    expect(html).toContain('<li class="ai-ws-short-tag">포트폴리오 공개</li>')
  })
})
