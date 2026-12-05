import type { Definition } from './definitions'

export default {
  kind: 'interpreter_session',
  title: '통역 실시·연장 확인',
  finance: true,
  fields: [
    { key: 'starts_at', label: '실제 시작', type: 'datetime-local' },
    { key: 'ends_at', label: '실제 종료', type: 'datetime-local' },
    { key: 'break_minutes', label: '휴게 시간 (분)', type: 'number' },
    { key: 'included_minutes', label: '계약 포함 시간 (분)', type: 'number' },
    { key: 'overtime_unit', label: '연장 계산 단위 (분)', type: 'number' },
    { key: 'overtime_rate', label: '연장 단위당 합의 단가 (원)', type: 'number' },
    { key: 'description', label: '실시 내용·연장 사유' },
  ],
} satisfies Definition
