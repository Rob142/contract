import { describe, expect, it } from 'vitest'

import {
  collectProjectDraftProblems,
  contractReviewKey,
  contractReviewPhase,
  getContractReviewBlockers,
  paymentRatioError,
  STAGE_OPTIONS,
  splitContractTerms,
} from './contractReview'

describe('splitContractTerms', () => {
  const allowedStages = new Set(STAGE_OPTIONS.map((o) => o.value))

  it('splits 50/50 using deposit and balance with odd remainder going to balance', () => {
    const terms = splitContractTerms('100001', '50_50')
    expect(terms).toEqual([
      { stage: 'deposit', label: '선금', amount: '50000', requirement: '계약 체결 후' },
      { stage: 'balance', label: '잔금', amount: '50001', requirement: '최종 검수 완료 후' },
    ])
    for (const t of terms) expect(allowedStages.has(t.stage)).toBe(true)
  })

  it('splits 30/30/40 using deposit, interim, and balance only', () => {
    const terms = splitContractTerms('1000000', '30_30_40')
    expect(terms).toEqual([
      { stage: 'deposit', label: '선금', amount: '300000', requirement: '계약 체결 후' },
      { stage: 'interim', label: '중도금', amount: '300000', requirement: '중간 결과물 승인 후' },
      { stage: 'balance', label: '잔금', amount: '400000', requirement: '최종 검수 완료 후' },
    ])
    for (const t of terms) expect(allowedStages.has(t.stage)).toBe(true)
  })

  it('splits 100% into a single balance stage', () => {
    const terms = splitContractTerms('2500000', '100')
    expect(terms).toEqual([{ stage: 'balance', label: '잔금', amount: '2500000', requirement: '최종 검수 완료 후' }])
    for (const t of terms) expect(allowedStages.has(t.stage)).toBe(true)
  })
})

describe('collectProjectDraftProblems', () => {
  const baseInput = {
    name: '브랜드 리뉴얼',
    clientOk: true,
    startDate: '2026-11-01',
    dueDate: '2026-12-01',
    amount: '1000000',
    terms: [
      { label: '선금', amount: '500000' },
      { label: '잔금', amount: '500000' },
    ],
    termsChecked: true,
  }

  it('returns empty array when every item is valid', () => {
    expect(collectProjectDraftProblems(baseInput)).toEqual([])
  })

  it('points to project-name, project-client, project-due-date, and terms-confirm in order', () => {
    const problems = collectProjectDraftProblems({
      ...baseInput,
      name: '  ',
      clientOk: false,
      startDate: '2026-12-10',
      dueDate: '2026-12-01',
      termsChecked: false,
    })
    expect(problems.map((p) => p.targetId)).toEqual([
      'project-name',
      'project-client',
      'project-due-date',
      'terms-confirm',
    ])
  })

  it('points to the first term with missing label or amount, or terms-title when empty', () => {
    expect(
      collectProjectDraftProblems({
        ...baseInput,
        terms: [
          { label: '선금', amount: '500000' },
          { label: ' ', amount: '500000' },
        ],
      }).map((p) => p.targetId),
    ).toEqual(['term-label-1'])

    expect(
      collectProjectDraftProblems({
        ...baseInput,
        terms: [
          { label: '선금', amount: '' },
          { label: '잔금', amount: '500000' },
        ],
      }).map((p) => p.targetId),
    ).toEqual(['term-amount-0'])

    expect(
      collectProjectDraftProblems({
        ...baseInput,
        terms: [],
      }).map((p) => p.targetId),
    ).toEqual(['terms-title'])
  })

  it('detects BigInt sum mismatch and targets term-amount-0', () => {
    const problems = collectProjectDraftProblems({
      ...baseInput,
      amount: '90000000000000',
      terms: [
        { label: '선금', amount: '40000000000000' },
        { label: '잔금', amount: '40000000000000' },
      ],
    })
    expect(problems.map((p) => p.targetId)).toEqual(['term-amount-0'])
  })
})

describe('getContractReviewBlockers', () => {
  const fullValues = {
    contract_amount: '1000000',
    final_due_date: '2026-12-31',
    payment_terms: '선금 50% / 잔금 50%',
  }

  it('returns empty array when contract status is not needs_review', () => {
    expect(
      getContractReviewBlockers('ready', { contract_amount: '', final_due_date: '', payment_terms: '' }, false),
    ).toEqual([])
    expect(getContractReviewBlockers('analyzed', fullValues, false)).toEqual([])
  })

  it('lists missing required fields followed by confirm checkbox when needs_review', () => {
    const blockers = getContractReviewBlockers(
      'needs_review',
      { contract_amount: '', final_due_date: '  ', payment_terms: '' },
      false,
    )
    expect(blockers.map((b) => b.targetId)).toEqual([
      'review-contract-amount',
      'review-final-due-date',
      'review-payment-terms',
      'review-confirm',
    ])
  })

  it('reports 1 remaining blocker for confirmation when all 3 fields are filled but unchecked', () => {
    const blockers = getContractReviewBlockers('needs_review', fullValues, false)
    expect(blockers).toEqual([{ key: 'confirm', targetId: 'review-confirm', label: '원문 확인 체크' }])
  })

  it('returns empty array when all required fields are filled and checked', () => {
    expect(getContractReviewBlockers('needs_review', fullValues, true)).toEqual([])
  })
})

describe('contractReviewPhase and contractReviewKey', () => {
  it('classifies idle, review, and confirmed statuses accurately', () => {
    expect(contractReviewPhase('uploaded')).toBe('idle')
    expect(contractReviewPhase('extracting')).toBe('idle')
    expect(contractReviewPhase('failed')).toBe('idle')
    expect(contractReviewPhase('needs_review')).toBe('review')
    expect(contractReviewPhase('ready')).toBe('confirmed')
    expect(contractReviewPhase('analyzing')).toBe('confirmed')
    expect(contractReviewPhase('analyzed')).toBe('confirmed')
  })

  it('changes key when transitioning from idle statuses into needs_review on the same version', () => {
    const uploadedKey = contractReviewKey('v-1', 'uploaded')
    const extractingKey = contractReviewKey('v-1', 'extracting')
    const failedKey = contractReviewKey('v-1', 'failed')
    const reviewKey = contractReviewKey('v-1', 'needs_review')

    expect(uploadedKey).toBe('v-1:idle')
    expect(extractingKey).toBe('v-1:idle')
    expect(failedKey).toBe('v-1:idle')
    expect(reviewKey).toBe('v-1:review')
    expect(reviewKey).not.toBe(uploadedKey)
    expect(reviewKey).not.toBe(extractingKey)
    expect(reviewKey).not.toBe(failedKey)
  })

  it('keeps key stable on needs_review refetches and across ready -> analyzing -> analyzed', () => {
    expect(contractReviewKey('v-1', 'needs_review')).toBe(contractReviewKey('v-1', 'needs_review'))

    const readyKey = contractReviewKey('v-1', 'ready')
    const analyzingKey = contractReviewKey('v-1', 'analyzing')
    const analyzedKey = contractReviewKey('v-1', 'analyzed')

    expect(readyKey).toBe('v-1:confirmed')
    expect(analyzingKey).toBe(readyKey)
    expect(analyzedKey).toBe(readyKey)
    expect(readyKey).not.toBe(contractReviewKey('v-1', 'needs_review'))
  })

  it('distinguishes different contract versions even when phase matches', () => {
    expect(contractReviewKey('v-2', 'needs_review')).not.toBe(contractReviewKey('v-1', 'needs_review'))
    expect(contractReviewKey('v-2', 'ready')).not.toBe(contractReviewKey('v-1', 'ready'))
  })
})

describe('decimal won normalization compatibility', () => {
  it('handles decimal won strings in splitContractTerms and collectProjectDraftProblems', () => {
    expect(splitContractTerms('1000000.00', '50_50')).toEqual([
      { stage: 'deposit', label: '선금', amount: '500000', requirement: '계약 체결 후' },
      { stage: 'balance', label: '잔금', amount: '500000', requirement: '최종 검수 완료 후' },
    ])

    expect(
      collectProjectDraftProblems({
        name: '브랜드 리뉴얼',
        clientOk: true,
        startDate: '2026-11-01',
        dueDate: '2026-12-01',
        amount: '1000000.00',
        terms: [
          { label: '선금', amount: '500000.00' },
          { label: '잔금', amount: '500000.00' },
        ],
        termsChecked: true,
      }),
    ).toEqual([])
  })
})

describe('지급 비율의 하이픈', () => {
  it.each(['선금 - 계약 체결 후 50%', '선금 - 50%'])('%s의 구분 하이픈을 허용한다', (deposit) => {
    expect(paymentRatioError(`${deposit}, 잔금 50%`)).toBeUndefined()
  })

  it('숫자에 붙은 마이너스 기호를 음수로 처리한다', () => {
    expect(paymentRatioError('선금 -20%, 잔금 120%')).toContain('0%보다 커야')
  })

  it.each([
    '선급금 30%,중도금40%마지막 착수급 30%',
    '선급금 30%, 중도금 40%, 나머지 30%',
    '1차 30% / 2차 40% / 3차 30%',
    '선금 30프로, 중도금 40프로, 완료 후 30프로',
    '선금 50%, 잔금 50% (부가세 10% 별도)',
  ])('자유 형식 지급 조건(%s)의 합계 100%를 정상 인식한다', (terms) => {
    expect(paymentRatioError(terms)).toBeUndefined()
  })

  it('자유 형식 지급 조건도 합계가 100%가 아니면 안내한다', () => {
    expect(paymentRatioError('선급금 30%, 중도금 40%, 마지막 20%')).toContain('100%')
  })
})
