import type { Definition } from './definitions'

export default {
  kind: 'change',
  title: '결정·변경 요청',
  finance: true,
  fields: [
    { key: 'related_id', label: '기준 과업·요구사항', optional: true },
    { key: 'before', label: '기존 합의 내용' },
    { key: 'after', label: '새 결정·변경 내용' },
    { key: 'reason', label: '변경 사유' },
    { key: 'schedule_impact', label: '영향받는 일정·작업' },
    {
      key: 'proposed_due',
      label: '새 일정 제안',
      type: 'date',
      optional: true,
    },
    { key: 'amount', label: '추가 금액 (원, 없으면 0)', type: 'number' },
    { key: 'vat', label: '부가세·제외 비용 조건' },
  ],
} satisfies Definition
