import { describe, expect, it } from 'vitest'

import { ApiError } from './client'
import { messageOf } from './messages'

describe('messageOf', () => {
  it('translates all 9 M2 scoped error codes and LLM/internal codes into Korean', () => {
    const codes = [
      'portfolio_exists',
      'portfolio_not_ready',
      'wrong_password',
      'same_password',
      'idempotency_key_required',
      'invalid_cursor',
      'invalid_api_base',
      'invalid_extra_quote',
      'storage_quota_exceeded',
      'llm_invalid_json',
      'llm_invalid_output',
      'rule_violation',
      'duplicate',
      'retry_conflict',
      'conflict',
      'zero_amount_invoice',
      'no_text',
      'ocr_error',
      'file_missing',
      'contract_deleted',
      'feedback_disabled',
      'too_many_requests',
      'internal_error',
    ] as const

    for (const code of codes) {
      const msg = messageOf(new ApiError(422, code, 'raw backend english'))
      expect(msg).not.toBe('raw backend english')
      expect(msg).not.toBe('요청을 처리하지 못했어요.')
      expect(msg.length).toBeGreaterThan(0)
    }
  })

  it('appends cleaned detail for DETAIL_CODES when present', () => {
    expect(messageOf(new ApiError(422, 'llm_request_rejected', 'request rejected: model deprecated'))).toBe(
      '모델이 요청을 받아들이지 않았어요. (model deprecated)',
    )
    expect(messageOf(new ApiError(422, 'llm_request_rejected', 'request rejected:   '))).toBe(
      '모델이 요청을 받아들이지 않았어요.',
    )
  })

  it.each([
    [403, 'email_verification_required', '이메일을 인증'],
    [503, 'email_delivery_unavailable', '인증 메일을 보낼 수 없어요'],
    [422, 'brief_source_conflict', '각각'],
    [422, 'brief_extract_failed', '요구서에서 글자를 읽지 못했어요'],
    [422, 'brief_empty', '요구서 파일을 올리거나 내용을 입력'],
    [409, 'ai_draft_closed', '이미 반영했거나 닫은 초안'],
  ])('%s %s 오류의 원인을 한국어로 안내한다', (status, code, detail) => {
    expect(messageOf(new ApiError(status, code, 'raw backend error'))).toContain(detail)
  })

  it('maps network_error, unknown 4xx/5xx ApiError, and non-ApiError values', () => {
    expect(messageOf(new ApiError(0, 'network_error', 'network request failed'))).toContain('연결할 수 없어요')
    expect(messageOf(new ApiError(400, 'unmapped_client_code', 'raw'))).toBe('요청을 처리하지 못했어요.')
    expect(messageOf(new ApiError(503, 'unmapped_server_code', 'raw'))).toBe(
      '서버 오류가 발생했어요. 잠시 후 다시 시도해 주세요.',
    )
    expect(messageOf(new TypeError('Failed to fetch'))).toBe('알 수 없는 오류가 발생했어요.')
    expect(messageOf(null)).toBe('알 수 없는 오류가 발생했어요.')
  })
})
