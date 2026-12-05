import type { Definition } from './definitions'

export default {
  kind: 'advisory',
  title: '자문 회차·시간 관리',
  finance: true,
  fields: [
    {
      key: 'entry_type',
      label: '기록 종류',
      options: [
        ['allowance', '계약 기본 제공량'],
        ['usage', '수행 기록'],
        ['extra', '추가 자문 제안'],
      ],
    },
    { key: 'minutes', label: '시간 (분)', type: 'number' },
    { key: 'sessions', label: '회차 수', type: 'number' },
    { key: 'amount', label: '추가 금액 (원, 없으면 0)', type: 'number' },
    { key: 'vat', label: '부가세·제외 비용 조건' },
    { key: 'description', label: '자문 내용·계약 기간' },
  ],
} satisfies Definition
