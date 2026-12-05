import type { Definition } from './definitions'

export default {
  kind: 'data_request',
  title: '고객 자료 요청',
  fields: [
    { key: 'responsible', label: '고객 담당자' },
    { key: 'due_date', label: '자료 제공 기한', type: 'date' },
    { key: 'description', label: '요청 자료·수신 확인 기준' },
    { key: 'attachment_id', label: '전달받은 공유 파일', optional: true },
    {
      key: 'proposed_due',
      label: '지연에 따른 새 일정 제안',
      type: 'date',
      optional: true,
    },
  ],
} satisfies Definition
