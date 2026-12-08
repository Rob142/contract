import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router'
import { describe, expect, it } from 'vitest'

import { meKey, type User } from '../api/auth'
import type { Profile } from '../api/clientService'
import { keys as projectKeys, type ProjectList } from '../api/projects'
import { sharingKeys, type PhotoCatalog, type Portfolio, type SelectionState } from '../api/sharing'
import { ProfessionalWorkflows } from '../components/ProfessionalWorkflows'
import { SelectionCard } from '../components/ProjectSharePanels'
import { ExpertsView } from './ExpertsView'
import { PortfolioPage } from './PortfolioPage'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

describe('Stitch Stage 4 (Portfolio, 1:1 Experts, Photo Filename Chips, Workflows)', () => {
  it('PortfolioPage renders real summary stats, verified badges, and publish readiness without fake inquiry mashup', () => {
    const qc = makeQc()
    qc.setQueryData<{ items: Portfolio[] }>(sharingKeys.portfolio, {
      items: [
        {
          id: 'pf-1',
          project_id: 'proj-1',
          title: '모드 스튜디오 웹 리뉴얼',
          description: '메인 랜딩과 상세 UX를 개편했어요.',
          job_type: 'design',
          client_name: '모드 스튜디오',
          show_client_name: true,
          status: 'ready',
          visibility: 'public',
          share_slug: 'mode-web',
          feedback_consent_at: '2026-12-06T00:00:00Z',
          version: 1,
          period_start: '2026-11-01',
          period_end: '2026-12-01',
          assets: [{ attachment_id: 'att-1', title: '시안 A안' }],
          quotes: [{ feedback_id: 'fb-1', quote: '피드백 반영이 빠릅니다', anonymize: true }],
        } as unknown as Portfolio,
        {
          id: 'pf-2',
          project_id: 'proj-2',
          title: '온보딩 전환율 자문',
          description: null,
          job_type: 'consulting',
          client_name: '넥스트워크랩',
          show_client_name: false,
          status: 'draft',
          visibility: 'private',
          share_slug: null,
          feedback_consent_at: null,
          version: 1,
          period_start: '2026-11-10',
          period_end: '2026-12-05',
          assets: [],
          quotes: [],
        } as unknown as Portfolio,
      ],
    })
    qc.setQueryData<ProjectList>(projectKeys.projectList('all'), { items: [] } as unknown as ProjectList)

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/portfolio']}>
          <PortfolioPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('검증 포트폴리오')
    expect(html).toContain('공개 프로필')
    expect(html).toContain('고객 확인')
    expect(html).toContain('기록 연결')
    expect(html).toContain('공개 전 확인 필요')
    expect(html).toContain('모드 스튜디오 웹 리뉴얼')
  })

  it('ExpertsView renders real 4-filter search and 1:1 cards without fake public job-posting modal', () => {
    const qc = makeQc()
    qc.setQueryData<User>(meKey, { id: 'client-1', email: 'client@example.com', name: '클라이언트' } as unknown as User)
    qc.setQueryData<Profile[]>(['client-service', '/experts'], [
      {
        id: 'exp-1',
        name: '김서연',
        job_type: 'design',
        services: ['브랜드 웹', 'UI 시스템'],
        headline: '전환율 중심의 브랜드 웹 디자인',
        bio: '경력 7년 프로덕트 디자이너입니다.',
        price_type: 'from',
        price: '1800000',
        vat: 'excluded',
        revisions: 2,
        days: 14,
        scope: '메인 + 서브 4페이지 시안',
        exclusions: '퍼블리싱 제외',
        originals: 'Figma 원본 제공',
        rights: '상업적 사용 가능',
        available_from: '2026-12-15',
        portfolio: [
          {
            title: '이미지 없는 메뉴판 디자인',
            description: '',
            contribution: '메뉴판 수정',
            url: 'https://example.com/menu',
            client_name: '',
            feedback: '',
            assets_consent: true,
            client_name_consent: false,
            feedback_consent: false,
          },
          {
            title: '로스터리 브랜드 사이트',
            description: '',
            contribution: 'PC와 모바일 5페이지 디자인',
            url: 'https://example.com/roastery',
            image_url: 'https://example.com/roastery.jpg',
            client_name: '',
            feedback: '',
            assets_consent: true,
            client_name_consent: false,
            feedback_consent: false,
          },
        ],
      },
    ])

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <ExpertsView wid="ws-1" canInquire />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('업무·이름·작업 사례 검색')
    expect(html).toContain('업무 분야')
    expect(html).toContain('최대 예산 (원)')
    expect(html).toContain('희망 납품일')
    expect(html).toContain('김서연')
    expect(html).toContain('프로필·포트폴리오 보기')
    expect(html).toContain('조건 비교')
    expect(html).toContain('로스터리 브랜드 사이트')
    expect(html).toContain('PC와 모바일 5페이지 디자인')
    expect(html).toContain('alt="로스터리 브랜드 사이트"')
    expect(html).not.toContain('이미지 없는 메뉴판 디자인')
    expect(html).not.toContain('공개 모집 공고')
  })

  it('SelectionCard renders hybrid preview thumbnails, upload dropzone, and text-only filename chips accurately', () => {
    const qc = makeQc()
    const projectId = 'proj-photo-1'
    qc.setQueryData<SelectionState>(sharingKeys.selection(projectId), {
      included: 2,
      over: 1,
      current: {
        id: 'sel-1',
        requester_name: '루나 담당자',
        created_at: '2026-12-06T10:00:00Z',
        count: 3,
        numbers: [401, 402, 403],
        note: '401번 밝게 보정 부탁해요',
        files: [
          { id: 'f-1', source: 'CameraA', filename: 'IMG_0401.CR2', number: 401, has_preview: true, preview_size_bytes: 55296 },
          { id: 'f-2', source: 'CameraA', filename: 'IMG_0402.jpg', number: 402, has_preview: true, preview_size_bytes: 49152 },
          { id: 'f-3', source: 'CameraB', filename: 'IMG_0403.CR2', number: 403, has_preview: false, preview_size_bytes: null },
        ],
      },
      history: [],
    } as unknown as SelectionState)
    qc.setQueryData<PhotoCatalog>(sharingKeys.photoSources(projectId), {
      files: [
        { id: 'f-1', source: 'CameraA', filename: 'IMG_0401.CR2', number: 401, has_preview: true, preview_size_bytes: 55296 },
        { id: 'f-2', source: 'CameraA', filename: 'IMG_0402.jpg', number: 402, has_preview: true, preview_size_bytes: 49152 },
        { id: 'f-3', source: 'CameraB', filename: 'IMG_0403.CR2', number: 403, has_preview: false, preview_size_bytes: null },
      ],
    } as unknown as PhotoCatalog)
    qc.setQueryData(['deal-engine', projectId], {
      scope_versions: [{ rate_plan: { extra_shot_unit_price: 30000 } }],
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SelectionCard projectId={projectId} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('셀렉용 미리보기 사진 올리기')
    expect(html).toContain('photo-gallery-grid')
    expect(html).toContain('/api/v1/projects/proj-photo-1/photo-sources/f-1/preview')
    expect(html).toContain('54KB')
    expect(html).toContain('확대')
    expect(html).toContain('CameraB/IMG_0403.CR2')
    expect(html).toContain('photo-chip mono-num is-over')
    expect(html).toContain('30,000원 변경 합의안 제안')
  })

  it('ProfessionalWorkflows renders Stitch state badges and summary banner for advisory records', () => {
    const qc = makeQc()
    qc.setQueryData(['client-service', '/projects/p-adv'], { tasks: [], deliveries: [] })
    qc.setQueryData(['client-service', '/projects/p-adv/conversation'], { messages: [] })
    qc.setQueryData(['client-service', '/projects/p-adv/professional-records'], {
      enabled_features: ['advisory'],
      default_features: ['advisory'],
      can_configure: true,
      settings_revision: 1,
      can_write: true,
      can_finance: true,
      owner: true,
      can_approve: false,
      records: [
        {
          id: 'rec-adv-1',
          kind: 'advisory',
          title: '12월 온보딩 자문',
          payload: {
            entry_type: 'usage',
            sessions: '1',
            minutes: '60',
            amount: '0',
            vat: 'excluded',
            description: '가입 단계 축소 논의',
          },
          revision: 2,
          state: 'submitted',
          history: [],
        },
      ],
    })

    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/?workflow=advisory']}>
          <ProfessionalWorkflows id="p-adv" />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(html).toContain('pw-summary-banner')
    expect(html).toContain('pw-record-head')
    expect(html).toContain('badge badge-amber')
    expect(html).toContain('고객 확인 대기')
  })
})
