import { describe, expect, it } from 'vitest'

import { missingPortfolioPublishItems } from './portfolioReadiness'

describe('missingPortfolioPublishItems', () => {
  it('returns all missing items when title, description, consent, and ready check are missing', () => {
    expect(
      missingPortfolioPublishItems({
        title: '   ',
        description: '',
        status: 'draft',
        quotesCount: 2,
        hasFeedbackConsent: false,
        photoCount: 0,
      }),
    ).toEqual(['제목', '설명', '사진 5장 더 필요', '피드백 공개 동의', '공개 준비 체크'])
  })

  it('does not require feedback consent when there are no quotes', () => {
    expect(
      missingPortfolioPublishItems({
        title: '모바일 앱 리디자인',
        description: '사용자 흐름 개선 프로젝트',
        status: 'draft',
        quotesCount: 0,
        hasFeedbackConsent: false,
        photoCount: 5,
      }),
    ).toEqual(['공개 준비 체크'])
  })

  it('requires feedback consent when quotesCount > 0', () => {
    expect(
      missingPortfolioPublishItems({
        title: '모바일 앱 리디자인',
        description: '사용자 흐름 개선 프로젝트',
        status: 'ready',
        quotesCount: 1,
        hasFeedbackConsent: false,
        photoCount: 5,
      }),
    ).toEqual(['피드백 공개 동의'])
  })

  it('returns empty array when all required items are satisfied', () => {
    expect(
      missingPortfolioPublishItems({
        title: '모바일 앱 리디자인',
        description: '사용자 흐름 개선 프로젝트',
        status: 'ready',
        quotesCount: 1,
        hasFeedbackConsent: true,
        photoCount: 5,
      }),
    ).toEqual([])
  })
})
