import type { Definition } from './definitions'

export default {
  kind: 'interpreter_brief',
  title: '통역 의뢰서',
  fields: [
    { key: 'source_language', label: '출발 언어' },
    { key: 'target_language', label: '도착 언어' },
    { key: 'method', label: '통역 방식', options: [['simultaneous', '동시 통역'], ['consecutive', '순차 통역'], ['escort', '수행 통역'], ['remote', '원격 통역']] },
    { key: 'topic', label: '행사 주제' },
    { key: 'audience', label: '참석 규모·대상' },
    { key: 'venue', label: '장소 또는 원격 접속 방법' },
    { key: 'starts_at', label: '예정 시작', type: 'datetime-local' },
    { key: 'ends_at', label: '예정 종료', type: 'datetime-local' },
    { key: 'preparation', label: '사전 준비·자료 조건' },
    { key: 'recording_terms', label: '녹음·배포 조건', optional: true },
  ],
} satisfies Definition
