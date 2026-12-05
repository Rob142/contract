import type { Definition } from './definitions'

export default {
  kind: 'delivery_log',
  title: '강의 실시 확인·추가 비용',
  finance: true,
  fields: [
    { key: 'lesson_id', label: '강의 회차' },
    { key: 'actual_minutes', label: '실제 강의 시간 (분)', type: 'number' },
    { key: 'extra_minutes', label: '추가 시간 (분)', type: 'number' },
    { key: 'extra_amount', label: '추가 금액 (원)', type: 'number' },
    { key: 'vat', label: '부가세·제외 비용 조건' },
    { key: 'reason', label: '실시 내용·추가 사유' },
  ],
} satisfies Definition
