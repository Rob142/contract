import { describe, expect, it } from 'vitest'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { ProfessionalWorkflows } from '../components/ProfessionalWorkflows'
import { definitions } from '../components/professional/definitions'

function render(finance: boolean, writable: boolean, enabled = definitions.map((d) => d.kind)) {
  const query = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  query.setQueryData(['client-service', '/projects/project'], { tasks: [], deliveries: [] })
  query.setQueryData(['client-service', '/projects/project/conversation'], { messages: [] })
  query.setQueryData(['client-service', '/projects/project/professional-records'], {
    enabled_features: enabled,
    default_features: ['data_request', 'requirement', 'change'],
    can_configure: writable,
    settings_revision: 0,
    can_write: writable,
    can_finance: finance,
    owner: writable,
    can_approve: false,
    records: [],
  })
  return renderToStaticMarkup(
    <QueryClientProvider client={query}>
      <MemoryRouter>
        <ProfessionalWorkflows id="project" />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}
describe('professional project workflow entry', () => {
  it('registers thirteen unique workflow forms including handover and renders the education brief', () => {
    expect(new Set(definitions.map((d) => d.kind)).size).toBe(13)
    const html = render(true, true)
    for (const definition of definitions) expect(html).toContain(definition.title)
    expect(html).toContain('운영·배포 인수인계')
    expect(html).toContain('교육 의뢰서 추가')
    expect(html).toContain('name="objectives"')
    expect(html).toContain('required=""')
  })
  it('omits finance workflows and editing for read-only members', () => {
    const html = render(false, false)
    expect(html).not.toContain('강의 실시 확인·추가 비용')
    expect(html).not.toContain('과업 범위 합의서')
    expect(html).not.toContain('초안 저장')
    expect(html).toContain('교육 의뢰서')
  })
})

describe('project feature selection', () => {
  it('shows only enabled tools to the client', () => {
    const html = render(true, false, ['data_request'])
    expect(html).toContain('고객 자료 요청')
    expect(html).not.toContain('교안 검수·이용 조건')
    expect(html).not.toContain('자문 회차·시간 관리')
  })
  it('keeps settings available when every tool is switched off', () => {
    const html = render(true, true, [])
    expect(html).toContain('사용할 기능 설정')
    expect(html).toContain('type="checkbox"')
    expect(html).toContain('기능 설정 저장')
    expect(html).toContain('현재 사용할 수 있는 업무 도구가 없습니다')
    expect(html).not.toContain('교육 의뢰서 추가')
  })
  it('renders verify_fact action for a reviewer on submitted handover records', () => {
    const query = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
    query.setQueryData(['client-service', '/projects/project'], { tasks: [], deliveries: [] })
    query.setQueryData(['client-service', '/projects/project/conversation'], { messages: [] })
    query.setQueryData(['client-service', '/projects/project/professional-records'], {
      enabled_features: ['handover'],
      default_features: ['handover'],
      can_configure: false,
      settings_revision: 0,
      can_write: true,
      can_finance: false,
      owner: false,
      can_approve: false,
      can_review: true,
      records: [
        {
          id: 'rec-1',
          kind: 'handover',
          title: '운영 인수인계 v1',
          payload: {
            repo_access: 'GitHub org 이전',
            hosting_owner: '고객사 AWS',
            ops_docs: '매뉴얼 첨부',
            maintenance_start: '2026-12-10',
          },
          revision: 1,
          state: 'submitted',
          history: [],
        },
      ],
    })
    const html = renderToStaticMarkup(
      <QueryClientProvider client={query}>
        <MemoryRouter>
          <ProfessionalWorkflows id="project" />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('운영 인수인계 v1')
    expect(html).toContain('현장·사실 확인 완료')
  })
})
