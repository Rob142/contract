// Flow 3 (진행·협업): Projects List, Project Detail (All 6 Tabs + Unified Tools + Visual Boards), Revision, Public Share Link

import { PROFESSIONAL_TOOLS } from './domain.mjs';

const PROJECT_SUMMARY_BAR = {
  title: '브라이트앱 온보딩 UI 리뉴얼',
  client: '주식회사 브라이트앱',
  jobType: '디자이너',
  status: { text: '진행 중', tone: 'success' },
  metrics: [
    { label: '완료율', value: '65% (5/8)' },
    { label: '납기', value: '2026.12.23 (D-16)' },
    { label: '지급 조건', value: '선금 50% · 잔금 50%' },
    { label: '미수액', value: '2,250,000원' },
    { label: '환산 일당', value: '281,250원/일' },
  ],
  collabBanner: '클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전',
  portfolioBanner: '프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.',
  tabs: [
    { id: 'tasks', label: '작업·일정', target: 'F3-02A' },
    { id: 'deliverables', label: '납품·검수', target: 'F3-02B' },
    { id: 'share', label: '대화·공유', target: 'F3-02C' },
    { id: 'billing', label: '청구·계약', target: 'F3-02D' },
    { id: 'tools', label: '업무 도구', target: 'F3-02E' },
    { id: 'members', label: '참여자', target: 'F3-02F' },
  ],
};

export const FLOW_3 = {
  id: 'flow-3',
  pageName: '03. 진행·협업 Flow',
  title: '진행·협업 Flow',
  description: '프로젝트 목록 · 프로젝트 상세 6개 탭(칸반·납품·대화/시안핀/사진셀렉·청구·통합 업무도구 13종·참여자) · 수정 계약 반영 · 비로그인 공유 링크',
  startScreenId: 'F3-01',
  screens: [
    {
      id: 'F3-01',
      route: '/projects',
      title: '프로젝트 목록',
      subtitle: '진행 중인 모든 프로젝트의 일정과 완료율을 한눈에 살펴봐요.',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1020,
      headerActions: [
        { label: '+ 새 프로젝트 만들기', variant: 'primary', action: 'overlay', target: 'OV-NEW-PROJECT' },
      ],
      blocks: [
        {
          type: 'monthStrip',
          title: '12월 주요 일정 요약',
          items: [
            { date: '12.09', label: '모드 스튜디오 2차 시안 마감', tone: 'warning' },
            { date: '12.12', label: '루나 룩북 촬영일 (D+3 셀렉)', tone: 'secondary' },
            { date: '12.18', label: '브라이트앱 1차 UI 시안 공유', tone: 'primary' },
            { date: '12.23', label: '브라이트앱 최종 납품', tone: 'error' },
          ],
        },
        {
          type: 'filterBar',
          filters: ['전체 4', '진행 중 3', '완료 1', '보관 0'],
          active: '전체 4',
          searchPlaceholder: '프로젝트명, 거래처, 직군 검색',
        },
        {
          type: 'cardGrid',
          columns: 3,
          cards: [
            {
              title: '브라이트앱 온보딩 UI 리뉴얼',
              client: '주식회사 브라이트앱',
              jobBadge: '디자이너',
              statusBadge: { text: '진행 중', tone: 'success' },
              progress: 65,
              amount: '4,500,000원',
              due: '마감 12.23',
              footerAction: { label: '작업 보드 열기', target: 'F3-02A' },
            },
            {
              title: '모드 스튜디오 웹 리뉴얼',
              client: '모드 스튜디오',
              jobBadge: '디자이너',
              statusBadge: { text: '시안 검수', tone: 'info' },
              progress: 80,
              amount: '3,300,000원',
              due: '마감 12.19',
              footerAction: { label: '시안 피드백 보기', target: 'F3-02C' },
            },
            {
              title: '루나 코스메틱 룩북 촬영·보정',
              client: '루나 코스메틱',
              jobBadge: '사진가',
              statusBadge: { text: '컷 셀렉 중', tone: 'warning' },
              progress: 50,
              amount: '2,800,000원',
              due: '마감 12.28',
              footerAction: { label: '컷 셀렉 보드', target: 'F3-02C' },
            },
            {
              title: '아크랩스 디자인 시스템 구축',
              client: '아크랩스',
              jobBadge: '디자이너',
              statusBadge: { text: '완료', tone: 'neutral' },
              progress: 100,
              amount: '5,200,000원',
              due: '완료 11.29',
              footerAction: { label: '포트폴리오 초안 만들기', target: 'F5-01' },
            },
          ],
        },
      ],
    },
    {
      id: 'F3-02A',
      route: '/projects/:id?tab=tasks',
      title: '프로젝트 상세 · ① 작업·일정',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1120,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'tasks' },
      blocks: [
        {
          type: 'toolbar',
          leftViews: ['칸반 보드', '일정 달력', '타임라인'],
          activeView: '칸반 보드',
          rightActions: [
            { label: '요구서로 채우기', variant: 'secondary', action: 'overlay', target: 'OV-AI-MANAGER' },
            { label: '+ 새 작업', variant: 'primary', action: 'overlay', target: 'OV-TASK-DRAWER' },
          ],
        },
        {
          type: 'kanban',
          columns: [
            {
              title: '할 일 (2)',
              cards: [
                { title: '온보딩 권한 안내 바텀시트 2안', meta: '선행: 컬러 확정 · 마감 12.15', tags: ['공개 작업'], target: 'OV-TASK-DRAWER' },
                { title: '개발팀 전달용 Figma 토큰 정리', meta: '체크리스트 0/4 · 마감 12.21', tags: ['납품 준비'], target: 'OV-TASK-DRAWER' },
              ],
            },
            {
              title: '진행 중 (3)',
              cards: [
                { title: '온보딩 5단계 핵심 화면 시안 제작', meta: '체크리스트 3/5 · 마감 12.14', tags: ['핵심', '공개 작업'], target: 'OV-TASK-DRAWER' },
                { title: '소셜 로그인 3종 버튼 상태 정의', meta: '마감 12.12', tags: ['UI 컴포넌트'], target: 'OV-TASK-DRAWER' },
                { title: '사진 촬영일 + 3일 자동 셀렉 보정 (사진가 예시)', meta: '촬영일 12.12 + 3일 = 12.15', tags: ['촬영일 연동'], target: 'OV-TASK-DRAWER' },
              ],
            },
            {
              title: '고객 확인 중 (1)',
              cards: [
                { title: '와이어프레임 5단계 흐름도 v1.1', meta: '박민수 PM 확인 요청 · 12.08', tags: ['확인 대기'], target: 'F3-02B' },
              ],
            },
            {
              title: '완료 (2)',
              cards: [
                { title: '킥오프 미팅 및 요구사항 정리', meta: '완료 12.02', tags: ['완료'], target: 'OV-TASK-DRAWER' },
                { title: '레퍼런스 무드보드 및 컬러 팔레트 확정', meta: '완료 12.05', tags: ['완료'], target: 'OV-TASK-DRAWER' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F3-02B',
      route: '/projects/:id?tab=deliverables',
      title: '프로젝트 상세 · ② 납품·검수',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1040,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'deliverables' },
      blocks: [
        {
          type: 'toolbar',
          leftText: '제출한 결과물 버전과 클라이언트의 승인·수정 요청 이력을 한곳에 보관해요.',
          rightActions: [
            { label: '+ 새 결과물 버전 제출', variant: 'primary', action: 'overlay', target: 'OV-DELIVERABLE-MODAL' },
          ],
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'listCard',
              title: '결과물 버전 목록',
              rows: [
                { title: '온보딩 UI 1차 시안 패키지 v1.2', meta: '2026.12.06 제출 · PDF, Figma 링크 · 첨부 3개', badge: { text: '수정 요청 2건', tone: 'warning' } },
                { title: '온보딩 5단계 와이어프레임 v1.1', meta: '2026.12.04 제출 · PDF 12p', badge: { text: '승인 완료', tone: 'success' } },
                { title: '브랜드 컬러·타이포 무드보드 v1.0', meta: '2026.12.02 제출 · PNG 4장', badge: { text: '승인 완료', tone: 'success' } },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '승인 · 수정 피드백 분류 이력',
              rows: [
                { title: '[계약 범위 내 수정] 가입 완료 화면 일러스트 여백 확대', meta: '박민수 PM · 12.06 16:40 · 반영 예정', badge: { text: '수정 1회차', tone: 'info' } },
                { title: '[범위 외 추가 요청] 다크모드 온보딩 5화면 추가', meta: '박민수 PM · 12.06 16:45 · 추가 견적 협의 필요', badge: { text: '범위 외', tone: 'error' }, actions: [{ label: '추가 변경 협의 열기', action: 'navigate', target: 'F3-02D' }] },
                { title: '[승인] 와이어프레임 5단계 동선 확정', meta: '박민수 PM · 12.04 11:15', badge: { text: '승인됨', tone: 'success' } },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F3-02C',
      route: '/projects/:id?tab=share',
      title: '프로젝트 상세 · ③ 대화·공유 (시안 핀 보드 · 사진 컷 셀렉)',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1220,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'share' },
      blocks: [
        {
          type: 'shareStrip',
          link: 'https://freelancehub.kr/share/br8k2m-onboarding',
          revisionSummary: '포함 수정 1 / 2회 사용 (잔여 1회)',
          actions: [
            { label: '공유 링크 복사', variant: 'secondary', action: 'toast', target: 'OV-TOAST-COPIED' },
            { label: '비로그인 공유 화면 미리보기', variant: 'primary', action: 'navigate', target: 'F3-04' },
          ],
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'pinBoard',
              title: '디자이너 시안 선택 · 이미지 핀 피드백',
              subtitle: '클라이언트가 시안 위에 남긴 핀 댓글을 바로 확인하고 해결 표시해요.',
              variants: ['A안 (미니멀 카드)', 'B안 (풀블리드 히어로)'],
              selectedVariant: 'A안 (미니멀 카드)',
              pins: [
                { num: 1, x: '28%', y: '32%', author: '박민수 PM', text: '헤드라인 폰트 크기를 2px만 키워 주세요.' },
                { num: 2, x: '66%', y: '68%', author: '박민수 PM', text: '하단 다음 버튼 문구를 "바로 시작하기"로 변경 희망합니다.' },
              ],
            },
            {
              type: 'photoSelect',
              title: '사진 컷 셀렉 보드 (사진가 프로젝트 전용 UI)',
              subtitle: '기본 제공 20컷 · 현재 선택 23컷 · 초과 3컷 (+90,000원 자동 계산)',
              included: 20,
              selected: 23,
              unitPrice: '30,000원/컷',
              extraTotal: '+90,000원',
              cuts: ['IMG_0104 ✓', 'IMG_0112 ✓', 'IMG_0118 ✓', 'IMG_0125', 'IMG_0131 ✓', 'IMG_0142 ✓'],
            },
          ],
          right: [
            {
              type: 'chatBox',
              title: '실시간 프로젝트 대화',
              messages: [
                { sender: '박민수 PM', time: '10:12', text: '1차 시안 A안 방향이 아주 좋습니다. 핀 2곳만 반영 부탁드려요.' },
                { sender: '김서연 (나)', time: '10:18', text: '확인했습니다! 오늘 오후 5시까지 반영해서 v1.3 올릴게요.' },
                { sender: '박민수 PM', time: '10:25', text: '혹시 앱스토어용 스크린샷 3장도 같이 작업 가능할까요?', canPromoteToTask: true },
              ],
              promoteAction: { label: '이 메시지 → 작업 등록', action: 'overlay', target: 'OV-TASK-DRAWER' },
            },
          ],
        },
      ],
    },
    {
      id: 'F3-02D',
      route: '/projects/:id?tab=billing',
      title: '프로젝트 상세 · ④ 청구·계약',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1060,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'billing' },
      blocks: [
        {
          type: 'twoCol',
          left: [
            {
              type: 'listCard',
              title: '지급 단계별 청구 현황',
              headerAction: { label: '수정 계약 반영', variant: 'secondary', action: 'navigate', target: 'F3-03' },
              rows: [
                { title: '1차 선금 (50%) · 2,250,000원', meta: '예정일 2026.12.05 · INV-2026-038 입금 완료', badge: { text: '입금 완료', tone: 'success' }, target: 'F4-03' },
                { title: '2차 잔금 (50%) · 2,250,000원', meta: '예정일 2026.12.26 · 검수 완료 후 청구', badge: { text: '청구 전', tone: 'neutral' }, actions: [{ label: '인보이스 만들기', action: 'navigate', target: 'F4-02' }] },
              ],
            },
            {
              type: 'listCard',
              title: '추가 요청 · 변경 협의',
              rows: [
                { title: '다크모드 온보딩 5화면 추가 제작', meta: '추가 견적 750,000원 · 일정 +3일 제안 · 고객 확인 대기', badge: { text: '협의 중', tone: 'warning' } },
              ],
            },
          ],
          right: [
            {
              type: 'statusCard',
              badge: { text: '계약서 연결됨', tone: 'success' },
              title: '연결된 계약서',
              body: '브라이트앱 온보딩 UI 디자인 용역 계약서 v2 (2026.12.01 ~ 12.23)',
              meta: [
                { k: '총 계약 금액', v: '4,500,000원' },
                { k: '기청구 / 입금 완료', v: '2,250,000원' },
                { k: '남은 청구 금액', v: '2,250,000원' },
              ],
              actions: [
                { label: '계약서 상세', variant: 'secondary', action: 'navigate', target: 'F2-03' },
                { label: '수정 계약으로 교체', variant: 'primary', action: 'navigate', target: 'F3-03' },
                { label: '계약 연결 해제', variant: 'destructive', action: 'overlay', target: 'OV-REVOKE-CONFIRM' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F3-02E',
      route: '/projects/:id?tab=tools',
      title: '프로젝트 상세 · ⑤ 업무 도구 (공통 3종 + 직군별 전용 10종 통합)',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1180,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'tools' },
      blocks: [
        {
          type: 'toolUnified',
          description: '모든 공통·직군별 도구는 [요약 + 기록 목록 + "+ 새 기록" 우측 슬라이드 드로어 + 클라이언트 확인 상태] 하나의 패턴으로 동작해요.',
          tools: PROFESSIONAL_TOOLS,
          activeToolId: 'developer_preview',
          newRecordTarget: 'OV-TOOL-DRAWER',
        },
      ],
    },
    {
      id: 'F3-02F',
      route: '/projects/:id?tab=members',
      title: '프로젝트 상세 · ⑥ 참여자',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 980,
      projectHeader: { ...PROJECT_SUMMARY_BAR, activeTab: 'members' },
      blocks: [
        {
          type: 'toolbar',
          leftText: '클라이언트 담당자와 외부 검수자를 초대하고, 금액 열람·승인 권한을 세밀하게 나눠요.',
          rightActions: [
            { label: '+ 클라이언트·검수자 초대', variant: 'primary', action: 'overlay', target: 'OV-INVITE-MODAL' },
          ],
        },
        {
          type: 'table',
          columns: ['이름 · 이메일', '역할', '권한 범위', '상태', '관리'],
          rows: [
            { cells: ['김서연 · seoyeon@studio.kr', '담당 프리랜서', '전체 관리 · 청구 · 설정', { badge: '활성', tone: 'success' }, '본인'] },
            { cells: ['박민수 · minsu@brightapp.kr', '클라이언트 담당자', '일정·결과물 승인 · 금액 열람', { badge: '연결됨', tone: 'success' }, { button: '권한 해제', target: 'OV-REVOKE-CONFIRM' }] },
            { cells: ['이지은 · jieun@brightapp.kr', '외부 검수자', '시안 핀 댓글 · 검수 의견 (금액 비공개)', { badge: '초대 수락됨', tone: 'info' }, { button: '권한 해제', target: 'OV-REVOKE-CONFIRM' }] },
          ],
        },
      ],
    },
    {
      id: 'F3-03',
      route: '/projects/:id/revise',
      title: '수정 계약 반영',
      subtitle: '기존에 청구·입금된 금액을 자동으로 이월하고, 바뀐 계약 조건에 맞춰 남은 지급 단계를 조정해요.',
      shell: 'freelancer',
      activeNav: 'nav-projects',
      width: 1440,
      height: 1000,
      headerActions: [
        { label: '프로젝트로 돌아가기', variant: 'secondary', action: 'navigate', target: 'F3-02D' },
        { label: '수정 계약 조건 적용하기', variant: 'primary', action: 'navigate', target: 'F3-02D' },
      ],
      blocks: [
        {
          type: 'compareCards',
          beforeTitle: '기존 계약 (v2)',
          beforeItems: [
            { k: '총 계약 금액', v: '4,500,000원' },
            { k: '납기일', v: '2026.12.23' },
            { k: '수정 횟수', v: '2회' },
            { k: '기청구·입금 완료', v: '2,250,000원 (자동 이월)' },
          ],
          afterTitle: '수정 계약 (v3 · 다크모드 범위 추가)',
          afterItems: [
            { k: '새 계약 금액', v: '5,250,000원 (+750,000원)' },
            { k: '새 납기일', v: '2026.12.26 (+3일)' },
            { k: '수정 횟수', v: '3회' },
            { k: '조정된 잔금 단계', v: '2차 잔금 3,000,000원 (12.29 예정)' },
          ],
        },
      ],
    },
    {
      id: 'F3-04',
      route: '/share/:token',
      title: '클라이언트 공유 링크 (비로그인)',
      subtitle: '회원가입이나 로그인 없이 프로젝트 진행도, 시안 핀 댓글, 사진 셀렉, 인보이스 PDF를 확인해요.',
      shell: 'public',
      width: 1440,
      height: 1180,
      headerActions: [
        { label: '결과물 ZIP 받기', variant: 'secondary', action: 'toast', target: 'OV-TOAST-DOWNLOAD' },
        { label: '인보이스 PDF 받기', variant: 'primary', action: 'toast', target: 'OV-TOAST-DOWNLOAD' },
      ],
      blocks: [
        {
          type: 'kpiRow',
          items: [
            { label: '전체 진행률', value: '65%', note: '납기 2026.12.23', tone: 'primary' },
            { label: '남은 수정 횟수', value: '1회 남음', note: '총 2회 중 1회 사용', tone: 'warning' },
            { label: '공개 결과물', value: '3건', note: '최신 v1.2 검수 요청', tone: 'success' },
          ],
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'pinBoard',
              title: '시안 선택 · 이미지 핀 댓글 남기기',
              subtitle: '시안 이미지를 클릭해 핀을 꽂고 바로 수정 의견을 남길 수 있어요.',
              variants: ['A안 (추천)', 'B안'],
              selectedVariant: 'A안 (추천)',
              pins: [
                { num: 1, x: '28%', y: '32%', author: '박민수 PM', text: '헤드라인 크기 +2px 조정 요청' },
                { num: 2, x: '66%', y: '68%', author: '박민수 PM', text: 'CTA 버튼 문구 "바로 시작하기"' },
              ],
            },
          ],
          right: [
            {
              type: 'photoSelect',
              title: '사진 셀렉 (초과 컷수 자동 계산)',
              subtitle: '기본 20컷 포함 · 현재 23컷 선택 · 초과 3컷 (+90,000원)',
              included: 20,
              selected: 23,
              unitPrice: '30,000원/컷',
              extraTotal: '+90,000원',
              cuts: ['IMG_0104 ✓', 'IMG_0112 ✓', 'IMG_0118 ✓', 'IMG_0125', 'IMG_0131 ✓', 'IMG_0142 ✓'],
            },
            {
              type: 'formCard',
              title: '공개 작업 피드백 · 수정 요청 보내기',
              fields: [
                { label: '작성자 이름', value: '박민수 (브라이트앱)' },
                { label: '피드백 내용', value: 'A안으로 확정하고, 핀 남긴 2곳만 반영 부탁드립니다.' },
              ],
              actions: [
                { label: '이 시안 승인하기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
                { label: '수정 요청 보내기 (잔여 1회)', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
              ],
            },
          ],
        },
      ],
    },
  ],
  overlays: [
    {
      id: 'OV-NEW-PROJECT',
      kind: 'modal',
      title: '새 프로젝트 만들기',
      subtitle: '필수 5가지만 입력하면 바로 시작할 수 있어요. 직군별 업무 도구는 아래 고급 설정에서 바꿀 수 있어요.',
      fields: [
        { label: '1. 프로젝트명 (필수)', value: '모드 스튜디오 모바일 앱 UI' },
        { label: '2. 거래처 (필수)', value: '모드 스튜디오' },
        { label: '3. 직군 (필수 · 10개 지원)', value: '디자이너' },
        { label: '4. 계약 금액 (필수)', value: '3,800,000원' },
        { label: '5. 시작일 / 마감일 (필수)', value: '2026.12.10 ~ 2027.01.10' },
        { label: '지급 조건', value: '50 : 50 (선금 1,900,000원 · 잔금 1,900,000원)' },
      ],
      collapsedSection: '고급 설정 (접힘): 직군별 업무 도구 켜기/끄기 (기본 3종 + 직군 추천 도구 자동 적용)',
      actions: [
        { label: '프로젝트 만들기', variant: 'primary', action: 'navigate', target: 'F3-02A' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-TASK-DRAWER',
      kind: 'drawer',
      title: '작업 상세 · 온보딩 5단계 핵심 화면 시안 제작',
      subtitle: '체크리스트, 선행 작업 연결, 촬영일+N일 자동 일정 계산을 관리해요.',
      fields: [
        { label: '상태', value: '진행 중' },
        { label: '마감일', value: '2026.12.14 (선행: 컬러·타이포 확정)' },
        { label: '촬영일 기준 자동 마감 (사진가 옵션)', value: '촬영일(12.12) + 3일 = 12.15' },
        { label: '체크리스트 (3/5)', value: '✓ 스플래시  ✓ 로그인  ✓ 관심사 선택  ☐ 알림 권한  ☐ 완료 화면' },
        { label: '클라이언트 공유 공개 여부', value: '공유 링크에 표시함' },
      ],
      actions: [
        { label: '작업 저장', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '작업 삭제', variant: 'destructive', action: 'overlay', target: 'OV-REVOKE-CONFIRM' },
      ],
    },
    {
      id: 'OV-TOOL-DRAWER',
      kind: 'drawer',
      title: '+ 새 기록 작성 · 웹·앱 테스트 전달',
      subtitle: '기록을 저장하고 클라이언트에게 확인 요청을 보낼 수 있어요.',
      fields: [
        { label: '기록 제목', value: '스테이징 웹 빌드 v2.4.2 전달' },
        { label: '대상 기기 · 전달 방식', value: '웹 브라우저 · HTTPS 미리보기 링크' },
        { label: '확인할 화면·경로', value: '/onboarding, /signup, /settings' },
        { label: '미리보기 URL', value: 'https://staging.brightapp.kr/v242' },
        { label: '클라이언트 확인 요청', value: '저장 후 바로 확인 요청 보내기' },
      ],
      actions: [
        { label: '저장하고 확인 요청', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '초안만 저장', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-DELIVERABLE-MODAL',
      kind: 'modal',
      title: '새 결과물 버전 제출',
      fields: [
        { label: '버전 제목', value: '온보딩 UI 시안 v1.3 (핀 피드백 반영)' },
        { label: '첨부 파일 / 링크', value: 'onboarding_v1.3.pdf · Figma 프로토타입 링크' },
        { label: '클라이언트 안내 메모', value: '헤드라인 크기와 하단 CTA 문구 반영 완료했습니다.' },
      ],
      actions: [
        { label: '결과물 제출하기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-INVITE-MODAL',
      kind: 'modal',
      title: '클라이언트 · 외부 검수자 초대',
      fields: [
        { label: '초대할 이메일', value: 'designer.lead@brightapp.kr' },
        { label: '역할', value: '외부 검수자 (금액·인보이스 비공개)' },
        { label: '허용 권한', value: '시안 핀 피드백 · 결과물 검수 의견 작성' },
      ],
      actions: [
        { label: '초대 링크 만들고 메일 보내기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-REVOKE-CONFIRM',
      kind: 'confirm',
      title: '정말 권한(또는 연결)을 해제할까요?',
      body: '해제하면 해당 참여자는 이 프로젝트 화면에 더 이상 접근할 수 없어요. 기존 대화와 승인 기록은 그대로 남아요.',
      actions: [
        { label: '해제하기', variant: 'destructive', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    { id: 'OV-TOAST-DOWNLOAD', kind: 'toast', tone: 'info', text: 'PDF 파일 내려받기를 시작했어요.' },
  ],
};
