import type { Definition } from './definitions'

export default {
  kind: 'lesson',
  title: '회차별 강의 일정',
  fields: [
    {
      key: 'starts_at',
      label: '시작 시간 (한국 시간)',
      type: 'datetime-local',
    },
    {
      key: 'ends_at',
      label: '종료 시간 (한국 시간)',
      type: 'datetime-local',
    },
    { key: 'location', label: '장소 또는 접속 링크' },
    { key: 'topic', label: '강의 주제' },
    { key: 'preparation', label: '준비물' },
  ],
} satisfies Definition
