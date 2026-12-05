import type { Definition } from './definitions'

export default {
  kind: 'scope',
  title: '과업 범위 합의서',
  finance: true,
  fields: [
    { key: 'problem', label: '해결할 문제·목표' },
    { key: 'deliverables', label: '산출물·수량' },
    { key: 'included', label: '포함 업무' },
    { key: 'excluded', label: '제외 업무' },
    { key: 'client_inputs', label: '고객 제공 자료·역할' },
    { key: 'acceptance', label: '완료 판단 기준' },
    { key: 'fee_terms', label: '보수·지급 조건', optional: true },
  ],
} satisfies Definition
