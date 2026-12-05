import type { Definition } from './definitions'

export default {
  kind: 'developer_preview',
  title: '웹·앱 테스트 전달',
  fields: [
    { key: 'platform', label: '대상 기기', options: [['web', '웹'], ['android', 'Android'], ['ios', 'iPhone']] },
    { key: 'delivery_mode', label: '전달 방식', options: [['web_url', '웹 미리보기 URL'], ['design_link', '화면 목업 링크'], ['apk', 'APK 설치 파일'], ['play_internal', 'Play 내부 테스트 링크'], ['expo_build', 'Expo 배포 빌드 링크'], ['expo_local', 'Expo 로컬 개발 링크'], ['testflight', 'TestFlight 링크']] },
    { key: 'version', label: '버전·빌드 식별자' },
    { key: 'target_screen', label: '확인할 화면·경로' },
    { key: 'preview_url', label: 'HTTPS 미리보기·테스트 링크', type: 'url', optional: true },
    { key: 'attachment_id', label: '공유한 APK 또는 IPA 원본 파일', optional: true },
    { key: 'delivery_id', label: '연결 결과물 버전', optional: true },
    { key: 'release_notes', label: '이번 버전 변경 내용' },
    { key: 'known_issues', label: '알려진 문제', optional: true },
    { key: 'access_instructions', label: '설치·접속 안내 (비밀번호 제외)' },
    { key: 'expires_on', label: '테스트 링크 만료일', type: 'date', optional: true },
    { key: 'available_until', label: '로컬 개발 링크 접속 가능 시간', type: 'datetime-local', optional: true },
    { key: 'network_requirements', label: '로컬 개발 링크 접속 네트워크·VPN 조건', optional: true },
    { key: 'api_access', label: '테스트 API 접근 조건 (자격 증명 제외)', optional: true },
  ],
} satisfies Definition
