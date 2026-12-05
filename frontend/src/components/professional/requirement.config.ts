import type { Definition } from './definitions'

export default {
  kind: 'requirement',
  title: '요구사항 목록',
  fields: [
    { key: 'requester', label: '요청자' },
    { key: 'purpose', label: '목적' },
    {
      key: 'priority',
      label: '우선순위',
      options: [
        ['high', '높음'],
        ['medium', '보통'],
        ['low', '낮음'],
      ],
    },
    { key: 'acceptance', label: '수용 조건' },
    { key: 'task_id', label: '연결 공개 작업', optional: true },
    { key: 'delivery_id', label: '연결 결과물', optional: true },
  ],
} satisfies Definition
