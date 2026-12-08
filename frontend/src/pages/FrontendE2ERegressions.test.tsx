import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { meKey } from '../api/auth'
import { ApiError } from '../api/client'
import { actionQueueKey, clientServiceKey, invalidateActionQueues, inquiryActionsKey } from '../api/clientService'
import { invoiceKeys, type BillingCandidates, type BillingEntitlement } from '../api/invoices'
import { keys } from '../api/projects'
import { DealEnginePanel } from '../components/DealEnginePanel'
import { ClientHome, ClientInvitePage, ClientServicePage } from './ClientServicePage'
import { InvoiceFormPage } from './InvoiceFormPage'

const projectId = 'project'
const inviteToken = 'valid-length-test-token'
const previewKey = ['invite-preview', inviteToken]
const inviteUrl = `/client/invite?token=${inviteToken}`

function queryClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

function renderPage(qc: QueryClient, path: string, page: ReactNode) {
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[path]}>{page}</MemoryRouter>
    </QueryClientProvider>,
  )
}

function entitlement(
  label: string,
  eligibility_status: BillingEntitlement['eligibility_status'],
  remaining_amount: string,
): BillingEntitlement {
  return {
    entitlement_id: label,
    seq: 1,
    kind: 'milestone_approval',
    label,
    amount: '40000',
    billed_amount: '0',
    drafted_amount: '0',
    remaining_amount,
    eligibility_status,
    block_reasons: eligibility_status === 'blocked'
      ? [{ code: 'approval_required', message: '납품 승인이 필요합니다.', actor_side: 'client', target_id: null }]
      : [],
  }
}

function invoicePage(entitlements?: BillingEntitlement[]) {
  const qc = queryClient()
  qc.setQueryData(keys.projectList('all'), { items: [] })
  qc.setQueryData(invoiceKeys.candidates(projectId), {
    project_id: projectId,
    contract_version_id: null,
    project_contract_amount: '500000',
    payment_terms: [],
    tasks: [],
    entitlements,
  } satisfies BillingCandidates)
  return renderPage(qc, '/invoices/new?project=project&prefill=balance&amount=500000', <InvoiceFormPage />)
}

describe('브라우저에서 발견한 인보이스 회귀', () => {
  it('F01 청구 가능·일부 청구 권리만 추가할 수 있고 차단 이유와 청구 완료를 표시한다', () => {
    const html = invoicePage([
      entitlement('착수금', 'eligible', '40000'),
      entitlement('중도금', 'partially_billed', '20000'),
      entitlement('잔금', 'blocked', '40000'),
      entitlement('기청구분', 'exhausted', '0'),
    ])
    expect(html).toContain('계약된 청구 항목')
    expect(html).toMatch(/aria-label="착수금 청구 항목에 추가">/)
    expect(html).toMatch(/aria-label="중도금 청구 항목에 추가">/)
    expect(html).toMatch(/aria-label="잔금 청구 항목에 추가" disabled=""/)
    expect(html).toMatch(/aria-label="기청구분 청구 항목에 추가" disabled=""/)
    expect(html).toContain('납품 승인이 필요합니다.')
    expect(html).toContain('청구 완료')
  })

  it('F01 모든 권리가 소진되면 계약 총액 빠른 추가와 잔금 자동 입력을 숨긴다', () => {
    const html = invoicePage([entitlement('완납', 'exhausted', '0')])
    expect(html).not.toContain('프로젝트 계약 금액')
    expect(html).not.toContain('aria-label="항목"')
    expect(invoicePage()).toContain('프로젝트 계약 금액')
  })

  it('F08 인보이스 작성 폼에는 지급 기한 입력이 하나만 있다', () => {
    const html = invoicePage()
    expect(html.match(/class="input dp-text"/g) ?? []).toHaveLength(1)
    expect(html.match(/>지급 기한<\/label>/g) ?? []).toHaveLength(1)
  })
})

describe('브라우저에서 발견한 초대 회귀', () => {
  function inviteClient() {
    const qc = queryClient()
    qc.setQueryData(meKey, { id: 'guest', email: 'guest@example.test' })
    qc.setQueryData(clientServiceKey('/workspaces'), [])
    return qc
  }

  it('F02 미리 보기 로딩 중에는 안내만 표시한다', () => {
    const html = renderPage(inviteClient(), inviteUrl, <ClientInvitePage />)
    expect(html).toContain('초대 정보를 확인하는 중')
    expect(html).not.toContain('초대 확인')
    expect(html).not.toContain('이 초대를 열 수 없습니다')
  })

  it('F02 미리 보기 404가 기존 미리 보기보다 우선하며 안전한 이동만 안내한다', async () => {
    const qc = inviteClient()
    qc.setQueryData(previewKey, { status: 'pending' })
    await expect(qc.fetchQuery({
      queryKey: previewKey,
      queryFn: async () => { throw new ApiError(404, 'not_found', 'invitation not found') },
      staleTime: 0,
    })).rejects.toMatchObject({ status: 404 })
    const html = renderPage(qc, inviteUrl, <ClientInvitePage />)
    expect(html).toContain('이 초대를 열 수 없습니다')
    expect(html).toContain('내 작업 공간 보기')
    expect(html).toContain('다른 계정으로 로그인')
    expect(html).not.toContain('직전에 수락한 초대가 있습니다')
    expect(html).not.toContain('<form')
  })

  it('F02 이미 수락한 초대는 서버가 확인한 참여 공간 링크만 표시한다', () => {
    const qc = inviteClient()
    qc.setQueryData(previewKey, { status: 'already_accepted', workspace_id: 'workspace', project_id: projectId })
    const html = renderPage(qc, inviteUrl, <ClientInvitePage />)
    expect(html).toContain('이미 수락한 초대입니다')
    expect(html).toContain('href="/client/projects/project?workspace=workspace"')
    expect(html).not.toContain('<form')
  })
})

function engineClient() {
  const qc = queryClient()
  qc.setQueryData(['deal-engine', projectId], {
    viewer_permissions: { is_owner: false, can_manage: true, can_terms: true, can_finance: true },
    scope_versions: [],
    obligations: [],
    change_proposals: [],
    entitlements: [],
    states: { lifecycle: 'active', derived_flags: {}, money_summary: null },
    members: [{
      user_id: 'approver',
      name: '최승인',
      email: 'approver@example.test',
      workspace_role: 'admin',
      approver: true,
      can_comment: true,
      can_review: true,
      can_terms: true,
      can_finance: true,
    }],
  })
  return qc
}

it('F03 의견 열을 표시하고 최종 승인자의 검수·조건 합의 체크를 잠근다', () => {
  const html = renderPage(engineClient(), '/client/projects/project?engine=governance', <DealEnginePanel projectId={projectId} />)
  expect(html).toContain('<th scope="col">의견</th>')
  expect(html).toContain('의견 가능')
  expect(html).toMatch(/aria-label="최승인 검수 권한" disabled="" checked=""/)
  expect(html).toMatch(/aria-label="최승인 조건 합의 권한" disabled="" checked=""/)
  expect(html.match(/최종 승인자 기본/g)).toHaveLength(2)
  expect(html).not.toMatch(/aria-label="최승인 재무 권한" disabled=""/)
})

it.each(['/projects/project', '/client/projects/project'])(
  'F09 %s에서 governance URL로 열면 종결·권한 탭이 선택된다',
  (path) => {
    const html = renderPage(engineClient(), `${path}?workspace=workspace&engine=governance`, <DealEnginePanel projectId={projectId} />)
    expect(html).toMatch(/aria-selected="true"[^>]*>종결·권한/)
    expect(html).toContain('참여자 4권한 매트릭스')
  },
)

it('F04 거래 변경 후 두 액션 큐의 실제 캐시 키를 무효화한다', async () => {
  const qc = queryClient()
  qc.setQueryData(actionQueueKey, [])
  qc.setQueryData(inquiryActionsKey, [])
  await invalidateActionQueues(qc)
  expect(qc.getQueryState(['action-queue'])?.isInvalidated).toBe(true)
  expect(qc.getQueryState(['client-service', '/inquiry-actions'])?.isInvalidated).toBe(true)
})

describe('의뢰 공간 경로', () => {
  function clientWithWorkspace() {
    const qc = queryClient()
    qc.setQueryData(meKey, { id: 'client' })
    qc.setQueryData(clientServiceKey('/workspaces'), [{ id: 'existing', name: '기존 공간', role: 'owner' }])
    qc.setQueryData(clientServiceKey('/workspaces/existing/projects'), [])
    return qc
  }

  it('모르는 의뢰 섹션은 시작 화면으로 연결되는 404를 표시한다', () => {
    const html = renderPage(clientWithWorkspace(), '/client/unknown', (
      <Routes><Route path="/client/:section" element={<ClientServicePage />} /></Routes>
    ))
    expect(html).toContain('페이지를 찾을 수 없어요')
    expect(html).toContain('href="/"')
  })

  it.each(['/client?new=1', '/client/team?new=1'])('%s 에서 기존 공간이 있어도 생성 폼을 연다', (path) => {
    const html = renderPage(clientWithWorkspace(), path, (
      <Routes>
        <Route path="/client" element={<ClientHome />} />
        <Route path="/client/:section" element={<ClientServicePage />} />
      </Routes>
    ))
    expect(html).toContain('새 의뢰 공간 만들기')
    expect(html).toContain('기업·팀 또는 개인 이름')
  })
})
