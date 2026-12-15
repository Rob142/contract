import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { sharingKeys, type PublicPortfolio, type PublicProject } from '../api/sharing'
import { AuthLayout } from '../components/AuthLayout'
import { ClientSharePage } from './ClientSharePage'
import { LoginPage } from './LoginPage'
import { PublicPortfolioPage } from './PublicPortfolioPage'
import { RegisterPage } from './RegisterPage'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

const SAMPLE_PORTFOLIO: PublicPortfolio = {
  freelancer_name: '김태희',
  job_type: 'design',
  title: '모노 스튜디오 브랜드 리뉴얼',
  description: '로고와 웹 가이드를 통합 구축했습니다.',
  period_start: '2026-09-10',
  period_end: '2026-10-28',
  client_name: '모노 스튜디오',
  cover_attachment_id: null,
  assets: [
    ...Array.from({ length: 5 }, (_, index) => ({
      attachment_id: `photo-${index + 1}`,
      title: `작업 사진 ${index + 1}`,
      url: null,
      has_file: true,
      is_photo: true,
    })),
    { attachment_id: 'a-1', title: '브랜드 가이드라인 PDF', url: null, has_file: true, is_photo: false },
    { attachment_id: 'a-2', title: 'Figma 시안 링크', url: 'https://figma.com/file/demo', has_file: false, is_photo: false },
  ],
  quotes: [{ quote: '일정과 수정 범위가 투명해 안심하고 진행했습니다.', author: '박지훈 대표' }],
}

const SAMPLE_SHARE: PublicProject = {
  name: '브랜드 웹사이트 리뉴얼',
  job_type: 'design',
  freelancer_name: '김태희',
  progress_pct: 72,
  allow_feedback: true,
  is_archived: false,
  contract: {
    contract_amount: '3500000',
    start_date: '2026-11-01',
    due_date: '2026-12-20',
    included_revisions: 2,
    shoot_date: null,
  },
  tasks: [],
  deliverables: [],
  drafts: [],
  draft_choice: null,
  selection: null,
  revision: { included: 2, used: 1, remaining: 1 },
  revision_requests: [],
  invoices: [
    { id: 'inv-1', invoice_no: 'INV-2026-0014', total: '1750000', due_date: '2026-12-15', status: 'issued' },
  ],
}

describe('4단계 공개 포트폴리오 · 클라이언트 공유 · 인증 화면 통일 UI', () => {
  it('PublicPortfolioPage는 상단 브랜드 바·검증 배지·메타 그리드·결과물 카드·후기를 렌더링한다', () => {
    const qc = makeQc()
    qc.setQueryData(['public-portfolio', 'mono-brand'], SAMPLE_PORTFOLIO)
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/p/mono-brand']}>
          <Routes>
            <Route path="/p/:slug" element={<PublicPortfolioPage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('Freelance Hub')
    expect(html).toContain('고객 확인 이력')
    expect(html).toContain('모노 스튜디오 브랜드 리뉴얼')
    expect(html).toContain('결과물 (7)')
    expect(html).toContain('class="pub-asset-photo"')
    expect(html).toContain('브랜드 가이드라인 PDF')
    expect(html).toContain('일정과 수정 범위가 투명해 안심하고 진행했습니다.')
  })

  it('ClientSharePage는 상단 진행도 바·메타 카드·1줄 이름 바·인보이스 PDF 다운로드를 렌더링한다', () => {
    const qc = makeQc()
    qc.setQueryData(sharingKeys.public('tok-1'), SAMPLE_SHARE)
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/share/tok-1']}>
          <Routes>
            <Route path="/share/:token" element={<ClientSharePage />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('전체 진행도')
    expect(html).toContain('72%')
    expect(html).toContain('브랜드 웹사이트 리뉴얼')
    expect(html).toContain('남기는 분 이름 (선택)')
    expect(html).toContain('INV-2026-0014')
    expect(html).toContain('PDF 내려받기')
  })

  it('AuthLayout + LoginPage + RegisterPage는 불필요한 아이브로우 없이 정돈된 폼과 필수 전체 동의를 제공한다', () => {
    const qc = makeQc()
    const loginHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/login']}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/login" element={<LoginPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(loginHtml).toContain('가입 즉시 기본 AI 크레딧 30이 제공돼요')
    expect(loginHtml).toContain('관계자 외 이용 제한 안내 (한양대학교 과제 평가용)')
    expect(loginHtml).not.toContain('다시 만나 반가워요')
    expect(loginHtml).toContain('로그인')

    const registerHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={['/signup']}>
          <Routes>
            <Route element={<AuthLayout />}>
              <Route path="/signup" element={<RegisterPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(registerHtml).toContain('필수 항목 모두 동의')
    expect(registerHtml).toContain('일을 받기 · 내 프리랜서 업무 시작')
    expect(registerHtml).toContain('나중에 선택')
  })
})
