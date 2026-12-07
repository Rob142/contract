// Flow 1 (온보딩) & Flow 2 (계약·착수) screen + overlay specifications

export const FLOW_1 = {
  id: 'flow-1',
  pageName: '01. 온보딩 Flow',
  title: '온보딩 Flow',
  description: '로그인 · 회원가입 · 이메일 인증 · 내 정보와 설정 (다중 AI 모델 · 외부 프로필 URL · 입금 계좌)',
  startScreenId: 'F1-01',
  screens: [
    {
      id: 'F1-01',
      route: '/login',
      title: '로그인',
      shell: 'auth',
      width: 1440,
      height: 920,
      hero: {
        eyebrow: 'Freelance Hub',
        headline: '소속사는 없어도, 나만의 매니저는 있다.',
        subcopy: '계약 검토부터 일정, 청구, 검증된 포트폴리오까지 한 곳에서 챙겨요.',
        bullets: [
          'PDF 계약서에서 금액, 마감일, 수정 횟수를 바로 정리해요',
          '작업 일정과 대금 청구를 한 달력에서 놓치지 않아요',
          '완료된 프로젝트가 고객 확인 포트폴리오로 자연스럽게 이어져요',
        ],
      },
      blocks: [
        {
          type: 'form',
          title: '이메일로 로그인',
          fields: [
            { label: '이메일', value: 'seoyeon@studio.kr', placeholder: 'name@example.com' },
            { label: '비밀번호', value: '••••••••••••', placeholder: '8자 이상 입력' },
          ],
          primaryAction: { label: '로그인', action: 'navigate', target: 'F2-01' },
          secondaryActions: [
            { label: '처음 오셨나요? 회원가입', action: 'navigate', target: 'F1-02' },
            { label: '이메일 인증 확인', action: 'navigate', target: 'F1-03' },
          ],
        },
      ],
    },
    {
      id: 'F1-02',
      route: '/signup',
      title: '회원가입',
      shell: 'auth',
      width: 1440,
      height: 920,
      hero: {
        eyebrow: 'Freelance Hub 시작하기',
        headline: '1분 만에 나만의 작업 공간을 열어요.',
        subcopy: '프리랜서와 클라이언트 화면은 가입 뒤에도 언제든 전환할 수 있어요.',
        bullets: [
          '계정 하나로 프리랜서 업무와 클라이언트 의뢰를 모두 관리해요',
          '필요한 정보만 먼저 입력하고, 계좌와 AI 키는 설정에서 채워요',
        ],
      },
      blocks: [
        {
          type: 'form',
          title: '계정 만들기',
          fields: [
            { label: '이름', value: '김서연', placeholder: '실명 또는 활동명' },
            { label: '이메일', value: 'seoyeon@studio.kr', placeholder: 'name@example.com' },
            { label: '비밀번호', value: '••••••••••••', placeholder: '영문·숫자 포함 8자 이상' },
          ],
          choiceGroup: {
            label: '시작할 화면을 골라 주세요',
            options: ['프리랜서로 시작', '클라이언트로 시작', '나중에 고를게요'],
            selected: '프리랜서로 시작',
          },
          primaryAction: { label: '가입하고 인증 메일 받기', action: 'navigate', target: 'F1-03' },
          secondaryActions: [
            { label: '이미 계정이 있어요 · 로그인', action: 'navigate', target: 'F1-01' },
          ],
        },
      ],
    },
    {
      id: 'F1-03',
      route: '/verify-email',
      title: '이메일 인증 확인',
      shell: 'auth',
      width: 1440,
      height: 920,
      hero: {
        eyebrow: '계정 보안',
        headline: '받은 편지함에서 인증을 완료해 주세요.',
        subcopy: 'seoyeon@studio.kr 주소로 6자리 확인 링크를 보냈어요.',
        bullets: [
          '인증을 마치면 계약서 공유 링크와 인보이스 발송을 안전하게 쓸 수 있어요',
        ],
      },
      blocks: [
        {
          type: 'statusCard',
          badge: { text: '인증 대기 중', tone: 'warning' },
          title: '이메일 인증 상태',
          body: 'seoyeon@studio.kr 로 전송된 인증 메일의 버튼을 누르면 자동으로 완료돼요. 메일이 보이지 않으면 스팸함을 확인하거나 다시 보내 주세요.',
          meta: [
            { k: '가입 이메일', v: 'seoyeon@studio.kr' },
            { k: '발송 시각', v: '2026.12.07 09:20' },
            { k: '현재 상태', v: '미인증 (재발송 가능)' },
          ],
          actions: [
            { label: '인증 완료 확인하고 시작', variant: 'primary', action: 'navigate', target: 'F2-01' },
            { label: '인증 메일 다시 보내기', variant: 'secondary', action: 'toast', target: 'OV-TOAST-VERIFY' },
            { label: '설정으로 이동', variant: 'ghost', action: 'navigate', target: 'F1-04' },
          ],
        },
      ],
    },
    {
      id: 'F1-04',
      route: '/settings',
      title: '내 정보와 설정',
      subtitle: '프로필, 문서 발행 정보, 다중 AI 모델, 계정 보안을 한 곳에서 관리해요.',
      shell: 'freelancer',
      activeNav: 'nav-settings',
      width: 1440,
      height: 1180,
      headerActions: [
        { label: '변경사항 저장', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: ['프로필', '문서 발행 정보', 'AI 설정', '보안'],
          active: '프로필',
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'formCard',
              title: '프로필 및 외부 프로필 URL',
              description: '직군을 고르면 계약서 검토와 프로젝트 기본 단계가 맞춰져요.',
              fields: [
                { label: '이름', value: '김서연' },
                { label: '주 직군', value: '디자이너 (10개 직군 선택 가능)', kind: 'select' },
              ],
              urlList: [
                'https://behance.net/seoyeon-studio',
                'https://linkedin.com/in/seoyeon-kim',
              ],
              actions: [
                { label: '+ 외부 URL 추가', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
              ],
            },
            {
              type: 'formCard',
              title: '문서 발행 · 입금 계좌 · 암호화 주민번호',
              description: '인보이스와 입금확인서에 자동으로 채워져요. 사업자등록번호가 있으면 상호명/발행자 정보에 함께 적어요.',
              fields: [
                { label: '발행자명 (실명 또는 상호 · 사업자등록번호)', value: '김서연 / 서연디자인스튜디오 (214-88-01924)' },
                { label: '문서 표시 이름', value: '김서연 스튜디오' },
                { label: '발행 이메일 · 연락처', value: 'seoyeon@studio.kr / 010-4821-1902' },
                { label: '입금 은행 · 계좌번호 · 예금주', value: '신한은행 110-482-901234 · 김서연' },
                { label: '암호화 주민등록번호 (원천징수 3.3%용)', value: '930412-2****** (암호화 보관 중)' },
              ],
              actions: [
                { label: '원본 확인', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
                { label: '보관 번호 삭제', variant: 'destructive', action: 'overlay', target: 'OV-RESIDENT-CONFIRM' },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '다중 AI 모델 · API 키 관리',
              description: '상용 API와 로컬 모델을 여러 개 등록하고 활성 모델을 바꿀 수 있어요.',
              headerAction: { label: '+ AI 모델 추가', variant: 'primary', action: 'overlay', target: 'OV-AI-MODEL' },
              rows: [
                { title: 'OpenAI GPT-4o (상용 API)', meta: 'sk-proj-••••92a1 · 개인정보 자동 마스킹', badge: { text: '활성 모델', tone: 'success' }, actions: [{ label: '연결 테스트', action: 'toast', target: 'OV-TOAST-AI-OK' }] },
                { title: 'Claude 3.7 Sonnet (상용 API)', meta: 'sk-ant-••••41c8 · 대기 중', badge: { text: '등록됨', tone: 'neutral' }, actions: [{ label: '활성화', action: 'toast', target: 'OV-TOAST-SAVED' }, { label: '삭제', action: 'overlay', target: 'OV-MODEL-DEL' }] },
                { title: 'Ollama Qwen2.5 32B (로컬 LLM)', meta: 'http://localhost:11434 · 외부 전송 없음', badge: { text: '로컬', tone: 'info' }, actions: [{ label: '활성화', action: 'toast', target: 'OV-TOAST-SAVED' }] },
              ],
            },
            {
              type: 'formCard',
              title: '계정 보안',
              description: '이메일 인증 상태와 비밀번호를 관리해요.',
              fields: [
                { label: '이메일 인증', value: 'seoyeon@studio.kr · 인증 완료 (2026.11.28)' },
                { label: '비밀번호', value: '마지막 변경 2026.10.14' },
              ],
              actions: [
                { label: '비밀번호 변경', variant: 'secondary', action: 'overlay', target: 'OV-PW-MODAL' },
                { label: '이메일 인증 화면', variant: 'ghost', action: 'navigate', target: 'F1-03' },
              ],
            },
          ],
        },
      ],
    },
  ],
  overlays: [
    {
      id: 'OV-AI-MODEL',
      kind: 'drawer',
      title: '새 AI 모델 추가',
      subtitle: 'API 키는 서버에 암호화해 저장하고 화면에 다시 노출하지 않아요.',
      fields: [
        { label: '실행 방식', value: '상용 LLM API (외부 전송 시 개인정보 마스킹)' },
        { label: '제공자', value: 'OpenAI / Anthropic / Google Gemini / 로컬 Ollama' },
        { label: '모델 이름', value: 'gpt-4o-mini' },
        { label: 'API 키', value: 'sk-••••••••••••••••' },
      ],
      actions: [
        { label: '연결 테스트 후 저장', variant: 'primary', action: 'toast', target: 'OV-TOAST-AI-OK' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-PW-MODAL',
      kind: 'modal',
      title: '비밀번호 변경',
      fields: [
        { label: '현재 비밀번호', value: '••••••••' },
        { label: '새 비밀번호', value: '••••••••••••' },
        { label: '새 비밀번호 확인', value: '••••••••••••' },
      ],
      actions: [
        { label: '비밀번호 변경하기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-RESIDENT-CONFIRM',
      kind: 'confirm',
      title: '암호화 주민등록번호를 삭제할까요?',
      body: '삭제하면 다음 원천징수 인보이스 작성 시 다시 입력해야 해요. 이미 발행한 문서는 바뀌지 않아요.',
      actions: [
        { label: '삭제하기', variant: 'destructive', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '유지하기', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-MODEL-DEL',
      kind: 'confirm',
      title: '등록한 AI 모델을 삭제할까요?',
      body: '저장된 API 키가 즉시 삭제돼요. 활성 모델은 유지돼요.',
      actions: [
        { label: '모델 삭제', variant: 'destructive', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    { id: 'OV-TOAST-SAVED', kind: 'toast', tone: 'success', text: '변경사항을 저장했어요.' },
    { id: 'OV-TOAST-VERIFY', kind: 'toast', tone: 'info', text: '인증 메일을 다시 보냈어요. 받은 편지함을 확인해 주세요.' },
    { id: 'OV-TOAST-AI-OK', kind: 'toast', tone: 'success', text: 'AI 모델 연결을 확인했어요. 바로 검토에 쓸 수 있어요.' },
  ],
};

export const FLOW_2 = {
  id: 'flow-2',
  pageName: '02. 계약·착수 Flow',
  title: '계약·착수 Flow',
  description: '대시보드(데스크톱·모바일·빈 상태) · 계약서 목록 · PDF 상세/확정 · AI 검토 · 프로젝트 생성 · AI 매니저 요구서 추출',
  startScreenId: 'F2-01',
  screens: [
    {
      id: 'F2-01',
      route: '/dashboard',
      title: '대시보드',
      subtitle: '안녕하세요, 서연님. 오늘은 12월 7일 월요일이에요.',
      shell: 'freelancer',
      activeNav: 'nav-dashboard',
      width: 1440,
      height: 1120,
      headerActions: [
        { label: '계약서 올리기', variant: 'secondary', action: 'overlay', target: 'OV-CONTRACT-UPLOAD' },
        { label: '+ 새 프로젝트', variant: 'primary', action: 'overlay', target: 'OV-NEW-PROJECT' },
      ],
      blocks: [
        {
          type: 'setupBanner',
          text: '초기 설정 2/3 완료: 입금 계좌와 AI 키가 등록됐어요. 공개 프로필을 채우면 의뢰를 받을 수 있어요.',
          action: { label: '공개 프로필 채우기', action: 'navigate', target: 'F5-02' },
          dismissible: true,
        },
        {
          type: 'kpiRow',
          items: [
            { label: '진행 프로젝트', value: '3건', note: '이번 달 완료 1건', tone: 'primary', target: 'F3-01' },
            { label: '이번 주 마감', value: '2건', note: '가장 빠른 마감 D-2', tone: 'warning', target: 'F3-02A' },
            { label: '이번 달 수입', value: '4,200,000원', note: '전월 대비 +18%', tone: 'success', mono: true, target: 'F4-04' },
            { label: '미수금', value: '1,650,000원', note: '입금 예정 2건', tone: 'error', mono: true, target: 'F4-01' },
          ],
        },
        {
          type: 'twoCol',
          ratio: '7:5',
          left: [
            {
              type: 'calendar',
              monthLabel: '2026년 12월',
              controls: ['이전 달', '오늘', '다음 달', '+ 일정 추가'],
              filters: ['전체', '개인 일정', '작업 마감', '주요 일정'],
              activeFilter: '전체',
              events: [
                { day: 7, title: '시안 피드백', kind: 'task', tone: 'primary' },
                { day: 9, title: '모드 2차 마감', kind: 'task', tone: 'warning' },
                { day: 12, title: '룩북 촬영일', kind: 'milestone', tone: 'secondary' },
                { day: 15, title: '잔금 청구', kind: 'milestone', tone: 'success' },
                { day: 18, title: '세무 정리', kind: 'personal', tone: 'neutral' },
                { day: 22, title: '최종 납품', kind: 'task', tone: 'error' },
              ],
              dayClickTarget: 'OV-CAL-DRAWER',
            },
          ],
          right: [
            {
              type: 'actionQueue',
              title: '확인할 항목',
              tabs: [
                { label: '내 차례 3', active: true },
                { label: '상대방 대기 2', active: false },
              ],
              items: [
                { title: '브라이트앱 계약서 검토 결과 확인', meta: '꼭 협의 2건 · 계약서', badge: { text: '내 차례', tone: 'warning' }, target: 'F2-04' },
                { title: '모드 스튜디오 2차 시안 수정 반영 (2건 묶음)', meta: '마감 D-2 · 작업 보드', badge: { text: 'D-2', tone: 'error' }, target: 'F3-02C' },
                { title: '루나 코스메틱 잔금 인보이스 발행', meta: '1,650,000원 · 지급 단계 도래', badge: { text: '청구 가능', tone: 'primary' }, target: 'F4-02' },
              ],
            },
            {
              type: 'listCard',
              title: '진행 중 프로젝트',
              headerAction: { label: '전체 보기', variant: 'ghost', action: 'navigate', target: 'F3-01' },
              rows: [
                { title: '브라이트앱 온보딩 UI 리뉴얼', meta: '디자이너 · 완료 65% · 마감 12.23', badge: { text: '진행 중', tone: 'success' }, target: 'F3-02A' },
                { title: '모드 스튜디오 웹 리뉴얼', meta: '디자이너 · 수정 1/2회 · 마감 12.19', badge: { text: '시안 검수', tone: 'info' }, target: 'F3-02C' },
                { title: '루나 코스메틱 룩북 촬영·보정', meta: '사진가 · 컷 셀렉 대기 · 마감 12.28', badge: { text: '진행 중', tone: 'success' }, target: 'F3-02A' },
              ],
            },
            {
              type: 'listCard',
              title: '미수 인보이스',
              rows: [
                { title: 'INV-2026-041 · 모드 스튜디오 중도금', meta: '1,100,000원 · 입금 기한 12.10', badge: { text: '발행됨', tone: 'warning' }, target: 'F4-03' },
                { title: 'INV-2026-039 · 아크랩스 추가 시안', meta: '550,000원 · 기한 초과 2일', badge: { text: '지연', tone: 'error' }, target: 'F4-03' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F2-01M',
      route: '/dashboard (모바일)',
      title: '대시보드 · 모바일',
      subtitle: '안녕하세요, 서연님',
      shell: 'mobile',
      activeNav: '대시보드',
      width: 390,
      height: 844,
      blocks: [
        {
          type: 'kpiRow',
          columns: 2,
          items: [
            { label: '진행 프로젝트', value: '3건', tone: 'primary', target: 'F3-01' },
            { label: '이번 주 마감', value: '2건', tone: 'warning', target: 'F3-02A' },
            { label: '이번 달 수입', value: '420만원', tone: 'success', mono: true, target: 'F4-04' },
            { label: '미수금', value: '165만원', tone: 'error', mono: true, target: 'F4-01' },
          ],
        },
        {
          type: 'actionQueue',
          title: '지금 내 차례 (3)',
          items: [
            { title: '브라이트앱 계약서 주의 조항 2건', meta: 'AI 검토 완료', badge: { text: '확인', tone: 'warning' }, target: 'F2-04' },
            { title: '모드 스튜디오 2차 시안 마감 D-2', meta: '시안 핀 댓글 2건', badge: { text: 'D-2', tone: 'error' }, target: 'F3-02C' },
            { title: '루나 코스메틱 잔금 청구', meta: '1,650,000원', badge: { text: '청구', tone: 'primary' }, target: 'F4-02' },
          ],
        },
        {
          type: 'listCard',
          title: '오늘 일정 (12.07)',
          rows: [
            { title: '브라이트앱 시안 피드백 회의', meta: '14:00 · 화상 미팅', badge: { text: '오늘', tone: 'info' }, target: 'OV-CAL-DRAWER' },
            { title: '모드 스튜디오 2차 시안 업로드', meta: '18:00 마감', badge: { text: '작업', tone: 'warning' }, target: 'F3-02A' },
          ],
        },
      ],
    },
    {
      id: 'F2-01E',
      route: '/dashboard (빈 상태)',
      title: '대시보드 · 첫 시작 빈 상태',
      subtitle: '안녕하세요, 서연님. 첫 계약서나 프로젝트를 등록해 볼까요?',
      shell: 'freelancer',
      activeNav: 'nav-dashboard',
      width: 1440,
      height: 920,
      blocks: [
        {
          type: 'emptyState',
          title: '아직 진행 중인 프로젝트가 없어요',
          description: '계약서 PDF를 올리면 금액, 마감일, 지급 단계를 자동으로 정리하고 프로젝트까지 한 번에 만들어 드려요.',
          primaryAction: { label: '첫 계약서 PDF 올리기', action: 'overlay', target: 'OV-CONTRACT-UPLOAD' },
          secondaryAction: { label: '계약서 없이 프로젝트 만들기', action: 'overlay', target: 'OV-NEW-PROJECT' },
        },
      ],
    },
    {
      id: 'F2-02',
      route: '/contracts',
      title: '계약서 목록',
      subtitle: 'PDF 계약서를 올리고 조건 확정, AI 검토, 프로젝트 생성까지 이어서 진행해요.',
      shell: 'freelancer',
      activeNav: 'nav-contracts',
      width: 1440,
      height: 960,
      headerActions: [
        { label: '+ 계약서 PDF 올리기', variant: 'primary', action: 'overlay', target: 'OV-CONTRACT-UPLOAD' },
      ],
      blocks: [
        {
          type: 'filterBar',
          filters: ['전체 5', '검토 완료 2', '조건 확인 중 1', '프로젝트 연결됨 2'],
          active: '전체 5',
          searchPlaceholder: '계약서 이름, 거래처 검색',
        },
        {
          type: 'table',
          columns: ['계약서명', '거래처', '직군', '계약 금액', '상태', '다음 행동'],
          rows: [
            { cells: ['브라이트앱 온보딩 UI 디자인 용역 계약서 v2', '주식회사 브라이트앱', '디자이너', '4,500,000원', { badge: '검토 완료', tone: 'success' }, { button: 'AI 검토 보기', target: 'F2-04' }], rowTarget: 'F2-03' },
            { cells: ['모드 스튜디오 웹 리뉴얼 계약서 v1', '모드 스튜디오', '디자이너', '3,300,000원', { badge: '프로젝트 연결됨', tone: 'info' }, { button: '프로젝트 열기', target: 'F3-02A' }], rowTarget: 'F2-03' },
            { cells: ['루나 코스메틱 룩북 촬영 계약서 v1', '루나 코스메틱', '사진가', '2,800,000원', { badge: '조건 확인 중', tone: 'warning' }, { button: '조건 확정', target: 'F2-03' }], rowTarget: 'F2-03' },
            { cells: ['아크랩스 사내 디자인 워크숍 위탁 계약서', '아크랩스', '강사·교육', '1,800,000원', { badge: '검토 완료', tone: 'success' }, { button: '프로젝트 만들기', target: 'F2-05' }], rowTarget: 'F2-03' },
          ],
        },
      ],
    },
    {
      id: 'F2-03',
      route: '/contracts/:id',
      title: '계약서 상세 · 조건 확정',
      subtitle: '브라이트앱 온보딩 UI 디자인 용역 계약서 v2 · 왼쪽 원문과 비교하며 핵심 조건을 확정해요.',
      shell: 'freelancer',
      activeNav: 'nav-contracts',
      width: 1440,
      height: 1080,
      headerActions: [
        { label: '새 버전 업로드', variant: 'secondary', action: 'overlay', target: 'OV-CONTRACT-VER' },
        { label: 'AI 검토 보기', variant: 'secondary', action: 'navigate', target: 'F2-04' },
        { label: '이 계약서로 프로젝트 만들기', variant: 'primary', action: 'navigate', target: 'F2-05' },
      ],
      blocks: [
        {
          type: 'pdfSplit',
          pdfTitle: 'brightapp_onboarding_contract_v2.pdf (6페이지)',
          highlights: [
            { page: 'p.2 제4조', text: '총 용역 대금은 금 사백오십만원정(₩4,500,000, 부가세 별도)으로 한다.' },
            { page: 'p.3 제6조', text: '수정 요청은 최종 시안 확정 전 무제한으로 지원한다. (주의 조항)' },
            { page: 'p.4 제8조', text: '선금 50% 계약 체결 후 5영업일 이내, 잔금 50% 검수 완료 후 30일 이내 지급.' },
          ],
          extractionStatus: { badge: '텍스트 추출 완료 (OCR 불필요)', tone: 'success' },
          formFields: [
            { label: '거래처', value: '주식회사 브라이트앱' },
            { label: '이 계약서의 직군', value: '디자이너' },
            { label: '계약 총액', value: '4,500,000원 (부가세 별도)' },
            { label: '계약 기간', value: '2026.12.01 ~ 2026.12.23' },
            { label: '포함 수정 횟수', value: '2회로 협의 예정 (원문: 무제한)' },
            { label: '지급 단계', value: '선금 50% (2,250,000원) · 잔금 50% (2,250,000원)' },
          ],
          primaryAction: { label: '계약 조건 확정 저장', action: 'toast', target: 'OV-TOAST-SAVED' },
        },
      ],
    },
    {
      id: 'F2-04',
      route: '/contracts/:id/analysis',
      title: '계약서 AI 검토',
      subtitle: '브라이트앱 온보딩 UI 디자인 용역 계약서 v2 · 원문 근거와 함께 주의할 조항을 정리했어요.',
      shell: 'freelancer',
      activeNav: 'nav-contracts',
      width: 1440,
      height: 1080,
      headerActions: [
        { label: '계약서 원문 보기', variant: 'secondary', action: 'navigate', target: 'F2-03' },
        { label: '선택 조항 수정 요청 문구 만들기', variant: 'primary', action: 'overlay', target: 'OV-AI-REVISION' },
      ],
      blocks: [
        {
          type: 'kpiRow',
          items: [
            { label: '꼭 협의할 조항', value: '2건', note: '수정 횟수 · 검수 기한', tone: 'error' },
            { label: '확인 필요', value: '3건', note: '저작권 · 지연이자 · 자료 기한', tone: 'warning' },
            { label: '확인됨', value: '7건', note: '대금 · 일정 · 비밀유지', tone: 'success' },
          ],
        },
        {
          type: 'filterBar',
          filters: ['전체 12', '꼭 협의 2', '확인 필요 3', '확인됨 7'],
          active: '전체 12',
          searchPlaceholder: '조항 키워드 검색',
        },
        {
          type: 'listCard',
          title: '조항별 검토 결과 (체크해 수정 요청 문구에 담기)',
          rows: [
            { checked: true, title: '제6조 수정 횟수: "최종 확정 전 무제한 수정"', meta: '원문 p.3 · 범위 제한 없이 수정이 반복될 수 있어요. "시안 확정 전 2회 포함, 초과 시 건당 별도 견적"을 권해요.', badge: { text: '꼭 협의', tone: 'error' } },
            { checked: true, title: '제8조 잔금 지급 기한: "검수 완료 후 30일 이내"', meta: '원문 p.4 · 검수 자동 승인 기한이 없어요. "납품 후 5영업일 이내 회신 없으면 승인 간주, 승인 후 7영업일 내 지급"을 권해요.', badge: { text: '꼭 협의', tone: 'error' } },
            { checked: false, title: '제10조 지식재산권 이전 시점', meta: '원문 p.5 · 대금 완납 시점으로 이전 조건을 명시하면 안전해요.', badge: { text: '확인 필요', tone: 'warning' } },
            { checked: false, title: '제4조 용역 대금 및 부가세 별도 표기', meta: '원문 p.2 · 금액과 세금 기준이 명확해요.', badge: { text: '확인됨', tone: 'success' } },
          ],
        },
      ],
    },
    {
      id: 'F2-05',
      route: '/contracts/:id/project',
      title: '계약서로 프로젝트 생성',
      subtitle: '확정한 계약 조건을 바탕으로 지급 단계와 추천 작업 초안을 바로 만들어요.',
      shell: 'freelancer',
      activeNav: 'nav-contracts',
      width: 1440,
      height: 1040,
      headerActions: [
        { label: '계약서로 돌아가기', variant: 'secondary', action: 'navigate', target: 'F2-03' },
        { label: '프로젝트 만들고 시작하기', variant: 'primary', action: 'navigate', target: 'F3-02A' },
      ],
      blocks: [
        {
          type: 'twoCol',
          left: [
            {
              type: 'formCard',
              title: '프로젝트 기본 정보',
              fields: [
                { label: '프로젝트명', value: '브라이트앱 온보딩 UI 리뉴얼' },
                { label: '거래처', value: '주식회사 브라이트앱' },
                { label: '직군', value: '디자이너' },
                { label: '계약 금액', value: '4,500,000원' },
                { label: '기간', value: '2026.12.01 ~ 2026.12.23' },
              ],
            },
            {
              type: 'presetCard',
              title: '지급 조건 프리셋',
              presets: ['50 : 50 (선금·잔금)', '30 : 30 : 40 (선·중·잔)', '100% (완료 일시불)'],
              active: '50 : 50 (선금·잔금)',
              items: [
                { label: '1차 선금 (50%)', amount: '2,250,000원', due: '2026.12.05' },
                { label: '2차 잔금 (50%)', amount: '2,250,000원', due: '2026.12.26' },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '추천 작업 초안 (수정·삭제 가능)',
              description: '선행 작업을 연결해 두면 마감일을 바꿀 때 후속 일정도 함께 이동해요.',
              headerAction: { label: 'AI 매니저로 요구서 추가 추출', variant: 'secondary', action: 'overlay', target: 'OV-AI-MANAGER' },
              rows: [
                { title: '1. 온보딩 5단계 와이어프레임 설계', meta: '마감 12.10 · 초안 단계', badge: { text: '할 일', tone: 'neutral' } },
                { title: '2. 디자인 시스템 컬러·타이포 확정', meta: '선행: 1번 · 마감 12.14', badge: { text: '선행 연결', tone: 'info' } },
                { title: '3. 1차 UI 시안 공유 및 핀 피드백 수집', meta: '선행: 2번 · 마감 12.18', badge: { text: '선행 연결', tone: 'info' } },
                { title: '4. 최종 시안 및 피그마 원본 납품', meta: '선행: 3번 · 마감 12.23', badge: { text: '납품', tone: 'primary' } },
              ],
            },
          ],
        },
      ],
    },
  ],
  overlays: [
    {
      id: 'OV-MY-TURN',
      kind: 'popover',
      title: '내 차례 통합 할 일 (3)',
      subtitle: '대시보드 확인할 항목과 숫자가 100% 일치해요.',
      items: [
        { title: '브라이트앱 계약서 검토 결과 확인', meta: '꼭 협의 2건', target: 'F2-04' },
        { title: '모드 스튜디오 2차 시안 수정 반영 (2건 묶음)', meta: '마감 D-2', target: 'F3-02C' },
        { title: '루나 코스메틱 잔금 인보이스 발행', meta: '1,650,000원', target: 'F4-02' },
      ],
      actions: [{ label: '대시보드에서 모두 보기', variant: 'secondary', action: 'navigate', target: 'F2-01' }],
    },
    {
      id: 'OV-CAL-DRAWER',
      kind: 'drawer',
      title: '2026.12.09 (수) 일정',
      subtitle: '개인 일정, 작업 마감, 주요 일정을 한 번에 보고 바로 추가해요.',
      items: [
        { title: '모드 스튜디오 2차 시안 마감', meta: '작업 마감 · 모드 스튜디오 웹 리뉴얼', badge: '작업 마감' },
        { title: '클라이언트 중간 피드백 콜', meta: '15:00 · 개인 일정', badge: '개인' },
      ],
      fields: [
        { label: '새 일정 제목', value: '', placeholder: '예: 루나 룩북 촬영 장소 사전 답사' },
        { label: '분류', value: '개인 일정 / 주요 일정' },
        { label: '시간', value: '14:00 ~ 15:00' },
      ],
      actions: [
        { label: '일정 저장', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-CONTRACT-UPLOAD',
      kind: 'modal',
      title: '계약서 PDF 올리기',
      fields: [
        { label: 'PDF 파일', value: 'brightapp_onboarding_contract_v2.pdf (1.4 MB · 업로드 100%)' },
        { label: '이 계약서의 직군', value: '디자이너' },
        { label: '연결할 프로젝트 (선택)', value: '아직 없음 (검토 후 생성)' },
      ],
      actions: [
        { label: '올리고 조건 추출 시작', variant: 'primary', action: 'navigate', target: 'F2-03' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-CONTRACT-VER',
      kind: 'modal',
      title: '계약서 새 버전 올리기',
      fields: [
        { label: '현재 버전', value: 'v2 (2026.12.05)' },
        { label: '새 PDF 파일', value: 'brightapp_onboarding_contract_v3_final.pdf' },
        { label: '변경 메모', value: '수정 횟수 2회 명시, 잔금 지급 7영업일 반영' },
      ],
      actions: [
        { label: 'v3 올리기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-AI-REVISION',
      kind: 'modal',
      title: '클라이언트 수정 요청 문구 (2개 조항)',
      body: '안녕하세요, 브라이트앱 담당자님. 전달해 주신 계약서 잘 확인했습니다. 원활한 진행을 위해 두 가지 조항만 조율 부탁드립니다.\n\n1) 제6조 수정 횟수: 시안 확정 전 2회 포함, 이후 추가 수정은 범위 협의 후 별도 견적으로 진행하면 좋겠습니다.\n2) 제8조 잔금 지급: 납품 후 5영업일 내 회신이 없으면 승인된 것으로 보고, 승인 후 7영업일 이내 입금으로 맞춰 주시면 감사하겠습니다.',
      actions: [
        { label: '문구 복사하기', variant: 'primary', action: 'toast', target: 'OV-TOAST-COPIED' },
      ],
    },
    {
      id: 'OV-AI-MANAGER',
      kind: 'floatingChat',
      title: 'AI 매니저',
      subtitle: '요구서나 카톡 대화를 올리면 작업과 마감일을 바로 뽑아드려요.',
      projectSelect: '브라이트앱 온보딩 UI 리뉴얼',
      attachment: '요구사항_정리_카톡대화.txt · 브라이트앱_기획서.pdf',
      checklist: [
        { checked: true, title: '소셜 로그인 3종(카카오·애플·구글) 버튼 시안', due: '12.12' },
        { checked: true, title: '온보딩 권한 안내 바텀시트 2안 제작', due: '12.15' },
        { checked: true, title: '개발팀 전달용 Figma 토큰 가이드 정리', due: '12.21' },
      ],
      actions: [
        { label: '선택한 3건 칸반·달력에 일괄 등록', variant: 'primary', action: 'navigate', target: 'F3-02A' },
        { label: '텍스트로 복사', variant: 'secondary', action: 'toast', target: 'OV-TOAST-COPIED' },
      ],
    },
    { id: 'OV-TOAST-COPIED', kind: 'toast', tone: 'success', text: '클립보드에 복사했어요.' },
  ],
};
