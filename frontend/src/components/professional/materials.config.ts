import type { Definition } from './definitions'

export default {
  kind: 'materials',
  title: '교안 검수·이용 조건',
  fields: [
    { key: 'submission_due', label: '교안 제출 기한', type: 'date' },
    { key: 'review_due', label: '고객 검수 기한', type: 'date' },
    { key: 'recording', label: '녹화 허용 범위' },
    { key: 'distribution', label: '배포 허용 범위' },
    { key: 'reuse', label: '재사용 허용 범위' },
    { key: 'delivery_id', label: '연결 결과물', optional: true },
  ],
} satisfies Definition
