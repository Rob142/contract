// Flow 4 (정산) & Flow 5 (성장·매칭 + 클라이언트 6개 화면 + 공개 포트폴리오 단독 페이지)

export const FLOW_4 = {
  id: 'flow-4',
  pageName: '04. 정산 Flow',
  title: '정산 Flow',
  description: '인보이스 목록 · 인보이스 작성/수정 · 인보이스 상세(발행·PDF·부분 입금·입금확인서·취소/재발행) · 서류·정산',
  startScreenId: 'F4-01',
  screens: [
    {
      id: 'F4-01',
      route: '/invoices',
      title: '인보이스 목록',
      subtitle: '발행한 청구서와 입금 현황을 한눈에 보고, 새 인보이스를 바로 작성해요.',
      shell: 'freelancer',
      activeNav: 'nav-invoices',
      width: 1440,
      height: 1020,
      headerActions: [
        { label: '+ 새 인보이스 작성', variant: 'primary', action: 'navigate', target: 'F4-02' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: [
            { label: '인보이스', active: true, target: 'F4-01' },
            { label: '서류·정산', active: false, target: 'F4-04' },
          ],
        },
        {
          type: 'kpiRow',
          items: [
            { label: '12월 입금 완료', value: '4,200,000원', note: '3건 완납', tone: 'success', mono: true },
            { label: '미수금 (청구 중)', value: '1,650,000원', note: '2건 대기', tone: 'warning', mono: true },
            { label: '청구 가능 단계', value: '2,250,000원', note: '브라이트앱 잔금', tone: 'primary', mono: true, target: 'F4-02' },
            { label: '기한 초과', value: '550,000원', note: '아크랩스 D+2', tone: 'error', mono: true, target: 'F4-03' },
          ],
        },
        {
          type: 'filterBar',
          filters: ['전체 6', '초안 1', '발행됨 2', '부분 입금 1', '입금 완료 2'],
          active: '전체 6',
          searchPlaceholder: '인보이스 번호, 거래처, 프로젝트 검색 (2026년 12월)',
        },
        {
          type: 'table',
          columns: ['문서 번호', '거래처 · 프로젝트', '청구 금액 (세후)', '입금 기한', '상태', '작업'],
          rows: [
            { cells: ['INV-2026-041', '모드 스튜디오 · 웹 리뉴얼 중도금', '1,100,000원', '2026.12.10', { badge: '부분 입금', tone: 'info' }, { button: '상세 보기', target: 'F4-03' }], rowTarget: 'F4-03' },
            { cells: ['INV-2026-040', '브라이트앱 · 온보딩 UI 1차 선금', '2,250,000원', '2026.12.05', { badge: '입금 완료', tone: 'success' }, { button: '입금확인서', target: 'OV-RECEIPT-PREVIEW' }], rowTarget: 'F4-03' },
            { cells: ['INV-2026-039', '아크랩스 · 추가 시안 정산', '550,000원', '2026.12.05', { badge: '기한 초과', tone: 'error' }, { button: '안내 복사', target: 'OV-TOAST-COPIED' }], rowTarget: 'F4-03' },
            { cells: ['INV-2026-042 (초안)', '루나 코스메틱 · 룩북 촬영 잔금', '1,650,000원', '2026.12.28', { badge: '초안', tone: 'neutral' }, { button: '계속 작성', target: 'F4-02' }], rowTarget: 'F4-02' },
          ],
        },
      ],
    },
    {
      id: 'F4-02',
      route: '/invoices/new',
      title: '인보이스 작성 · 수정',
      subtitle: '계약 지급 단계와 계약된 청구 항목을 한 번의 클릭으로 담고, 세금을 자동 계산해요.',
      shell: 'freelancer',
      activeNav: 'nav-invoices',
      width: 1440,
      height: 1100,
      headerActions: [
        { label: '초안 저장', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '저장하고 미리보기', variant: 'primary', action: 'navigate', target: 'F4-03' },
      ],
      blocks: [
        {
          type: 'twoCol',
          ratio: '7:5',
          left: [
            {
              type: 'quickAddBar',
              title: '계약 지급 단계 · 계약된 청구 항목 원클릭 추가',
              chips: [
                '+ 브라이트앱 2차 잔금 (2,250,000원)',
                '+ 루나 룩북 초과 컷 3컷 (90,000원)',
                '+ 다크모드 추가 시안 합의 (750,000원)',
              ],
            },
            {
              type: 'formCard',
              title: '청구 항목 및 세금 계산',
              fields: [
                { label: '거래처 · 프로젝트', value: '주식회사 브라이트앱 · 브라이트앱 온보딩 UI 리뉴얼' },
                { label: '입금 기한', value: '2026.12.26' },
                { label: '항목 1', value: '온보딩 UI 리뉴얼 2차 잔금 (50%) · 2,250,000원' },
                { label: '항목 2', value: '다크모드 온보딩 5화면 추가 제작 · 750,000원' },
                { label: '세금 방식', value: '부가세 10% 별도 (+300,000원) / 프리랜서 원천징수 3.3% 전환 가능' },
                { label: '최종 청구 합계', value: '3,300,000원 (공급가 3,000,000원 + 부가세 300,000원)' },
              ],
            },
          ],
          right: [
            {
              type: 'invoiceDoc',
              docNumber: 'INV-2026-043 (작성 중)',
              issuer: '김서연 스튜디오 (214-88-01924)',
              receiver: '주식회사 브라이트앱 (박민수 PM)',
              bank: '신한은행 110-482-901234 · 예금주 김서연',
              subtotal: '3,000,000원',
              tax: '300,000원 (부가세 10%)',
              total: '3,300,000원',
            },
          ],
        },
      ],
    },
    {
      id: 'F4-03',
      route: '/invoices/:id',
      title: '인보이스 상세',
      subtitle: 'INV-2026-041 · 발행한 문서는 위변조 방지를 위해 수정할 수 없고, 필요 시 취소 후 재발행해요.',
      shell: 'freelancer',
      activeNav: 'nav-invoices',
      width: 1440,
      height: 1120,
      headerActions: [
        { label: '청구 안내 메시지 복사', variant: 'secondary', action: 'toast', target: 'OV-TOAST-COPIED' },
        { label: 'PDF 내려받기', variant: 'secondary', action: 'toast', target: 'OV-TOAST-DOWNLOAD' },
        { label: '부분 입금 기록', variant: 'primary', action: 'overlay', target: 'OV-PARTIAL-PAY' },
        { label: '취소 후 재발행', variant: 'destructive', action: 'overlay', target: 'OV-CANCEL-INVOICE' },
      ],
      blocks: [
        {
          type: 'setupBanner',
          text: '완납 시 이 프로젝트의 정산 내역과 검증 포트폴리오 초안으로 바로 이어져요.',
          action: { label: '포트폴리오 초안 보기', action: 'navigate', target: 'F5-01' },
        },
        {
          type: 'twoCol',
          ratio: '7:5',
          left: [
            {
              type: 'invoiceDoc',
              docNumber: 'INV-2026-041 · 발행 완료',
              issuer: '김서연 스튜디오 (214-88-01924)',
              receiver: '모드 스튜디오 (정다현 대표)',
              bank: '신한은행 110-482-901234 · 예금주 김서연',
              subtotal: '1,000,000원',
              tax: '100,000원 (부가세 10%)',
              total: '1,100,000원',
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '입금 기록 (부분 입금 600,000원 / 잔액 500,000원)',
              headerAction: { label: '+ 입금 기록', variant: 'primary', action: 'overlay', target: 'OV-PARTIAL-PAY' },
              rows: [
                {
                  title: '1차 부분 입금 · 600,000원',
                  meta: '2026.12.06 · 신한은행 계좌 입금 확인',
                  badge: { text: '확인됨', tone: 'success' },
                  actions: [
                    { label: '입금확인서 PDF', action: 'overlay', target: 'OV-RECEIPT-PREVIEW' },
                    { label: '입금 취소', action: 'toast', target: 'OV-TOAST-SAVED' },
                  ],
                },
              ],
            },
            {
              type: 'statusCard',
              badge: { text: '발행 인보이스 보호', tone: 'info' },
              title: '문서 발행 및 재발행 규칙',
              body: '이미 발행한 인보이스는 금액과 항목을 직접 고칠 수 없어요. 금액 변경이 필요하면 취소 후 새 번호로 재발행하세요.',
              actions: [
                { label: '서류·정산으로 이동', variant: 'secondary', action: 'navigate', target: 'F4-04' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F4-04',
      route: '/settlement',
      title: '서류·정산',
      subtitle: '기간별 수입 추이, 대금 지급 예정일, 세무 신고용 증빙 자료를 한 번에 내려받아요.',
      shell: 'freelancer',
      activeNav: 'nav-invoices',
      width: 1440,
      height: 1120,
      headerActions: [
        { label: '조회 기간: 2026년 하반기', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '정산 내역 CSV 내보내기', variant: 'primary', action: 'toast', target: 'OV-TOAST-DOWNLOAD' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: [
            { label: '인보이스', active: false, target: 'F4-01' },
            { label: '서류·정산', active: true, target: 'F4-04' },
          ],
        },
        {
          type: 'twoCol',
          ratio: '7:5',
          left: [
            {
              type: 'barChart',
              title: '월별 입금 수입 (2026.07 ~ 2026.12)',
              bars: [
                { label: '7월', amount: '3,100,000원', pct: 58 },
                { label: '8월', amount: '4,800,000원', pct: 88 },
                { label: '9월', amount: '3,600,000원', pct: 66 },
                { label: '10월', amount: '5,400,000원', pct: 100 },
                { label: '11월', amount: '3,550,000원', pct: 65 },
                { label: '12월', amount: '4,200,000원', pct: 78 },
              ],
            },
            {
              type: 'table',
              columns: ['증빙 서류', '거래처', '발행일', '금액', '내려받기'],
              rows: [
                { cells: ['입금확인서 · INV-2026-040', '주식회사 브라이트앱', '2026.12.05', '2,250,000원', { button: 'PDF', target: 'OV-RECEIPT-PREVIEW' }] },
                { cells: ['원천징수 정산서 · 11월분', '아크랩스', '2026.11.30', '5,200,000원', { button: 'PDF', target: 'OV-TOAST-DOWNLOAD' }] },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '대금 지급 예정일 (직군 필터: 전체)',
              rows: [
                { title: '12.10 · 모드 스튜디오 잔액', meta: '디자이너 · 500,000원', badge: { text: 'D-3', tone: 'warning' }, target: 'F4-03' },
                { title: '12.26 · 브라이트앱 2차 잔금', meta: '디자이너 · 2,250,000원', badge: { text: '예정', tone: 'info' }, target: 'F4-02' },
                { title: '12.28 · 루나 코스메틱 촬영 잔금', meta: '사진가 · 1,650,000원', badge: { text: '예정', tone: 'info' }, target: 'F4-02' },
              ],
            },
          ],
        },
      ],
    },
  ],
  overlays: [
    {
      id: 'OV-PARTIAL-PAY',
      kind: 'modal',
      title: '부분 입금 기록',
      fields: [
        { label: '미수 잔액', value: '500,000원' },
        { label: '이번 입금액', value: '500,000원' },
        { label: '입금일', value: '2026.12.07' },
        { label: '메모', value: '모드 스튜디오 잔액 계좌이체 확인' },
      ],
      actions: [
        { label: '입금 기록하고 확인서 생성', variant: 'primary', action: 'overlay', target: 'OV-RECEIPT-PREVIEW' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-RECEIPT-PREVIEW',
      kind: 'modal',
      title: '입금확인서 PDF 미리보기',
      body: '발행자: 김서연 스튜디오 (214-88-01924)\n수신처: 주식회사 브라이트앱\n문서번호: RCP-2026-040\n입금 완료 금액: 2,250,000원 (2026.12.05 확인)',
      actions: [
        { label: 'PDF 내려받기', variant: 'primary', action: 'toast', target: 'OV-TOAST-DOWNLOAD' },
      ],
    },
    {
      id: 'OV-CANCEL-INVOICE',
      kind: 'confirm',
      title: 'INV-2026-041을 취소하고 새 인보이스를 만들까요?',
      body: '발행한 인보이스는 수정할 수 없어 취소 기록을 남긴 뒤 새 번호로 재발행해요.',
      actions: [
        { label: '취소 후 재발행 작성', variant: 'destructive', action: 'navigate', target: 'F4-02' },
        { label: '유지하기', variant: 'secondary', action: 'close' },
      ],
    },
  ],
};

export const FLOW_5 = {
  id: 'flow-5',
  pageName: '05. 성장·매칭 Flow',
  title: '성장·매칭 Flow (프리랜서 성장 + 클라이언트 6개 화면 + 공개 페이지)',
  description: '검증 포트폴리오 · 공개 프로필 · 받은 의뢰 · 공개 단독 페이지 · 클라이언트 공간/전문가 찾기/의뢰·견적/대시보드/프로젝트 상세/팀·초대',
  startScreenId: 'F5-01',
  screens: [
    {
      id: 'F5-01',
      route: '/portfolio',
      title: '검증 포트폴리오',
      subtitle: '완료된 프로젝트에서 초안을 만들어요. 카드마다 업로드한 사진 5장 이상을 골라야 공개할 수 있어요.',
      shell: 'freelancer',
      activeNav: 'nav-portfolio',
      width: 1440,
      height: 1060,
      headerActions: [
        { label: '완료 프로젝트에서 초안 자동 생성', variant: 'primary', action: 'overlay', target: 'OV-PORTFOLIO-DRAWER' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: [
            { label: '검증 포트폴리오', active: true, target: 'F5-01' },
            { label: '공개 프로필', active: false, target: 'F5-02' },
          ],
        },
        {
          type: 'cardGrid',
          columns: 3,
          cards: [
            {
              title: '아크랩스 디자인 시스템 구축',
              client: '아크랩스 (고객명 공개 동의)',
              jobBadge: '고객 확인',
              statusBadge: { text: '전체 공개', tone: 'success' },
              photoCount: 5,
              progress: 100,
              amount: '2026.10 ~ 2026.11',
              due: '조회 128',
              footerAction: { label: '편집 · 공개 설정', target: 'OV-PORTFOLIO-DRAWER' },
              secondaryAction: { label: '공개 페이지 보기', target: 'F5-04' },
            },
            {
              title: '핀테크 모바일 결제 흐름 개선',
              client: '비공개 거래처',
              jobBadge: '기록 연결',
              statusBadge: { text: '링크 공개', tone: 'info' },
              photoCount: 6,
              progress: 100,
              amount: '2026.08 ~ 2026.09',
              due: '조회 64',
              footerAction: { label: '편집 · 공개 설정', target: 'OV-PORTFOLIO-DRAWER' },
            },
            {
              title: '모드 스튜디오 웹 리뉴얼 (초안)',
              client: '모드 스튜디오',
              jobBadge: '초안 준비',
              statusBadge: { text: '비공개', tone: 'neutral' },
              photoCount: 3,
              progress: 80,
              amount: '진행 중 자동 연동',
              due: '동의 대기',
              footerAction: { label: '사진 2장 더 필요', target: 'OV-PORTFOLIO-PHOTOS-REQUIRED' },
            },
          ],
        },
      ],
    },
    {
      id: 'F5-02',
      route: '/client-profile',
      title: '공개 프로필',
      subtitle: '클라이언트가 전문가 찾기에서 확인하는 전문 서비스, 가격 기준, 착수 가능일을 관리해요.',
      shell: 'freelancer',
      activeNav: 'nav-portfolio',
      width: 1440,
      height: 1060,
      headerActions: [
        { label: '+ 외부 작업물 추가', variant: 'secondary', action: 'overlay', target: 'OV-EXTERNAL-WORK' },
        { label: '프로필 저장', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: [
            { label: '검증 포트폴리오', active: false, target: 'F5-01' },
            { label: '공개 프로필', active: true, target: 'F5-02' },
          ],
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'formCard',
              title: '서비스 · 가격 · 범위 안내',
              fields: [
                { label: '전문 서비스 한 줄 소개', value: 'B2B SaaS·모바일 앱 온보딩과 디자인 시스템을 설계하는 시니어 프로덕트 디자이너' },
                { label: '가격 방식 · 시작 금액', value: '프로젝트 단위 · 3,000,000원부터' },
                { label: '포함 범위', value: '핵심 화면 UI 시안, Figma 컴포넌트 라이브러리, 개발자 핸드오프' },
                { label: '제외 범위', value: '프론트엔드 퍼블리싱, 3D 모션 영상, 상용 폰트 구매' },
                { label: '기본 수정 횟수 · 착수 가능일', value: '시안 확정 전 2회 포함 · 2026.12.26부터 착수 가능' },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '외부 작업물 (동의 확인 완료)',
              headerAction: { label: '+ 외부 작업물', variant: 'secondary', action: 'overlay', target: 'OV-EXTERNAL-WORK' },
              rows: [
                { title: '노션 스타일 SaaS 대시보드 개편', meta: 'behance.net/seoyeon-studio · 외부 링크 공개 동의됨', badge: { text: '외부 작업', tone: 'neutral' } },
                { title: '커머스 결제 전환율 개선 케이스 스터디', meta: 'linkedin.com/in/seoyeon-kim · 공개 중', badge: { text: '외부 작업', tone: 'neutral' } },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F5-03',
      route: '/client-requests',
      title: '받은 의뢰',
      subtitle: '클라이언트가 직접 보낸 지정 의뢰를 확인하고, 협의 대화와 견적 버전을 발행해요.',
      shell: 'freelancer',
      activeNav: 'nav-requests',
      width: 1440,
      height: 1040,
      headerActions: [
        { label: '+ 새 견적 버전 발행', variant: 'primary', action: 'overlay', target: 'OV-QUOTE-ISSUE' },
      ],
      blocks: [
        {
          type: 'twoCol',
          ratio: '5:7',
          left: [
            {
              type: 'listCard',
              title: '받은 지정 의뢰 (2)',
              rows: [
                { title: '모드 스튜디오 · 모바일 앱 v2 디자인 의뢰', meta: '예산 최대 4,000,000원 · 희망 마감 2027.01.20', badge: { text: '견적 협의 중', tone: 'warning' } },
                { title: '그린테이블 · 브랜드 웹 리뉴얼 의뢰', meta: '예산 최대 3,200,000원 · 희망 마감 2027.01.30', badge: { text: '새 의뢰', tone: 'primary' } },
              ],
            },
          ],
          right: [
            {
              type: 'statusCard',
              badge: { text: '견적 v2 발행됨', tone: 'info' },
              title: '모드 스튜디오 · 모바일 앱 v2 디자인 의뢰',
              body: '요구사항: iOS/Android 온보딩 6화면 + 홈 대시보드 + 디자인 토큰 정리. 클라이언트가 v1 검토 후 다크모드 제외·일정 단축으로 v2를 요청했어요.',
              meta: [
                { k: '견적 v1 (12.05)', v: '4,200,000원 · 4주 (다크모드 포함)' },
                { k: '견적 v2 (12.07 · 최신)', v: '3,600,000원 · 3주 (라이트 모드 집중)' },
              ],
              actions: [
                { label: '견적 v3 발행', variant: 'primary', action: 'overlay', target: 'OV-QUOTE-ISSUE' },
                { label: '클라이언트 수락 화면 보기', variant: 'secondary', action: 'navigate', target: 'F5-07' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F5-04',
      route: '/p/:slug',
      title: '공개 포트폴리오 단독 페이지 (비로그인)',
      subtitle: '링크 하나로 누구에게나 공유하는 검증 완료 포트폴리오 페이지예요.',
      shell: 'public',
      width: 1440,
      height: 1020,
      headerActions: [
        { label: '링크 복사', variant: 'secondary', action: 'toast', target: 'OV-TOAST-COPIED' },
        { label: '이 전문가에게 지정 의뢰하기', variant: 'primary', action: 'overlay', target: 'OV-DIRECT-REQUEST' },
      ],
      blocks: [
        {
          type: 'publicPortfolio',
          freelancer: '김서연 · 프로덕트 디자이너',
          badges: ['고객 확인 이력', '실제 프로젝트 기록 연결'],
          projectTitle: '아크랩스 디자인 시스템 구축',
          period: '2026.10.01 ~ 2026.11.29 (9주 · 정시 납품)',
          summary: '12개 핵심 컴포넌트와 라이트/다크 컬러 토큰을 Figma 변수와 코드 토큰으로 통일해, 신규 화면 제작 속도를 2배 높였어요.',
          photos: [
            '01_컴포넌트_전체.png',
            '02_색상_토큰.png',
            '03_타이포그래피.png',
            '04_모바일_화면.png',
            '05_대시보드_적용.png',
          ],
          deliverables: ['Figma 디자인 시스템 라이브러리', '컬러·타이포 토큰 문서', '개발자 핸드오프 가이드 PDF'],
          clientQuote: '"일정 공유가 명확하고 피드백 반영이 빨라 내부 개발팀과 마찰 없이 도입할 수 있었습니다." — 익명 클라이언트 (아크랩스 제품팀)',
        },
      ],
    },
    {
      id: 'F5-05',
      route: '/client',
      title: '클라이언트 공간 선택 · 생성',
      subtitle: '소속 팀이나 회사별 작업 공간을 고르거나 새로 만들어요.',
      shell: 'client',
      activeNav: 'cnav-spaces',
      width: 1440,
      height: 920,
      headerActions: [
        { label: '+ 새 클라이언트 공간 만들기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
      ],
      blocks: [
        {
          type: 'cardGrid',
          columns: 3,
          cards: [
            {
              title: '모드 스튜디오',
              client: '팀원 4명 · 진행 프로젝트 2건',
              jobBadge: '관리자',
              statusBadge: { text: '현재 공간', tone: 'success' },
              progress: 100,
              amount: '이번 달 진행 중',
              due: '의뢰 2건',
              footerAction: { label: '이 공간으로 들어가기', target: 'F5-08' },
            },
            {
              title: '주식회사 브라이트앱',
              client: '팀원 3명 · 진행 프로젝트 1건',
              jobBadge: '프로젝트 담당',
              statusBadge: { text: '활성', tone: 'info' },
              progress: 100,
              amount: '온보딩 UI 진행',
              due: '검수 대기 1건',
              footerAction: { label: '이 공간으로 들어가기', target: 'F5-08' },
            },
          ],
        },
      ],
    },
    {
      id: 'F5-06',
      route: '/client/experts',
      title: '전문가 찾기 (클라이언트)',
      subtitle: '실제 완료 기록과 고객 확인 배지를 바탕으로 검증된 프리랜서에게 바로 지정 의뢰를 보내요.',
      shell: 'client',
      activeNav: 'cnav-experts',
      width: 1440,
      height: 1060,
      blocks: [
        {
          type: 'filterBar',
          filters: ['전체 분야', '디자이너', '개발자', '영상', '사진가', '강사·교육', '통역', '컨설팅'],
          active: '디자이너',
          searchPlaceholder: '키워드 · 최대 예산(예: 400만원) · 희망 마감일 필터',
        },
        {
          type: 'cardGrid',
          columns: 3,
          cards: [
            {
              title: '김서연 · 프로덕트 디자이너',
              client: '고객 확인 포트폴리오 4건 · 정시 납품 100%',
              jobBadge: '고객 확인',
              statusBadge: { text: '12.26 착수 가능', tone: 'success' },
              progress: 100,
              amount: '3,000,000원~',
              due: '수정 2회 포함',
              footerAction: { label: '상세 · 지정 의뢰 보내기', target: 'OV-DIRECT-REQUEST' },
              secondaryAction: { label: '공개 포트폴리오', target: 'F5-04' },
            },
            {
              title: '이준호 · 풀스택 웹·앱 개발자',
              client: '고객 확인 포트폴리오 6건 · React/FastAPI',
              jobBadge: '기록 연결',
              statusBadge: { text: '즉시 착수 가능', tone: 'success' },
              progress: 100,
              amount: '4,500,000원~',
              due: '테스트 빌드 포함',
              footerAction: { label: '상세 · 지정 의뢰 보내기', target: 'OV-DIRECT-REQUEST' },
            },
            {
              title: '최민지 · 룩북·제품 사진가',
              client: '고객 확인 포트폴리오 5건 · 컷 셀렉 보드 지원',
              jobBadge: '고객 확인',
              statusBadge: { text: '12.18 착수 가능', tone: 'info' },
              progress: 100,
              amount: '1,800,000원~',
              due: '기본 20컷 포함',
              footerAction: { label: '상세 · 지정 의뢰 보내기', target: 'OV-DIRECT-REQUEST' },
            },
          ],
        },
      ],
    },
    {
      id: 'F5-07',
      route: '/client/inquiries',
      title: '의뢰 · 견적 관리 (클라이언트)',
      subtitle: '보낸 지정 의뢰의 협의 대화와 견적 버전을 비교하고, 확정 시 프로젝트를 바로 열어요.',
      shell: 'client',
      activeNav: 'cnav-inquiries',
      width: 1440,
      height: 1040,
      headerActions: [
        { label: '다른 전문가 찾기', variant: 'secondary', action: 'navigate', target: 'F5-06' },
      ],
      blocks: [
        {
          type: 'twoCol',
          ratio: '5:7',
          left: [
            {
              type: 'listCard',
              title: '보낸 의뢰 목록 (2)',
              rows: [
                { title: '김서연 · 모바일 앱 v2 디자인 의뢰', meta: '견적 v2 도착 · 3,600,000원 · 3주', badge: { text: '수락 대기', tone: 'warning' } },
                { title: '최민지 · 신제품 룩북 촬영 의뢰', meta: '협의 중 · 12.06 발송', badge: { text: '답변 대기', tone: 'neutral' } },
              ],
            },
          ],
          right: [
            {
              type: 'compareCards',
              beforeTitle: '견적 v1 (12.05)',
              beforeItems: [
                { k: '금액', v: '4,200,000원 (부가세 별도)' },
                { k: '기간', v: '4주 (다크모드 포함)' },
                { k: '지급 조건', v: '선금 50% · 잔금 50%' },
              ],
              afterTitle: '견적 v2 (12.07 · 최신 제안)',
              afterItems: [
                { k: '금액', v: '3,600,000원 (부가세 별도)' },
                { k: '기간', v: '3주 (라이트 모드 집중)' },
                { k: '지급 조건', v: '선금 50% · 잔금 50%' },
              ],
              primaryAction: { label: '계약 확정 · 프로젝트 만들기', action: 'overlay', target: 'OV-ACCEPT-QUOTE' },
            },
          ],
        },
      ],
    },
    {
      id: 'F5-08',
      route: '/client/dashboard',
      title: '진행 프로젝트 목록 (클라이언트)',
      subtitle: '우리 팀이 진행 중인 프로젝트와 지금 확인·승인해야 할 요청을 한 화면에서 봐요.',
      shell: 'client',
      activeNav: 'cnav-projects',
      width: 1440,
      height: 1080,
      headerActions: [
        { label: '전문가 찾기', variant: 'primary', action: 'navigate', target: 'F5-06' },
      ],
      blocks: [
        {
          type: 'twoCol',
          ratio: '7:5',
          left: [
            {
              type: 'listCard',
              title: '진행 중 프로젝트 (2)',
              rows: [
                { title: '모드 스튜디오 웹 리뉴얼 (담당: 김서연)', meta: '완료 80% · 2차 시안 검수 요청 도착 · 마감 12.19', badge: { text: '검수 필요', tone: 'warning' }, target: 'F5-09' },
                { title: '루나 룩북 촬영·보정 (담당: 최민지)', meta: '완료 50% · 원본 컷 셀렉 대기 · 마감 12.28', badge: { text: '셀렉 대기', tone: 'info' }, target: 'F5-09' },
              ],
            },
            {
              type: 'calendar',
              monthLabel: '2026년 12월 · 통합 일정',
              controls: ['이전 달', '오늘', '다음 달'],
              filters: ['전체', '공유 마감', '주요 일정'],
              activeFilter: '전체',
              events: [
                { day: 9, title: '시안 검수', kind: 'task', tone: 'warning' },
                { day: 12, title: '룩북 촬영', kind: 'milestone', tone: 'secondary' },
                { day: 19, title: '최종 납품', kind: 'task', tone: 'primary' },
              ],
              dayClickTarget: 'F5-09',
            },
          ],
          right: [
            {
              type: 'actionQueue',
              title: '클라이언트 협업 요청함 (3)',
              items: [
                { title: '웹 리뉴얼 2차 시안 v1.2 승인 또는 수정 요청', meta: '김서연 · 시안 핀 2건 반영', badge: { text: '검수', tone: 'warning' }, target: 'F5-09' },
                { title: '공유 일정 제안 확인 (+2일 일정 조정)', meta: '김서연 · 다크모드 추가 협의', badge: { text: '일정 확인', tone: 'info' }, target: 'F5-09' },
                { title: 'INV-2026-041 중도금 잔액 확인', meta: '500,000원 · 기한 12.10', badge: { text: '정산', tone: 'primary' }, target: 'F5-09' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F5-09',
      route: '/client/projects/:id',
      title: '클라이언트 프로젝트 상세 (7개 탭 통합)',
      subtitle: '모드 스튜디오 웹 리뉴얼 · 개요, 일정 수락, 시안 핀 검수, 대화, 정산, 참여자, 업무 도구를 한곳에서 처리해요.',
      shell: 'client',
      activeNav: 'cnav-projects',
      width: 1440,
      height: 1140,
      headerActions: [
        { label: '결과물 승인하기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '수정 요청 보내기', variant: 'secondary', action: 'toast', target: 'OV-TOAST-SAVED' },
      ],
      blocks: [
        {
          type: 'sectionTabs',
          tabs: ['개요', '일정·작업', '결과물·검수', '대화·자료', '계약·정산', '참여자', '업무 도구'],
          active: '결과물·검수',
        },
        {
          type: 'kpiRow',
          items: [
            { label: '진행률', value: '80%', note: '납기 12.19', tone: 'primary' },
            { label: '내 필요 행동', value: '2건', note: '시안 검수 · 일정 수락', tone: 'warning' },
            { label: '확정 견적', value: '3,300,000원', note: '잔여 500,000원', tone: 'success', mono: true },
            { label: '남은 수정 횟수', value: '1 / 2회', note: '1차 수정 반영 완료', tone: 'info' },
          ],
        },
        {
          type: 'twoCol',
          left: [
            {
              type: 'pinBoard',
              title: '결과물 · 시안 핀 검수',
              subtitle: '승인하거나 수정할 위치에 핀을 남겨 담당 프리랜서에게 바로 전달해요.',
              variants: ['홈 리뉴얼 v1.2', '모바일 상세 v1.2'],
              selectedVariant: '홈 리뉴얼 v1.2',
              pins: [
                { num: 1, x: '34%', y: '28%', author: '정다현 대표', text: '상단 브랜드 문구 가독성이 좋아요.' },
                { num: 2, x: '70%', y: '62%', author: '이지은 검수자', text: '푸터 연락처 번호만 새 번호로 교체 부탁해요.' },
              ],
            },
          ],
          right: [
            {
              type: 'listCard',
              title: '공유 일정 수락 · 변경 합의 · 업무 도구 확인',
              rows: [
                { title: '[일정·작업] 최종 납품일 12.19 → 12.21 조정 제안', meta: '김서연 제안 · 추가 페이지 1장 포함', badge: { text: '수락 대기', tone: 'warning' }, actions: [{ label: '일정 수락', action: 'toast', target: 'OV-TOAST-SAVED' }] },
                { title: '[계약·정산] 추가 견적 +350,000원 변경 합의', meta: '상세 페이지 1장 추가', badge: { text: '합의 대기', tone: 'info' }, actions: [{ label: '합의 승인', action: 'toast', target: 'OV-TOAST-SAVED' }] },
                { title: '[업무 도구] 웹 테스트 빌드 v2.4.1 전달 확인', meta: '스테이징 링크 검증 요청', badge: { text: '확인 대기', tone: 'warning' }, actions: [{ label: '확인 완료', action: 'toast', target: 'OV-TOAST-SAVED' }] },
                { title: '[참여자] 외부 검수자 초대 · 세부 권한 관리', meta: '금액 열람 제외 검수자 1명 참여 중', badge: { text: '권한 설정', tone: 'neutral' }, target: 'F5-10' },
              ],
            },
          ],
        },
      ],
    },
    {
      id: 'F5-10',
      route: '/client/team',
      title: '공간 · 팀 설정 (클라이언트)',
      subtitle: '팀원 역할과 초대 링크를 관리해요. 필요할 때만 담당자 변경을 요청할 수 있어요.',
      shell: 'client',
      activeNav: 'cnav-team',
      width: 1440,
      height: 980,
      headerActions: [
        { label: '초대 수락 화면 미리보기', variant: 'secondary', action: 'navigate', target: 'F5-11' },
        { label: '+ 팀원 초대 링크 만들기', variant: 'primary', action: 'toast', target: 'OV-TOAST-COPIED' },
      ],
      blocks: [
        {
          type: 'table',
          columns: ['팀원', '역할', '금액 열람', '상태', '관리'],
          rows: [
            { cells: ['정다현 · dahyun@modestudio.kr', '공간 관리자', '허용', { badge: '활성', tone: 'success' }, '대표 담당'] },
            { cells: ['박민수 · minsu@modestudio.kr', '프로젝트 담당자', '허용', { badge: '활성', tone: 'success' }, { button: '담당자 변경 요청', target: 'OV-TOAST-SAVED' }] },
            { cells: ['이지은 · jieun@modestudio.kr', '검수자', '비공개', { badge: '초대됨', tone: 'info' }, { button: '권한 해제', target: 'OV-REVOKE-CONFIRM' }] },
          ],
        },
      ],
    },
    {
      id: 'F5-11',
      route: '/client/invite',
      title: '클라이언트 초대 수락',
      subtitle: '초대받은 공간과 내 권한 범위를 미리 확인한 뒤 참여해요.',
      shell: 'auth',
      width: 1440,
      height: 880,
      hero: {
        eyebrow: '팀 초대',
        headline: '모드 스튜디오 작업 공간에 초대받았어요.',
        subcopy: '정다현님이 이지은님을 [외부 검수자]로 초대했어요.',
        bullets: [
          '허용 권한: 결과물 확인, 시안 핀 댓글, 검수 의견 작성',
          '제한 범위: 계약 금액과 인보이스는 표시되지 않아요',
        ],
      },
      blocks: [
        {
          type: 'statusCard',
          badge: { text: '초대 유효', tone: 'success' },
          title: '초대 내용 미리보기',
          body: '수락하면 바로 모드 스튜디오의 진행 프로젝트 검수 화면으로 이동해요.',
          meta: [
            { k: '작업 공간', v: '모드 스튜디오' },
            { k: '초대한 사람', v: '정다현 (공간 관리자)' },
            { k: '부여 역할', v: '외부 검수자 (금액 비공개)' },
          ],
          actions: [
            { label: '초대 수락하고 프로젝트 보기', variant: 'primary', action: 'navigate', target: 'F5-09' },
            { label: '거절하기', variant: 'secondary', action: 'navigate', target: 'F5-05' },
          ],
        },
      ],
    },
  ],
  overlays: [
    {
      id: 'OV-PORTFOLIO-DRAWER',
      kind: 'drawer',
      title: '포트폴리오 편집 · 공개 설정',
      subtitle: '카드마다 업로드한 사진 파일 5장 이상이 필요해요. 고객명과 피드백은 동의를 확인한 뒤 공개해요.',
      fields: [
        { label: '프로젝트 제목', value: '아크랩스 디자인 시스템 구축' },
        { label: '검증 배지', value: '고객 확인 완료 · 실제 프로젝트 기록 연결됨' },
        { label: '공개 범위', value: '전체 공개 (전문가 찾기 노출)' },
        { label: '사진 파일', value: '5 / 5장 업로드됨 · PNG·JPG·WEBP·GIF만 사진으로 계산' },
        { label: '공개 준비 체크', value: '✓ 사진 5장  ✓ 기간·역할 요약  ✓ 결과물 설명' },
        { label: '고객명 · 한마디 공개 동의', value: '✓ 고객명 공개 동의됨  ✓ 익명 한마디 노출 허용' },
      ],
      actions: [
        { label: '저장하고 공개 URL 복사', variant: 'primary', action: 'navigate', target: 'F5-04' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-PORTFOLIO-PHOTOS-REQUIRED',
      kind: 'drawer',
      title: '사진을 2장 더 올려 주세요',
      subtitle: '이 포트폴리오 카드는 사진 파일이 3장이라 아직 공개할 수 없어요. 링크와 문서는 사진 수에 포함되지 않아요.',
      fields: [
        { label: '선택한 사진', value: '3 / 5장 · 초안은 저장 가능' },
        { label: '다음 단계', value: '프로젝트에 사진을 올린 뒤 이 카드의 결과물로 선택해 주세요.' },
      ],
      actions: [
        { label: '프로젝트에 사진 올리기', variant: 'primary', action: 'navigate', target: 'F3-02C' },
        { label: '닫기', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-EXTERNAL-WORK',
      kind: 'drawer',
      title: '외부 작업물 추가 · 공개 동의',
      fields: [
        { label: '작업물 제목', value: 'SaaS 대시보드 디자인 개편' },
        { label: '외부 링크 URL', value: 'https://behance.net/seoyeon-studio/saas' },
        { label: '권리·공개 확인', value: '✓ 본인이 참여한 작업물이며 포트폴리오 게시 권한이 있어요' },
      ],
      actions: [
        { label: '외부 작업물 등록', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-QUOTE-ISSUE',
      kind: 'modal',
      title: '새 견적 버전 발행 (v3)',
      fields: [
        { label: '대상 의뢰', value: '모드 스튜디오 · 모바일 앱 v2 디자인' },
        { label: '제안 금액', value: '3,600,000원 (부가세 별도)' },
        { label: '예상 기간 · 지급 조건', value: '3주 · 선금 50% / 잔금 50%' },
        { label: '포함 / 제외 범위 메모', value: '라이트 모드 10화면 포함, 다크모드 제외' },
      ],
      actions: [
        { label: '견적 v3 보내기', variant: 'primary', action: 'toast', target: 'OV-TOAST-SAVED' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-DIRECT-REQUEST',
      kind: 'modal',
      title: '김서연 전문가에게 지정 의뢰 보내기',
      subtitle: '선택한 전문가에게만 비공개로 전달돼요.',
      fields: [
        { label: '의뢰 제목', value: '모바일 앱 v2 온보딩 및 홈 화면 리뉴얼' },
        { label: '최대 예산 · 희망 마감일', value: '4,000,000원 · 2027.01.20' },
        { label: '프로젝트 요약 및 참고 자료', value: '기존 앱 사용자 이탈 구간 개선 및 Figma 컴포넌트 정리 희망' },
      ],
      actions: [
        { label: '지정 의뢰 보내기', variant: 'primary', action: 'navigate', target: 'F5-07' },
        { label: '취소', variant: 'secondary', action: 'close' },
      ],
    },
    {
      id: 'OV-ACCEPT-QUOTE',
      kind: 'confirm',
      title: '견적 v2 (3,600,000원)로 계약을 확정하고 프로젝트를 만들까요?',
      body: '확정하면 프리랜서와 클라이언트 양쪽에 프로젝트와 지급 단계가 자동으로 생성돼요.',
      actions: [
        { label: '계약 확정 · 프로젝트 만들기', variant: 'primary', action: 'navigate', target: 'F5-09' },
        { label: '다시 검토하기', variant: 'secondary', action: 'close' },
      ],
    },
  ],
};
