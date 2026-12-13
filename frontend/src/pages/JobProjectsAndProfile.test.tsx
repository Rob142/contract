import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import type { User } from '../api/auth'
import { sharingKeys } from '../api/sharing'
import { NewProjectDialog } from '../components/ProjectForm'
import {
  deliverablesLabelForJob,
  dueLabelForJob,
  usageScopeLabelForJob,
} from '../lib/jobProjectMeta'
import { SettingsPage } from './SettingsPage'
import { SettlementPage } from './SettlementPage'

function makeQc() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
}

const SAMPLE_USER: User = {
  id: 'u-1',
  email: 'sample.user@example.invalid',
  name: '홍길동',
  job_type: 'video',
  preferred_mode: 'freelancer',
  default_llm_mode: 'ask',
  commercial_llm_model: null,
  commercial_llm_api_base: null,
  has_commercial_llm_api_key: false,
  local_llm_model: null,
  local_llm_api_base: null,
  has_local_llm_api_key: false,
  llm_models: [],
  issuer_name: '홍길동',
  issuer_display_name: '테스트 스튜디오',
  issuer_contact: '',
  issuer_email: 'billing@studio.example.invalid',
  issuer_phone: '',
  bank_name: '테스트은행',
  bank_account: '',
  bank_account_holder: '홍길동',
  profile_urls: ['https://example.invalid/@sample-user'],
  has_resident_number: true,
  resident_first_six: '000000',
  resident_seventh: '0',
  email_verified: true,
  email_verified_at: '2026-12-01T00:00:00Z',
}

describe('직군별 프로젝트 · 설정 · 통합 지급 예정일 UI', () => {
  it('직군별 납기·산출물·활용 범위 라벨을 정확히 분기한다', () => {
    expect(dueLabelForJob('video')).toBe('최종 업로드일')
    expect(dueLabelForJob('writing')).toBe('최종 원고 납품일')
    expect(dueLabelForJob('marketing')).toBe('업무 종료일')
    expect(dueLabelForJob('design')).toBe('최종 납기')
    expect(deliverablesLabelForJob('video')).toBe('영상 형식·개수 (선택)')
    expect(deliverablesLabelForJob('writing')).toBe('원고 분량·수량 (선택)')
    expect(deliverablesLabelForJob('marketing')).toBe('업무 범위 및 산출물 (선택)')
    expect(usageScopeLabelForJob('video')).toBe('영상 활용 범위 (선택)')
    expect(usageScopeLabelForJob('writing')).toBe('원고 활용 범위 (선택)')
  })

  it('ProjectForm은 영상·작가·마케터 직군별 접이식 세부 계약 조건과 초안 전달 옵션을 표시한다', () => {
    const qc = makeQc()
    const videoHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <NewProjectDialog defaultJobType="video" onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(videoHtml).toContain('최종 업로드일')
    expect(videoHtml).toContain('초안 전달 없음')
    expect(videoHtml).toMatch(/<details[^>]*><summary>계약 조건과 작업 세부 사항/)
    expect(videoHtml).toContain('협업 유형 (선택)')

    const marketingHtml = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <NewProjectDialog defaultJobType="marketing" onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(marketingHtml).toContain('업무 종료일')
    expect(marketingHtml).toContain('마케팅 유형 (선택)')
    expect(marketingHtml).toContain('광고 집행 업무 포함')
    expect(marketingHtml).toContain('성과 보장 조건')
  })

  it('SettingsPage는 프로필 URL, 예금주·분리 연락처, 마스킹된 주민등록번호와 전체 보기 버튼을 렌더링한다', () => {
    const qc = makeQc()
    const renderSettings = (hash: string) => renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter initialEntries={[`/settings${hash}`]}>
          <Routes>
            <Route element={<Outlet context={SAMPLE_USER} />}>
              <Route path="/settings" element={<SettingsPage />} />
            </Route>
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const profile = renderSettings('#profile')
    expect(profile).toContain('프로필 URL 1')
    expect(profile).toContain('https://example.invalid/@sample-user')
    expect(profile).toContain('이메일 인증')
    expect(profile).toContain('사진 선택')
    expect(profile).toContain('사진 삭제')
    expect(profile).toContain('/api/v1/users/me/avatar')
    expect(profile).toContain('Free 체험')
    expect(profile).toContain('href="/plans"')
    expect(profile).not.toContain('발행자 이메일')

    const issuer = renderSettings('#issuer')
    expect(issuer).toContain('발행자 이메일')
    expect(issuer).toContain('발행자 전화번호')
    expect(issuer).toContain('예금주')
    expect(issuer).toContain('주민등록번호 (암호화 보관 · 선택)')
    expect(issuer).toContain('000000 - 0******')
    expect(issuer).toContain('전체 보기')
    expect(issuer).not.toContain('이메일 인증')
    expect(renderSettings('#ai')).toContain('href="/plans?view=credits"')
    expect(renderSettings('#security')).not.toContain('이메일 인증')
  })

  it('SettlementPage는 전체 직군 통합 계약 대금 지급 예정일 카드를 표시한다', () => {
    const qc = makeQc()
    qc.setQueryData([...sharingKeys.paymentSchedule, 'all'], [
      {
        project_id: 'p-1',
        name: '유튜브 PPL 영상',
        job_type: 'video',
        payment_expected_date: '2026-12-25',
        contract_amount: '3000000',
        has_payment_terms: true,
      },
      {
        project_id: 'p-2',
        name: '브랜드 블로그 연재',
        job_type: 'writing',
        payment_expected_date: '2026-12-28',
        contract_amount: '1200000',
        has_payment_terms: false,
      },
    ])
    const html = renderToStaticMarkup(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <SettlementPage />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    expect(html).toContain('계약 대금 지급 예정일')
    expect(html).toContain('유튜브 PPL 영상')
    expect(html).toContain('브랜드 블로그 연재')
    expect(html).toContain('지급 단계 있음')
  })
})
