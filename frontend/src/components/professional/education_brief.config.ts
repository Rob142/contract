import type { Definition } from './definitions'

export default {
  kind: 'education_brief',
  title: '교육 의뢰서',
  fields: [
    { key: 'audience', label: '대상자 직무' },
    { key: 'level', label: '현재 수준' },
    { key: 'headcount', label: '교육 인원', type: 'number' },
    { key: 'objectives', label: '교육 목표' },
    { key: 'practice', label: '실습 내용 또는 실습 없음' },
    { key: 'preparation', label: '고객 준비사항' },
  ],
} satisfies Definition
