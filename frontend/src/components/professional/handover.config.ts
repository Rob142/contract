import type { Definition } from './definitions'

export default {
  kind: 'handover',
  title: '운영·배포 인수인계',
  fields: [
    { key: 'obligation_id', label: '연결할 인수인계', optional: true },
    { key: 'repo_access', label: '저장소·계정 권한 이관' },
    { key: 'hosting_owner', label: '호스팅·도메인 관리 주체' },
    { key: 'ops_docs', label: '운영 매뉴얼·환경 문서', type: 'area' },
    { key: 'maintenance_start', label: '유지보수 시작 기준·일자' },
  ],
} satisfies Definition
