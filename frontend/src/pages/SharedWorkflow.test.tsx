import { CollaborationInbox } from '../components/CollaborationInbox'
import { DealEnginePanel } from '../components/DealEnginePanel'
import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '../api/auth'
import type { ProjectDetail } from '../api/projects'
import type { ClientProject } from '../api/clientService'
import { ProjectDetailPage } from './ProjectDetailPage'
import { ClientProjectView } from './ClientProjectView'

const user = {
  id: 'freelancer',
  name: '담당 프리랜서',
  email: 'f@example.test',
  job_type: 'design',
  preferred_mode: 'freelancer',
} as User
const owned: ProjectDetail = {
  id: 'project',
  name: '공동 프로젝트',
  status: 'active',
  job_type: 'design',
  client: { id: 'client', name: '고객' },
  start_date: null,
  due_date: null,
  contract_amount: '100000',
  total_tasks: 0,
  done_tasks: 0,
  progress_pct: null,
  billed_amount: '0',
  paid_amount: '0',
  outstanding_amount: '0',
  has_contract: false,
  version: '2026-11-18T00:00:00Z',
  payment_terms: [],
  included_revisions: 2,
  revision_policy: 'rounds',
  contract_id: null,
}
const shared: ClientProject = {
  id: 'project',
  name: '공동 프로젝트',
  status: 'active',
  due_date: null,
  owner: true,
  workspace_id: 'workspace',
  workspace_name: '고객 회사',
  open_requests: 0,
  pending_chat: { topic: '수정 방향 상담', requested_by_me: false, can_respond: true },
  approver_id: 'client',
  can_manage: false,
  can_write: true,
  can_approve: false,
  can_finance: true,
  contract_amount: '100000',
  freelancer_name: '담당 프리랜서',
  tasks: [],
  deliveries: [],
  revisions: { included: 2, used: 0, remaining: 2 },
  invoices: [],
  extra_quotes: [],
}
function setup(owner = true) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['projects', 'detail', 'project'], owned)
  qc.setQueryData(['projects', 'tasks', 'project'], [])
  qc.setQueryData(['client-service', '/projects/project'], { ...shared, owner })
  qc.setQueryData(['sharing', 'attachments', 'project', 'all'], [])
  qc.setQueryData(['sharing', 'attachments', 'project', 'deliverable'], [
    { id: 'mock-screen', title: '기존 시안 파일' },
  ])
  qc.setQueryData(['client-service', '/projects/project/conversation'], {
    current: {
      id: 'chat',
      topic: '수정 방향 상담',
      state: 'pending',
      requester_name: '고객 담당자',
      requested_by: 'client',
      expires_at: '2026-12-31T00:00:00Z',
      can_respond: owner,
      created_at: '2026-11-18T00:00:00Z',
    },
    sessions: [],
    messages: [],
    can_write: true,
  })
  return qc
}
function ownerPage(tab: string, project = owned) {
  const queryClient = setup()
  queryClient.setQueryData(['projects', 'detail', 'project'], project)
  return renderToStaticMarkup(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/projects/project?tab=${tab}`]}>
        <Routes>
          <Route element={<Outlet context={user} />}>
            <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
describe('paired project actions', () => {
  it('shows the unpaid balance separately from the contract amount still to issue', () => {
    const term = { due_date: null, requirement: null, carried_amount: '0' }
    const html = ownerPage('kanban', {
      ...owned,
      has_contract: true,
      contract_amount: '3000000',
      billed_amount: '1200000',
      paid_amount: '1200000',
      payment_terms: [
        { ...term, id: 'deposit', seq: 1, stage: 'deposit', label: '선금 40%', amount: '1200000', billing_status: 'paid', billed_amount: '1200000', invoice_id: 'issued-invoice' },
        { ...term, id: 'balance', seq: 2, stage: 'balance', label: '잔금 60%', amount: '1800000', billing_status: 'draft', billed_amount: '0', invoice_id: 'draft-invoice' },
      ],
    })

    expect(html).toMatch(/청구 후 미수금<\/span><strong[^>]*>0원/)
    expect(html).toMatch(/아직 청구할 금액<\/span><strong[^>]*>1,800,000원/)
  })

  it('exposes the client chat request and accept/decline actions in the freelancer page', () => {
    const html = ownerPage('conversation')
    expect(html).toContain('수락하고 채팅 시작')
    expect(html).toContain('이번 요청 거절')
    expect(html).toContain('상대방이 실시간 대화를 요청했습니다')
    expect(html).toContain('요청사항')
    expect(html).not.toContain('클라이언트 협업 · MVP')
  })
  it('shows the requester waiting/cancel action, not self acceptance, on the client side', () => {
    const html = renderToStaticMarkup(
      <QueryClientProvider client={setup(false)}>
        <MemoryRouter initialEntries={['/client/projects/project?tab=conversation']}>
          <ClientProjectView id="project" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('요청 취소')
    expect(html).not.toContain('수락하고 채팅 시작')
  })
  it('lets a freelancer add files, add links or choose existing files in the review request form', () => {
    const html = ownerPage('deliveries')
    expect(html).toContain('결과물·증빙')
    const request = html.split('aria-label="검수 요청"')[1]?.split('</form>')[0]
    expect(request).toContain('검수에 추가할 파일')
    expect(request).toContain('링크 추가')
    expect(request).toContain('기존 시안 파일')
    expect(request).toContain('검수 요청 보내기')
    expect(html).not.toContain('첨부 목록 새로고침')
  })
  it('links delivery submission to obligations and exposes review classify controls', () => {
    const qc = setup(true)
    qc.setQueryData(['deal-engine', 'project'], {
      project_id: 'project',
      project_name: '공동 프로젝트',
      job_type: 'dev',
      specialty: null,
      viewer_permissions: { is_owner: true, can_review: false, can_terms: false, can_finance: true },
      active_scope_version_id: null,
      scope_versions: [],
      obligations: [
        {
          id: 'ob-1',
          seq: 1,
          kind: 'deliverable',
          title: '결제 모듈 개발',
          acceptance_criteria: '',
          due_date: null,
          status: 'pending',
          material_note: '',
          submitted_at: null,
          decided_at: null,
          approved_delivery_version_id: null,
        },
      ],
      change_proposals: [],
      entitlements: [],
      states: {
        lifecycle: 'active',
        work_closed_at: null,
        settlement_closed_at: null,
        closure_reason: null,
        closure_note: '',
        derived_flags: {
          materials_missing: false,
          awaiting_review: false,
          pending_changes: false,
          external_conflict: false,
          unbilled: false,
          receivable_outstanding: false,
          overdue_review: false,
        },
        money_summary: null,
      },
      members: [],
    })
    qc.setQueryData(['client-service', '/projects/project'], {
      ...shared,
      owner: true,
      deliveries: [
        {
          id: 'ver-1',
          delivery_id: 'del-1',
          title: '결제 모듈 납품',
          seq: 1,
          state: 'changes',
          current: true,
          due_date: null,
          created_at: '2026-12-06T00:00:00Z',
          payload: { note: 'v1', attachments: [], tasks: [], professional_records: [] },
          events: [
            {
              id: 'ev-1',
              kind: 'changes',
              body: '결제 버튼 오류 수정 및 카카오페이 추가',
              actor_name: '고객 담당자',
              workspace_name: '고객 회사',
              created_at: '2026-12-06T01:00:00Z',
            },
          ],
        },
      ],
    })
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/projects/project?tab=deliveries']}>
          <Routes>
            <Route element={<Outlet context={user} />}>
              <Route path="projects/:projectId" element={<ProjectDetailPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('name="obligation_id"')
    expect(html).toContain('#1 결제 모듈 개발')
    expect(html).toContain('범위 내 버그 작업 등록')
    expect(html).toContain('추가 변경 합의 제안')
  })

  it('allows non-approver with can_review to see delivery approval controls and can_terms to accept extra quotes', () => {
    const qc = setup(false)
    qc.setQueryData(['client-service', '/projects/project'], {
      ...shared,
      owner: false,
      can_approve: false,
      can_review: true,
      can_terms: true,
      can_finance: true,
      deliveries: [
        {
          id: 'ver-1',
          delivery_id: 'del-1',
          title: '결제 모듈 납품',
          seq: 1,
          state: 'pending',
          current: true,
          due_date: null,
          created_at: '2026-12-06T00:00:00Z',
          payload: { note: 'v1', attachments: [], tasks: [], professional_records: [] },
          events: [],
        },
      ],
      extra_quotes: [
        {
          id: 'eq-1',
          title: '긴급 추가 기능',
          description: '결제 옵션 추가',
          amount: '200000',
          accepted: false,
        },
      ],
    })
    const delivHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/client/projects/project?tab=deliveries']}>
          <ClientProjectView id="project" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(delivHtml).toContain('v1 승인')
    expect(delivHtml).toContain('수정 요청 보내기')

    const finHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/client/projects/project?tab=finance']}>
          <ClientProjectView id="project" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(finHtml).toContain('추가 견적 수락')
  })

  it('renders external PO conflict controls, freelancer recovery approval, manager-only matrix, and AI item selection', () => {
    const baseEngine = {
      project_id: 'project',
      project_name: '공동 프로젝트',
      job_type: 'dev',
      specialty: null,
      viewer_permissions: {
        is_owner: true,
        can_manage: false,
        can_review: false,
        can_terms: false,
        can_finance: true,
      },
      active_scope_version_id: 'sv-1',
      scope_versions: [
        {
          id: 'sv-1',
          seq: 1,
          source_kind: 'quote_acceptance',
          source_id: null,
          status: 'active',
          total_amount: '1000000',
          included_revisions: 2,
          due_date: null,
          client_due_date: null,
          scope_summary: '기본 개발',
          exclusions: '',
          payment_summary: '50/50',
          rate_plan: {},
          external_source_ref: 'PO-2026-01',
          accepted_by: null,
          accepted_at: null,
          created_at: '2026-12-06T00:00:00Z',
        },
      ],
      obligations: [],
      change_proposals: [],
      entitlements: [
        {
          id: 'ent-1',
          seq: 1,
          kind: 'deposit',
          label: '선금 (50%)',
          amount: '500000',
          due_date: null,
          obligation_id: null,
          payment_term_id: null,
          extra_quote_id: null,
          change_proposal_id: null,
          professional_record_id: null,
          conflict_status: 'blocked_external_conflict',
          conflict_note: 'PO 금액 불일치',
          external_conflict_amount: '450000',
          billed_amount: '0',
          drafted_amount: '0',
          remaining_amount: '500000',
          eligibility_status: 'blocked',
          block_reasons: [
            {
              code: 'external_conflict',
              message: '외부 발주서와 금액이 충돌합니다',
              actor_side: 'both',
              target_id: 'ent-1',
            },
          ],
          created_at: '2026-12-06T00:00:00Z',
        },
      ],
      states: {
        lifecycle: 'active',
        work_closed_at: null,
        settlement_closed_at: null,
        closure_reason: null,
        closure_note: '',
        derived_flags: {
          materials_missing: false,
          awaiting_review: false,
          pending_changes: false,
          external_conflict: true,
          unbilled: true,
          receivable_outstanding: false,
          overdue_review: false,
        },
        money_summary: {
          contract_total: '1000000',
          eligible_to_bill_total: '0',
          blocked_total: '500000',
          paid_total: '0',
          receivable_total: '0',
        },
      },
      members: [
        {
          user_id: 'u-client',
          name: '김검수',
          email: 'rev@example.test',
          workspace_role: 'member',
          approver: false,
          can_comment: true,
          can_review: true,
          can_terms: false,
          can_finance: false,
        },
      ],
    }

    const qc = setup(true)
    qc.setQueryData(['deal-engine', 'project'], baseEngine)
    qc.setQueryData(['project-recovery', 'project'], [
      {
        id: 'rec-1',
        project_id: 'project',
        workspace_id: 'workspace',
        requested_by_name: '대표님',
        proposed_manager_id: 'u-rep',
        proposed_manager_name: '이후임',
        reason: '기존 담당자 퇴사',
        status: 'pending',
        decided_at: null,
        created_at: '2026-12-06T00:00:00Z',
      },
    ])
    qc.setQueryData(['ai-drafts', 'project'], {
      ai_external_enabled: false,
      ai_call_budget: 20,
      ai_calls_used: 0,
      drafts: [
        {
          id: 'dr-1',
          project_id: 'project',
          event_kind: 'feedback_scope_triage',
          source_scope_version_id: 'sv-1',
          source_delivery_version_id: null,
          status: 'suggested',
          mode: 'rule_fallback',
          summary: '피드백 2건 분류',
          items: [
            {
              id: 'it-1',
              title: '버튼 정렬 수정',
              classification: 'in_scope_task',
              rationale: '범위 내 수정',
              source_ref: 'v1',
              selected: true,
            },
            {
              id: 'it-2',
              title: '간편결제 추가',
              classification: 'out_of_scope_change',
              rationale: '추가 협의 후보',
              source_ref: 'v1',
              selected: true,
            },
          ],
          citations: [],
          created_at: '2026-12-06T00:00:00Z',
        },
      ],
    })

    // 1) Billing tab shows external conflict record + resolve actions
    const billingHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DealEnginePanel projectId="project" initialSubTab="billing" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(billingHtml).toContain('+ 외부 금액 충돌 기록')
    expect(billingHtml).toContain('합의 금액 유지')
    expect(billingHtml).toContain('외부 금액 채택')

    // 2) Closure tab shows freelancer manager recovery approval controls
    const closureHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DealEnginePanel projectId="project" initialSubTab="closure" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(closureHtml).toContain('담당자 복구 요청 1건')
    expect(closureHtml).toContain('후임 담당자: 이후임')
    expect(closureHtml).toContain('복구 승인')

    // 3) AI tab shows per-item selection checkboxes and inline edit button
    const aiHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <DealEnginePanel projectId="project" initialSubTab="ai" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(aiHtml).toContain('버튼 정렬 수정 반영 선택')
    expect(aiHtml).toContain('선택한 2건 반영')
    expect(aiHtml).toContain('문구 편집')

    // 4) Non-manager client with can_terms=true has disabled permission matrix checkboxes; manager has enabled checkboxes
    const qcNonMgr = setup(false)
    qcNonMgr.setQueryData(['deal-engine', 'project'], {
      ...baseEngine,
      viewer_permissions: {
        is_owner: false,
        can_manage: false,
        can_review: false,
        can_terms: true,
        can_finance: true,
      },
    })
    const nonMgrHtml = renderToStaticMarkup(
      <QueryClientProvider client={qcNonMgr}>
        <MemoryRouter>
          <DealEnginePanel projectId="project" initialSubTab="closure" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(nonMgrHtml).toMatch(/aria-label="김검수 검수 권한"[^>]*disabled=""/)

    const qcMgr = setup(false)
    qcMgr.setQueryData(['deal-engine', 'project'], {
      ...baseEngine,
      viewer_permissions: {
        is_owner: false,
        can_manage: true,
        can_review: false,
        can_terms: false,
        can_finance: true,
      },
    })
    const mgrHtml = renderToStaticMarkup(
      <QueryClientProvider client={qcMgr}>
        <MemoryRouter>
          <DealEnginePanel projectId="project" initialSubTab="closure" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(mgrHtml).toMatch(/aria-label="김검수 검수 권한"/)
    expect(mgrHtml).not.toMatch(/aria-label="김검수 검수 권한"[^>]*disabled=""/)
  })
})

it('routes a dashboard chat request directly to the freelancer response section', () => {
  const qc = setup()
  qc.setQueryData(
    ['client-service', '/inbox'],
    [
      {
        project_id: 'project',
        project_name: '공동 프로젝트',
        event_id: 'request',
        kind: 'conversation',
        bucket: 'mine',
        side: 'freelancer',
        title: '고객의 실시간 대화 요청',
        detail: '수정 방향 상담',
      },
    ],
  )
  const html = renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <CollaborationInbox />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  expect(html).toContain('/projects/project?tab=conversation')
  expect(html).toContain('고객의 실시간 대화 요청')
})
