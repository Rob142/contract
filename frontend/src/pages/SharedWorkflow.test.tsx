import { CollaborationInbox } from '../components/CollaborationInbox'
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
  qc.setQueryData(['client-service', '/projects/project/owner-attachments'], [])
  qc.setQueryData(['sharing', 'attachments', 'project', 'all'], [])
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
function ownerPage(tab: string) {
  return renderToStaticMarkup(
    <QueryClientProvider client={setup()}>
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
  it('puts upload, submission and review history in the freelancer delivery section', () => {
    const html = ownerPage('deliveries')
    expect(html).toContain('결과물·증빙')
    expect(html).toContain('고객에게 결과물 제출')
    expect(html).toContain('결과물 제출·새 버전 전달')
    expect(html).not.toContain('클라이언트 협업 · MVP')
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
