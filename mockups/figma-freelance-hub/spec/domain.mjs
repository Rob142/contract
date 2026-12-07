// Domain constants, navigation shells, 10 job roles, 13 professional tools, and unslop guardrails

export const JOB_TYPES = [
  { id: 'design', label: '디자이너', short: '디자인' },
  { id: 'dev', label: '개발자', short: '개발' },
  { id: 'video', label: '영상 제작자', short: '영상' },
  { id: 'marketing', label: '마케터', short: '마케팅' },
  { id: 'writing', label: '작가·콘텐츠 작성자', short: '글·콘텐츠' },
  { id: 'translation', label: '번역가·통역사', short: '번역·통역' },
  { id: 'education', label: '강사·교육 전문가', short: '교육' },
  { id: 'consulting', label: '컨설턴트·기획자', short: '컨설팅·기획' },
  { id: 'photography', label: '사진가', short: '사진' },
  { id: 'other', label: '기타 프리랜서', short: '기타' },
];

export const PROFESSIONAL_TOOLS = [
  // 공통 3종
  { id: 'data_request', group: '공통', title: '고객 자료 요청', summary: '대기 1건 · 수신 완료 2건', status: '고객 확인 대기', sample: '브랜드 로고 AI 원본 및 폰트 라이선스 전달 요청 (마감 12.10)' },
  { id: 'requirement', group: '공통', title: '요구사항 목록', summary: '합의 완료 6건 · 검토 중 1건', status: '합의 완료', sample: '온보딩 5단계 모바일 반응형 지원 및 다크모드 제외' },
  { id: 'change', group: '공통', title: '결정·변경 요청', summary: '승인 1건 · 확인 대기 1건', status: '고객 확인 대기', sample: '결제 화면 약관 동의 단계 추가 (+2일 일정 조정)' },
  // 개발 전용 2종
  { id: 'developer_preview', group: '개발', title: '웹·앱 테스트 전달', summary: 'v2.4.1 전달됨 · 확인 대기 1건', status: '고객 확인 대기', sample: '스테이징 웹 빌드 v2.4.1 (HTTPS 미리보기 링크 포함)' },
  { id: 'handover', group: '개발', title: '운영·배포 인수인계', summary: '4항목 중 3항목 확인 완료', status: '사실 확인 완료', sample: 'GitHub 저장소 권한 이관 · 도메인 DNS · 운영 매뉴얼' },
  // 강사·교육 전용 4종
  { id: 'education_brief', group: '교육', title: '교육 의뢰서', summary: '합의 완료 · 25명 대상', status: '합의 완료', sample: 'AI 프로덕트 디자인 실무 워크숍 (실습 포함, 6시간)' },
  { id: 'lesson', group: '교육', title: '회차별 강의 일정', summary: '총 4회차 중 2회 완료', status: '합의 완료', sample: '3회차: 디자인 시스템 토큰 실습 (12.16 14:00~17:00)' },
  { id: 'materials', group: '교육', title: '교안 검수·이용 조건', summary: '교안 v1.2 검수 승인됨', status: '합의 완료', sample: '사내 교육 한정 배포 허용 · 외부 재배포 및 녹화 불가' },
  { id: 'delivery_log', group: '교육', title: '강의 실시 확인·추가 비용', summary: '2회차 실시 확인 · 추가 0원', status: '사실 확인 완료', sample: '2회차 180분 정상 진행 · 현장 실습 Q&A 완료' },
  // 번역·통역 전용 2종
  { id: 'interpreter_brief', group: '통역', title: '통역 의뢰서', summary: '한-영 순차통역 · 확정', status: '합의 완료', sample: '2026 파트너스 서밋 기조연설 및 패널 토크 (코엑스)' },
  { id: 'interpreter_session', group: '통역', title: '통역 실시·연장 확인', summary: '계약 240분 · 연장 30분', status: '사실 확인 완료', sample: '실제 13:00~17:30 진행 · 연장 30분(+150,000원) 확인' },
  // 컨설턴트·기획 전용 2종
  { id: 'scope', group: '컨설팅', title: '과업 범위 합의서', summary: '산출물 3종 · 범위 확정', status: '합의 완료', sample: '온보딩 퍼널 진단 보고서 · 개선 와이어프레임 · 지표 설계' },
  { id: 'advisory', group: '컨설팅', title: '자문 회차·시간 관리', summary: '잔여 4회 / 총 8회 (12시간)', status: '사실 확인 완료', sample: '4회차 주간 자문 90분 완료 · 실험 지표 리뷰' },
];

export const FREELANCER_SIDEBAR = {
  workspaceLabel: '김서연 스튜디오',
  modeTarget: 'F5-08',
  modeLabel: '클라이언트 화면으로 전환',
  sections: [
    {
      heading: '매니저 업무',
      items: [
        { id: 'nav-dashboard', label: '대시보드', icon: 'home', target: 'F2-01' },
        { id: 'nav-contracts', label: '계약서', icon: 'description', target: 'F2-02' },
        { id: 'nav-projects', label: '프로젝트', icon: 'view_kanban', target: 'F3-01' },
        { id: 'nav-invoices', label: '청구·정산', icon: 'receipt_long', target: 'F4-01' },
      ],
    },
    {
      heading: '성장·매칭',
      items: [
        { id: 'nav-portfolio', label: '포트폴리오·프로필', icon: 'verified', target: 'F5-01' },
        { id: 'nav-requests', label: '받은 의뢰', icon: 'inbox', target: 'F5-03', badge: '2' },
      ],
    },
    {
      heading: '설정',
      items: [
        { id: 'nav-settings', label: '내 정보와 설정', icon: 'settings', target: 'F1-04' },
      ],
    },
  ],
};

export const CLIENT_SIDEBAR = {
  workspaceLabel: '모드 스튜디오 (클라이언트)',
  modeTarget: 'F2-01',
  modeLabel: '프리랜서 화면으로 전환',
  sections: [
    {
      heading: '클라이언트 업무',
      items: [
        { id: 'cnav-experts', label: '전문가 찾기', icon: 'search', target: 'F5-06' },
        { id: 'cnav-inquiries', label: '의뢰·견적', icon: 'mail', target: 'F5-07', badge: '2' },
        { id: 'cnav-projects', label: '진행 프로젝트', icon: 'folder_open', target: 'F5-08' },
        { id: 'cnav-team', label: '공간·팀 설정', icon: 'group', target: 'F5-10' },
      ],
    },
    {
      heading: '계정',
      items: [
        { id: 'cnav-spaces', label: '작업 공간 전환', icon: 'workspaces', target: 'F5-05' },
        { id: 'cnav-settings', label: '내 정보와 설정', icon: 'settings', target: 'F1-04' },
      ],
    },
  ],
};

export const MOBILE_TABS = [
  { label: '대시보드', icon: 'home', target: 'F2-01M' },
  { label: '계약서', icon: 'description', target: 'F2-02' },
  { label: '프로젝트', icon: 'view_kanban', target: 'F3-01' },
  { label: '청구·정산', icon: 'receipt_long', target: 'F4-01' },
  { label: '포트폴리오', icon: 'verified', target: 'F5-01' },
];

export const MY_TURN_COUNT = 3;

export const FORBIDDEN_TERMS = [
  '거래 엔진',
  '초기 기준선',
  'HITL',
  '요건 대기(차단)',
  '복구 설정',
  '10초마다 갱신',
  '카카오 알림톡',
  '공개 모집 공고',
  '공고 작성',
];

// Required 27 routes from prompt Section 3
export const REQUIRED_ROUTES = [
  '/login',
  '/signup',
  '/verify-email',
  '/settings',
  '/dashboard',
  '/contracts',
  '/contracts/:id',
  '/contracts/:id/analysis',
  '/contracts/:id/project',
  '/projects',
  '/projects/:id',
  '/projects/:id/revise',
  '/invoices',
  '/invoices/new',
  '/invoices/:id',
  '/settlement',
  '/portfolio',
  '/client-profile',
  '/client-requests',
  '/client',
  '/client/experts',
  '/client/inquiries',
  '/client/dashboard',
  '/client/projects/:id',
  '/client/team',
  '/client/invite',
  '/share/:token',
  '/p/:slug',
];
