// Freelance Hub — Native Figma Desktop Plugin Runtime (Generated from spec/index.mjs)
// Uses dynamic-page async APIs, safe font resolution, Figma Variables, Components, Auto-Layout, and Prototype Reactions.

const SPEC = {"meta":{"productName":"Freelance Hub","tagline":"소속사는 없어도, 나만의 매니저는 있다.","version":"2026.12","myTurnCount":3},"tokens":{"COLORS":{"light":{"primary":"#00288E","onPrimary":"#FFFFFF","primaryContainer":"#1E40AF","onPrimaryContainer":"#FFFFFF","secondary":"#006A63","onSecondary":"#FFFFFF","secondaryContainer":"#99EFE5","onSecondaryContainer":"#00504A","tertiary":"#611E00","onTertiary":"#FFFFFF","tertiaryContainer":"#872D00","onTertiaryContainer":"#FFA583","error":"#BA1A1A","onError":"#FFFFFF","errorContainer":"#FFDAD6","onErrorContainer":"#93000A","success":"#0F766E","onSuccess":"#FFFFFF","successContainer":"#CCFBF1","onSuccessContainer":"#115E59","warning":"#B45309","onWarning":"#FFFFFF","warningContainer":"#FEF3C7","onWarningContainer":"#78350F","background":"#F9F9FF","onBackground":"#141B2B","surface":"#F9F9FF","surfaceDim":"#D3DAEF","surfaceBright":"#FFFFFF","surfaceContainerLowest":"#FFFFFF","surfaceContainerLow":"#F1F3FF","surfaceContainer":"#E9EDFF","surfaceContainerHigh":"#E1E8FD","surfaceContainerHighest":"#DCE2F7","onSurface":"#141B2B","surfaceVariant":"#E1E1F2","onSurfaceVariant":"#444653","outline":"#757684","outlineVariant":"#C4C5D5","inverseSurface":"#293040","inverseOnSurface":"#EDF0FF","inversePrimary":"#B8C4FF"},"dark":{"primary":"#B8C4FF","onPrimary":"#002584","primaryContainer":"#1E40AF","onPrimaryContainer":"#FFFFFF","secondary":"#80D5CB","onSecondary":"#003733","secondaryContainer":"#007068","onSecondaryContainer":"#9AF0E5","tertiary":"#FFB59A","onTertiary":"#5A1B00","tertiaryContainer":"#872D00","onTertiaryContainer":"#FFA583","error":"#FFB4AB","onError":"#690005","errorContainer":"#93000A","onErrorContainer":"#FFDAD6","success":"#5EEAD4","onSuccess":"#042F2E","successContainer":"#115E59","onSuccessContainer":"#CCFBF1","warning":"#FCD34D","onWarning":"#451A03","warningContainer":"#78350F","onWarningContainer":"#FEF3C7","background":"#0C1322","onBackground":"#DCE2F7","surface":"#0C1322","surfaceDim":"#0C1322","surfaceBright":"#323949","surfaceContainerLowest":"#070E1D","surfaceContainerLow":"#141B2B","surfaceContainer":"#191F2F","surfaceContainerHigh":"#232A3A","surfaceContainerHighest":"#2E3545","onSurface":"#DCE2F7","surfaceVariant":"#444653","onSurfaceVariant":"#C4C5D5","outline":"#8E909F","outlineVariant":"#444653","inverseSurface":"#DCE2F7","inverseOnSurface":"#293040","inversePrimary":"#3755C3"}},"TYPOGRAPHY":{"display-lg":{"family":"Noto Sans KR","size":36,"weight":700,"lineHeight":44,"letterSpacing":-0.5},"display-lg-mobile":{"family":"Noto Sans KR","size":28,"weight":700,"lineHeight":36,"letterSpacing":-0.25},"headline-lg":{"family":"Noto Sans KR","size":24,"weight":700,"lineHeight":32,"letterSpacing":-0.25},"headline-md":{"family":"Noto Sans KR","size":20,"weight":600,"lineHeight":28,"letterSpacing":-0.15},"title-lg":{"family":"Noto Sans KR","size":16,"weight":600,"lineHeight":24,"letterSpacing":0},"title-md":{"family":"Noto Sans KR","size":14,"weight":600,"lineHeight":20,"letterSpacing":0},"body-lg":{"family":"Noto Sans KR","size":15,"weight":400,"lineHeight":24,"letterSpacing":0},"body-md":{"family":"Noto Sans KR","size":14,"weight":400,"lineHeight":20,"letterSpacing":0},"body-sm":{"family":"Noto Sans KR","size":12,"weight":400,"lineHeight":18,"letterSpacing":0},"label-lg":{"family":"Noto Sans KR","size":14,"weight":500,"lineHeight":20,"letterSpacing":0},"label-md":{"family":"Noto Sans KR","size":12,"weight":500,"lineHeight":16,"letterSpacing":0.1},"label-sm":{"family":"Noto Sans KR","size":11,"weight":500,"lineHeight":14,"letterSpacing":0.2},"mono-lg":{"family":"JetBrains Mono","size":22,"weight":600,"lineHeight":28,"letterSpacing":-0.25},"mono-md":{"family":"JetBrains Mono","size":13,"weight":500,"lineHeight":18,"letterSpacing":0},"mono-sm":{"family":"JetBrains Mono","size":11,"weight":500,"lineHeight":16,"letterSpacing":0}},"SPACING":{"gutterXs":4,"gutterSm":8,"gutterMd":16,"gutterLg":24,"gutterXl":32,"section":40,"pageMargin":32},"RADIUS":{"sm":6,"default":8,"md":12,"lg":16,"xl":24,"full":9999}},"domain":{"JOB_TYPES":[{"id":"design","label":"디자이너","short":"디자인"},{"id":"dev","label":"개발자","short":"개발"},{"id":"video","label":"영상 제작자","short":"영상"},{"id":"marketing","label":"마케터","short":"마케팅"},{"id":"writing","label":"작가·콘텐츠 작성자","short":"글·콘텐츠"},{"id":"translation","label":"번역가·통역사","short":"번역·통역"},{"id":"education","label":"강사·교육 전문가","short":"교육"},{"id":"consulting","label":"컨설턴트·기획자","short":"컨설팅·기획"},{"id":"photography","label":"사진가","short":"사진"},{"id":"other","label":"기타 프리랜서","short":"기타"}],"PROFESSIONAL_TOOLS":[{"id":"data_request","group":"공통","title":"고객 자료 요청","summary":"대기 1건 · 수신 완료 2건","status":"고객 확인 대기","sample":"브랜드 로고 AI 원본 및 폰트 라이선스 전달 요청 (마감 12.10)"},{"id":"requirement","group":"공통","title":"요구사항 목록","summary":"합의 완료 6건 · 검토 중 1건","status":"합의 완료","sample":"온보딩 5단계 모바일 반응형 지원 및 다크모드 제외"},{"id":"change","group":"공통","title":"결정·변경 요청","summary":"승인 1건 · 확인 대기 1건","status":"고객 확인 대기","sample":"결제 화면 약관 동의 단계 추가 (+2일 일정 조정)"},{"id":"developer_preview","group":"개발","title":"웹·앱 테스트 전달","summary":"v2.4.1 전달됨 · 확인 대기 1건","status":"고객 확인 대기","sample":"스테이징 웹 빌드 v2.4.1 (HTTPS 미리보기 링크 포함)"},{"id":"handover","group":"개발","title":"운영·배포 인수인계","summary":"4항목 중 3항목 확인 완료","status":"사실 확인 완료","sample":"GitHub 저장소 권한 이관 · 도메인 DNS · 운영 매뉴얼"},{"id":"education_brief","group":"교육","title":"교육 의뢰서","summary":"합의 완료 · 25명 대상","status":"합의 완료","sample":"AI 프로덕트 디자인 실무 워크숍 (실습 포함, 6시간)"},{"id":"lesson","group":"교육","title":"회차별 강의 일정","summary":"총 4회차 중 2회 완료","status":"합의 완료","sample":"3회차: 디자인 시스템 토큰 실습 (12.16 14:00~17:00)"},{"id":"materials","group":"교육","title":"교안 검수·이용 조건","summary":"교안 v1.2 검수 승인됨","status":"합의 완료","sample":"사내 교육 한정 배포 허용 · 외부 재배포 및 녹화 불가"},{"id":"delivery_log","group":"교육","title":"강의 실시 확인·추가 비용","summary":"2회차 실시 확인 · 추가 0원","status":"사실 확인 완료","sample":"2회차 180분 정상 진행 · 현장 실습 Q&A 완료"},{"id":"interpreter_brief","group":"통역","title":"통역 의뢰서","summary":"한-영 순차통역 · 확정","status":"합의 완료","sample":"2026 파트너스 서밋 기조연설 및 패널 토크 (코엑스)"},{"id":"interpreter_session","group":"통역","title":"통역 실시·연장 확인","summary":"계약 240분 · 연장 30분","status":"사실 확인 완료","sample":"실제 13:00~17:30 진행 · 연장 30분(+150,000원) 확인"},{"id":"scope","group":"컨설팅","title":"과업 범위 합의서","summary":"산출물 3종 · 범위 확정","status":"합의 완료","sample":"온보딩 퍼널 진단 보고서 · 개선 와이어프레임 · 지표 설계"},{"id":"advisory","group":"컨설팅","title":"자문 회차·시간 관리","summary":"잔여 4회 / 총 8회 (12시간)","status":"사실 확인 완료","sample":"4회차 주간 자문 90분 완료 · 실험 지표 리뷰"}],"FREELANCER_SIDEBAR":{"workspaceLabel":"김서연 스튜디오","modeTarget":"F5-08","modeLabel":"클라이언트 화면으로 전환","sections":[{"heading":"매니저 업무","items":[{"id":"nav-dashboard","label":"대시보드","icon":"home","target":"F2-01"},{"id":"nav-contracts","label":"계약서","icon":"description","target":"F2-02"},{"id":"nav-projects","label":"프로젝트","icon":"view_kanban","target":"F3-01"},{"id":"nav-invoices","label":"청구·정산","icon":"receipt_long","target":"F4-01"}]},{"heading":"성장·매칭","items":[{"id":"nav-portfolio","label":"포트폴리오·프로필","icon":"verified","target":"F5-01"},{"id":"nav-requests","label":"받은 의뢰","icon":"inbox","target":"F5-03","badge":"2"}]},{"heading":"설정","items":[{"id":"nav-settings","label":"내 정보와 설정","icon":"settings","target":"F1-04"}]}]},"CLIENT_SIDEBAR":{"workspaceLabel":"모드 스튜디오 (클라이언트)","modeTarget":"F2-01","modeLabel":"프리랜서 화면으로 전환","sections":[{"heading":"클라이언트 업무","items":[{"id":"cnav-experts","label":"전문가 찾기","icon":"search","target":"F5-06"},{"id":"cnav-inquiries","label":"의뢰·견적","icon":"mail","target":"F5-07","badge":"2"},{"id":"cnav-projects","label":"진행 프로젝트","icon":"folder_open","target":"F5-08"},{"id":"cnav-team","label":"공간·팀 설정","icon":"group","target":"F5-10"}]},{"heading":"계정","items":[{"id":"cnav-spaces","label":"작업 공간 전환","icon":"workspaces","target":"F5-05"},{"id":"cnav-settings","label":"내 정보와 설정","icon":"settings","target":"F1-04"}]}]},"MOBILE_TABS":[{"label":"대시보드","icon":"home","target":"F2-01M"},{"label":"계약서","icon":"description","target":"F2-02"},{"label":"프로젝트","icon":"view_kanban","target":"F3-01"},{"label":"청구·정산","icon":"receipt_long","target":"F4-01"},{"label":"포트폴리오","icon":"verified","target":"F5-01"}],"FORBIDDEN_TERMS":["거래 엔진","초기 기준선","HITL","요건 대기(차단)","복구 설정","10초마다 갱신","카카오 알림톡","공개 모집 공고","공고 작성"],"REQUIRED_ROUTES":["/login","/signup","/verify-email","/settings","/dashboard","/contracts","/contracts/:id","/contracts/:id/analysis","/contracts/:id/project","/projects","/projects/:id","/projects/:id/revise","/invoices","/invoices/new","/invoices/:id","/settlement","/portfolio","/client-profile","/client-requests","/client","/client/experts","/client/inquiries","/client/dashboard","/client/projects/:id","/client/team","/client/invite","/share/:token","/p/:slug"]},"flows":[{"id":"flow-1","pageName":"01. 온보딩 Flow","title":"온보딩 Flow","description":"로그인 · 회원가입 · 이메일 인증 · 내 정보와 설정 (다중 AI 모델 · 외부 프로필 URL · 입금 계좌)","startScreenId":"F1-01","screens":[{"id":"F1-01","route":"/login","title":"로그인","shell":"auth","width":1440,"height":920,"hero":{"eyebrow":"Freelance Hub","headline":"소속사는 없어도, 나만의 매니저는 있다.","subcopy":"계약 검토부터 일정, 청구, 검증된 포트폴리오까지 한 곳에서 챙겨요.","bullets":["PDF 계약서에서 금액, 마감일, 수정 횟수를 바로 정리해요","작업 일정과 대금 청구를 한 달력에서 놓치지 않아요","완료된 프로젝트가 고객 확인 포트폴리오로 자연스럽게 이어져요"]},"blocks":[{"type":"form","title":"이메일로 로그인","fields":[{"label":"이메일","value":"seoyeon@studio.kr","placeholder":"name@example.com"},{"label":"비밀번호","value":"••••••••••••","placeholder":"8자 이상 입력"}],"primaryAction":{"label":"로그인","action":"navigate","target":"F2-01"},"secondaryActions":[{"label":"처음 오셨나요? 회원가입","action":"navigate","target":"F1-02"},{"label":"이메일 인증 확인","action":"navigate","target":"F1-03"}]}]},{"id":"F1-02","route":"/signup","title":"회원가입","shell":"auth","width":1440,"height":920,"hero":{"eyebrow":"Freelance Hub 시작하기","headline":"1분 만에 나만의 작업 공간을 열어요.","subcopy":"프리랜서와 클라이언트 화면은 가입 뒤에도 언제든 전환할 수 있어요.","bullets":["계정 하나로 프리랜서 업무와 클라이언트 의뢰를 모두 관리해요","필요한 정보만 먼저 입력하고, 계좌와 AI 키는 설정에서 채워요"]},"blocks":[{"type":"form","title":"계정 만들기","fields":[{"label":"이름","value":"김서연","placeholder":"실명 또는 활동명"},{"label":"이메일","value":"seoyeon@studio.kr","placeholder":"name@example.com"},{"label":"비밀번호","value":"••••••••••••","placeholder":"영문·숫자 포함 8자 이상"}],"choiceGroup":{"label":"시작할 화면을 골라 주세요","options":["프리랜서로 시작","클라이언트로 시작","나중에 고를게요"],"selected":"프리랜서로 시작"},"primaryAction":{"label":"가입하고 인증 메일 받기","action":"navigate","target":"F1-03"},"secondaryActions":[{"label":"이미 계정이 있어요 · 로그인","action":"navigate","target":"F1-01"}]}]},{"id":"F1-03","route":"/verify-email","title":"이메일 인증 확인","shell":"auth","width":1440,"height":920,"hero":{"eyebrow":"계정 보안","headline":"받은 편지함에서 인증을 완료해 주세요.","subcopy":"seoyeon@studio.kr 주소로 6자리 확인 링크를 보냈어요.","bullets":["인증을 마치면 계약서 공유 링크와 인보이스 발송을 안전하게 쓸 수 있어요"]},"blocks":[{"type":"statusCard","badge":{"text":"인증 대기 중","tone":"warning"},"title":"이메일 인증 상태","body":"seoyeon@studio.kr 로 전송된 인증 메일의 버튼을 누르면 자동으로 완료돼요. 메일이 보이지 않으면 스팸함을 확인하거나 다시 보내 주세요.","meta":[{"k":"가입 이메일","v":"seoyeon@studio.kr"},{"k":"발송 시각","v":"2026.12.07 09:20"},{"k":"현재 상태","v":"미인증 (재발송 가능)"}],"actions":[{"label":"인증 완료 확인하고 시작","variant":"primary","action":"navigate","target":"F2-01"},{"label":"인증 메일 다시 보내기","variant":"secondary","action":"toast","target":"OV-TOAST-VERIFY"},{"label":"설정으로 이동","variant":"ghost","action":"navigate","target":"F1-04"}]}]},{"id":"F1-04","route":"/settings","title":"내 정보와 설정","subtitle":"프로필, 문서 발행 정보, 다중 AI 모델, 계정 보안을 한 곳에서 관리해요.","shell":"freelancer","activeNav":"nav-settings","width":1440,"height":1180,"headerActions":[{"label":"변경사항 저장","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"}],"blocks":[{"type":"sectionTabs","tabs":["프로필","문서 발행 정보","AI 설정","보안"],"active":"프로필"},{"type":"twoCol","left":[{"type":"formCard","title":"프로필 및 외부 프로필 URL","description":"직군을 고르면 계약서 검토와 프로젝트 기본 단계가 맞춰져요.","fields":[{"label":"이름","value":"김서연"},{"label":"주 직군","value":"디자이너 (10개 직군 선택 가능)","kind":"select"}],"urlList":["https://behance.net/seoyeon-studio","https://linkedin.com/in/seoyeon-kim"],"actions":[{"label":"+ 외부 URL 추가","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"}]},{"type":"formCard","title":"문서 발행 · 입금 계좌 · 암호화 주민번호","description":"인보이스와 입금확인서에 자동으로 채워져요. 사업자등록번호가 있으면 상호명/발행자 정보에 함께 적어요.","fields":[{"label":"발행자명 (실명 또는 상호 · 사업자등록번호)","value":"김서연 / 서연디자인스튜디오 (214-88-01924)"},{"label":"문서 표시 이름","value":"김서연 스튜디오"},{"label":"발행 이메일 · 연락처","value":"seoyeon@studio.kr / 010-4821-1902"},{"label":"입금 은행 · 계좌번호 · 예금주","value":"신한은행 110-482-901234 · 김서연"},{"label":"암호화 주민등록번호 (원천징수 3.3%용)","value":"930412-2****** (암호화 보관 중)"}],"actions":[{"label":"원본 확인","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"보관 번호 삭제","variant":"destructive","action":"overlay","target":"OV-RESIDENT-CONFIRM"}]}],"right":[{"type":"listCard","title":"다중 AI 모델 · API 키 관리","description":"상용 API와 로컬 모델을 여러 개 등록하고 활성 모델을 바꿀 수 있어요.","headerAction":{"label":"+ AI 모델 추가","variant":"primary","action":"overlay","target":"OV-AI-MODEL"},"rows":[{"title":"OpenAI GPT-4o (상용 API)","meta":"sk-proj-••••92a1 · 개인정보 자동 마스킹","badge":{"text":"활성 모델","tone":"success"},"actions":[{"label":"연결 테스트","action":"toast","target":"OV-TOAST-AI-OK"}]},{"title":"Claude 3.7 Sonnet (상용 API)","meta":"sk-ant-••••41c8 · 대기 중","badge":{"text":"등록됨","tone":"neutral"},"actions":[{"label":"활성화","action":"toast","target":"OV-TOAST-SAVED"},{"label":"삭제","action":"overlay","target":"OV-MODEL-DEL"}]},{"title":"Ollama Qwen2.5 32B (로컬 LLM)","meta":"http://localhost:11434 · 외부 전송 없음","badge":{"text":"로컬","tone":"info"},"actions":[{"label":"활성화","action":"toast","target":"OV-TOAST-SAVED"}]}]},{"type":"formCard","title":"계정 보안","description":"이메일 인증 상태와 비밀번호를 관리해요.","fields":[{"label":"이메일 인증","value":"seoyeon@studio.kr · 인증 완료 (2026.11.28)"},{"label":"비밀번호","value":"마지막 변경 2026.10.14"}],"actions":[{"label":"비밀번호 변경","variant":"secondary","action":"overlay","target":"OV-PW-MODAL"},{"label":"이메일 인증 화면","variant":"ghost","action":"navigate","target":"F1-03"}]}]}]}],"overlays":[{"id":"OV-AI-MODEL","kind":"drawer","title":"새 AI 모델 추가","subtitle":"API 키는 서버에 암호화해 저장하고 화면에 다시 노출하지 않아요.","fields":[{"label":"실행 방식","value":"상용 LLM API (외부 전송 시 개인정보 마스킹)"},{"label":"제공자","value":"OpenAI / Anthropic / Google Gemini / 로컬 Ollama"},{"label":"모델 이름","value":"gpt-4o-mini"},{"label":"API 키","value":"sk-••••••••••••••••"}],"actions":[{"label":"연결 테스트 후 저장","variant":"primary","action":"toast","target":"OV-TOAST-AI-OK"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-PW-MODAL","kind":"modal","title":"비밀번호 변경","fields":[{"label":"현재 비밀번호","value":"••••••••"},{"label":"새 비밀번호","value":"••••••••••••"},{"label":"새 비밀번호 확인","value":"••••••••••••"}],"actions":[{"label":"비밀번호 변경하기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-RESIDENT-CONFIRM","kind":"confirm","title":"암호화 주민등록번호를 삭제할까요?","body":"삭제하면 다음 원천징수 인보이스 작성 시 다시 입력해야 해요. 이미 발행한 문서는 바뀌지 않아요.","actions":[{"label":"삭제하기","variant":"destructive","action":"toast","target":"OV-TOAST-SAVED"},{"label":"유지하기","variant":"secondary","action":"close"}]},{"id":"OV-MODEL-DEL","kind":"confirm","title":"등록한 AI 모델을 삭제할까요?","body":"저장된 API 키가 즉시 삭제돼요. 활성 모델은 유지돼요.","actions":[{"label":"모델 삭제","variant":"destructive","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-TOAST-SAVED","kind":"toast","tone":"success","text":"변경사항을 저장했어요."},{"id":"OV-TOAST-VERIFY","kind":"toast","tone":"info","text":"인증 메일을 다시 보냈어요. 받은 편지함을 확인해 주세요."},{"id":"OV-TOAST-AI-OK","kind":"toast","tone":"success","text":"AI 모델 연결을 확인했어요. 바로 검토에 쓸 수 있어요."}]},{"id":"flow-2","pageName":"02. 계약·착수 Flow","title":"계약·착수 Flow","description":"대시보드(데스크톱·모바일·빈 상태) · 계약서 목록 · PDF 상세/확정 · AI 검토 · 프로젝트 생성 · AI 매니저 요구서 추출","startScreenId":"F2-01","screens":[{"id":"F2-01","route":"/dashboard","title":"대시보드","subtitle":"안녕하세요, 서연님. 오늘은 12월 7일 월요일이에요.","shell":"freelancer","activeNav":"nav-dashboard","width":1440,"height":1120,"headerActions":[{"label":"계약서 올리기","variant":"secondary","action":"overlay","target":"OV-CONTRACT-UPLOAD"},{"label":"+ 새 프로젝트","variant":"primary","action":"overlay","target":"OV-NEW-PROJECT"}],"blocks":[{"type":"setupBanner","text":"초기 설정 2/3 완료: 입금 계좌와 AI 키가 등록됐어요. 공개 프로필을 채우면 의뢰를 받을 수 있어요.","action":{"label":"공개 프로필 채우기","action":"navigate","target":"F5-02"},"dismissible":true},{"type":"kpiRow","items":[{"label":"진행 프로젝트","value":"3건","note":"이번 달 완료 1건","tone":"primary","target":"F3-01"},{"label":"이번 주 마감","value":"2건","note":"가장 빠른 마감 D-2","tone":"warning","target":"F3-02A"},{"label":"이번 달 수입","value":"4,200,000원","note":"전월 대비 +18%","tone":"success","mono":true,"target":"F4-04"},{"label":"미수금","value":"1,650,000원","note":"입금 예정 2건","tone":"error","mono":true,"target":"F4-01"}]},{"type":"twoCol","ratio":"7:5","left":[{"type":"calendar","monthLabel":"2026년 12월","controls":["이전 달","오늘","다음 달","+ 일정 추가"],"filters":["전체","개인 일정","작업 마감","주요 일정"],"activeFilter":"전체","events":[{"day":7,"title":"시안 피드백","kind":"task","tone":"primary"},{"day":9,"title":"모드 2차 마감","kind":"task","tone":"warning"},{"day":12,"title":"룩북 촬영일","kind":"milestone","tone":"secondary"},{"day":15,"title":"잔금 청구","kind":"milestone","tone":"success"},{"day":18,"title":"세무 정리","kind":"personal","tone":"neutral"},{"day":22,"title":"최종 납품","kind":"task","tone":"error"}],"dayClickTarget":"OV-CAL-DRAWER"}],"right":[{"type":"actionQueue","title":"확인할 항목","tabs":[{"label":"내 차례 3","active":true},{"label":"상대방 대기 2","active":false}],"items":[{"title":"브라이트앱 계약서 검토 결과 확인","meta":"꼭 협의 2건 · 계약서","badge":{"text":"내 차례","tone":"warning"},"target":"F2-04"},{"title":"모드 스튜디오 2차 시안 수정 반영 (2건 묶음)","meta":"마감 D-2 · 작업 보드","badge":{"text":"D-2","tone":"error"},"target":"F3-02C"},{"title":"루나 코스메틱 잔금 인보이스 발행","meta":"1,650,000원 · 지급 단계 도래","badge":{"text":"청구 가능","tone":"primary"},"target":"F4-02"}]},{"type":"listCard","title":"진행 중 프로젝트","headerAction":{"label":"전체 보기","variant":"ghost","action":"navigate","target":"F3-01"},"rows":[{"title":"브라이트앱 온보딩 UI 리뉴얼","meta":"디자이너 · 완료 65% · 마감 12.23","badge":{"text":"진행 중","tone":"success"},"target":"F3-02A"},{"title":"모드 스튜디오 웹 리뉴얼","meta":"디자이너 · 수정 1/2회 · 마감 12.19","badge":{"text":"시안 검수","tone":"info"},"target":"F3-02C"},{"title":"루나 코스메틱 룩북 촬영·보정","meta":"사진가 · 컷 셀렉 대기 · 마감 12.28","badge":{"text":"진행 중","tone":"success"},"target":"F3-02A"}]},{"type":"listCard","title":"미수 인보이스","rows":[{"title":"INV-2026-041 · 모드 스튜디오 중도금","meta":"1,100,000원 · 입금 기한 12.10","badge":{"text":"발행됨","tone":"warning"},"target":"F4-03"},{"title":"INV-2026-039 · 아크랩스 추가 시안","meta":"550,000원 · 기한 초과 2일","badge":{"text":"지연","tone":"error"},"target":"F4-03"}]}]}]},{"id":"F2-01M","route":"/dashboard (모바일)","title":"대시보드 · 모바일","subtitle":"안녕하세요, 서연님","shell":"mobile","activeNav":"대시보드","width":390,"height":844,"blocks":[{"type":"kpiRow","columns":2,"items":[{"label":"진행 프로젝트","value":"3건","tone":"primary","target":"F3-01"},{"label":"이번 주 마감","value":"2건","tone":"warning","target":"F3-02A"},{"label":"이번 달 수입","value":"420만원","tone":"success","mono":true,"target":"F4-04"},{"label":"미수금","value":"165만원","tone":"error","mono":true,"target":"F4-01"}]},{"type":"actionQueue","title":"지금 내 차례 (3)","items":[{"title":"브라이트앱 계약서 주의 조항 2건","meta":"AI 검토 완료","badge":{"text":"확인","tone":"warning"},"target":"F2-04"},{"title":"모드 스튜디오 2차 시안 마감 D-2","meta":"시안 핀 댓글 2건","badge":{"text":"D-2","tone":"error"},"target":"F3-02C"},{"title":"루나 코스메틱 잔금 청구","meta":"1,650,000원","badge":{"text":"청구","tone":"primary"},"target":"F4-02"}]},{"type":"listCard","title":"오늘 일정 (12.07)","rows":[{"title":"브라이트앱 시안 피드백 회의","meta":"14:00 · 화상 미팅","badge":{"text":"오늘","tone":"info"},"target":"OV-CAL-DRAWER"},{"title":"모드 스튜디오 2차 시안 업로드","meta":"18:00 마감","badge":{"text":"작업","tone":"warning"},"target":"F3-02A"}]}]},{"id":"F2-01E","route":"/dashboard (빈 상태)","title":"대시보드 · 첫 시작 빈 상태","subtitle":"안녕하세요, 서연님. 첫 계약서나 프로젝트를 등록해 볼까요?","shell":"freelancer","activeNav":"nav-dashboard","width":1440,"height":920,"blocks":[{"type":"emptyState","title":"아직 진행 중인 프로젝트가 없어요","description":"계약서 PDF를 올리면 금액, 마감일, 지급 단계를 자동으로 정리하고 프로젝트까지 한 번에 만들어 드려요.","primaryAction":{"label":"첫 계약서 PDF 올리기","action":"overlay","target":"OV-CONTRACT-UPLOAD"},"secondaryAction":{"label":"계약서 없이 프로젝트 만들기","action":"overlay","target":"OV-NEW-PROJECT"}}]},{"id":"F2-02","route":"/contracts","title":"계약서 목록","subtitle":"PDF 계약서를 올리고 조건 확정, AI 검토, 프로젝트 생성까지 이어서 진행해요.","shell":"freelancer","activeNav":"nav-contracts","width":1440,"height":960,"headerActions":[{"label":"+ 계약서 PDF 올리기","variant":"primary","action":"overlay","target":"OV-CONTRACT-UPLOAD"}],"blocks":[{"type":"filterBar","filters":["전체 5","검토 완료 2","조건 확인 중 1","프로젝트 연결됨 2"],"active":"전체 5","searchPlaceholder":"계약서 이름, 거래처 검색"},{"type":"table","columns":["계약서명","거래처","직군","계약 금액","상태","다음 행동"],"rows":[{"cells":["브라이트앱 온보딩 UI 디자인 용역 계약서 v2","주식회사 브라이트앱","디자이너","4,500,000원",{"badge":"검토 완료","tone":"success"},{"button":"AI 검토 보기","target":"F2-04"}],"rowTarget":"F2-03"},{"cells":["모드 스튜디오 웹 리뉴얼 계약서 v1","모드 스튜디오","디자이너","3,300,000원",{"badge":"프로젝트 연결됨","tone":"info"},{"button":"프로젝트 열기","target":"F3-02A"}],"rowTarget":"F2-03"},{"cells":["루나 코스메틱 룩북 촬영 계약서 v1","루나 코스메틱","사진가","2,800,000원",{"badge":"조건 확인 중","tone":"warning"},{"button":"조건 확정","target":"F2-03"}],"rowTarget":"F2-03"},{"cells":["아크랩스 사내 디자인 워크숍 위탁 계약서","아크랩스","강사·교육","1,800,000원",{"badge":"검토 완료","tone":"success"},{"button":"프로젝트 만들기","target":"F2-05"}],"rowTarget":"F2-03"}]}]},{"id":"F2-03","route":"/contracts/:id","title":"계약서 상세 · 조건 확정","subtitle":"브라이트앱 온보딩 UI 디자인 용역 계약서 v2 · 왼쪽 원문과 비교하며 핵심 조건을 확정해요.","shell":"freelancer","activeNav":"nav-contracts","width":1440,"height":1080,"headerActions":[{"label":"새 버전 업로드","variant":"secondary","action":"overlay","target":"OV-CONTRACT-VER"},{"label":"AI 검토 보기","variant":"secondary","action":"navigate","target":"F2-04"},{"label":"이 계약서로 프로젝트 만들기","variant":"primary","action":"navigate","target":"F2-05"}],"blocks":[{"type":"pdfSplit","pdfTitle":"brightapp_onboarding_contract_v2.pdf (6페이지)","highlights":[{"page":"p.2 제4조","text":"총 용역 대금은 금 사백오십만원정(₩4,500,000, 부가세 별도)으로 한다."},{"page":"p.3 제6조","text":"수정 요청은 최종 시안 확정 전 무제한으로 지원한다. (주의 조항)"},{"page":"p.4 제8조","text":"선금 50% 계약 체결 후 5영업일 이내, 잔금 50% 검수 완료 후 30일 이내 지급."}],"extractionStatus":{"badge":"텍스트 추출 완료 (OCR 불필요)","tone":"success"},"formFields":[{"label":"거래처","value":"주식회사 브라이트앱"},{"label":"이 계약서의 직군","value":"디자이너"},{"label":"계약 총액","value":"4,500,000원 (부가세 별도)"},{"label":"계약 기간","value":"2026.12.01 ~ 2026.12.23"},{"label":"포함 수정 횟수","value":"2회로 협의 예정 (원문: 무제한)"},{"label":"지급 단계","value":"선금 50% (2,250,000원) · 잔금 50% (2,250,000원)"}],"primaryAction":{"label":"계약 조건 확정 저장","action":"toast","target":"OV-TOAST-SAVED"}}]},{"id":"F2-04","route":"/contracts/:id/analysis","title":"계약서 AI 검토","subtitle":"브라이트앱 온보딩 UI 디자인 용역 계약서 v2 · 원문 근거와 함께 주의할 조항을 정리했어요.","shell":"freelancer","activeNav":"nav-contracts","width":1440,"height":1080,"headerActions":[{"label":"계약서 원문 보기","variant":"secondary","action":"navigate","target":"F2-03"},{"label":"선택 조항 수정 요청 문구 만들기","variant":"primary","action":"overlay","target":"OV-AI-REVISION"}],"blocks":[{"type":"kpiRow","items":[{"label":"꼭 협의할 조항","value":"2건","note":"수정 횟수 · 검수 기한","tone":"error"},{"label":"확인 필요","value":"3건","note":"저작권 · 지연이자 · 자료 기한","tone":"warning"},{"label":"확인됨","value":"7건","note":"대금 · 일정 · 비밀유지","tone":"success"}]},{"type":"filterBar","filters":["전체 12","꼭 협의 2","확인 필요 3","확인됨 7"],"active":"전체 12","searchPlaceholder":"조항 키워드 검색"},{"type":"listCard","title":"조항별 검토 결과 (체크해 수정 요청 문구에 담기)","rows":[{"checked":true,"title":"제6조 수정 횟수: \"최종 확정 전 무제한 수정\"","meta":"원문 p.3 · 범위 제한 없이 수정이 반복될 수 있어요. \"시안 확정 전 2회 포함, 초과 시 건당 별도 견적\"을 권해요.","badge":{"text":"꼭 협의","tone":"error"}},{"checked":true,"title":"제8조 잔금 지급 기한: \"검수 완료 후 30일 이내\"","meta":"원문 p.4 · 검수 자동 승인 기한이 없어요. \"납품 후 5영업일 이내 회신 없으면 승인 간주, 승인 후 7영업일 내 지급\"을 권해요.","badge":{"text":"꼭 협의","tone":"error"}},{"checked":false,"title":"제10조 지식재산권 이전 시점","meta":"원문 p.5 · 대금 완납 시점으로 이전 조건을 명시하면 안전해요.","badge":{"text":"확인 필요","tone":"warning"}},{"checked":false,"title":"제4조 용역 대금 및 부가세 별도 표기","meta":"원문 p.2 · 금액과 세금 기준이 명확해요.","badge":{"text":"확인됨","tone":"success"}}]}]},{"id":"F2-05","route":"/contracts/:id/project","title":"계약서로 프로젝트 생성","subtitle":"확정한 계약 조건을 바탕으로 지급 단계와 추천 작업 초안을 바로 만들어요.","shell":"freelancer","activeNav":"nav-contracts","width":1440,"height":1040,"headerActions":[{"label":"계약서로 돌아가기","variant":"secondary","action":"navigate","target":"F2-03"},{"label":"프로젝트 만들고 시작하기","variant":"primary","action":"navigate","target":"F3-02A"}],"blocks":[{"type":"twoCol","left":[{"type":"formCard","title":"프로젝트 기본 정보","fields":[{"label":"프로젝트명","value":"브라이트앱 온보딩 UI 리뉴얼"},{"label":"거래처","value":"주식회사 브라이트앱"},{"label":"직군","value":"디자이너"},{"label":"계약 금액","value":"4,500,000원"},{"label":"기간","value":"2026.12.01 ~ 2026.12.23"}]},{"type":"presetCard","title":"지급 조건 프리셋","presets":["50 : 50 (선금·잔금)","30 : 30 : 40 (선·중·잔)","100% (완료 일시불)"],"active":"50 : 50 (선금·잔금)","items":[{"label":"1차 선금 (50%)","amount":"2,250,000원","due":"2026.12.05"},{"label":"2차 잔금 (50%)","amount":"2,250,000원","due":"2026.12.26"}]}],"right":[{"type":"listCard","title":"추천 작업 초안 (수정·삭제 가능)","description":"선행 작업을 연결해 두면 마감일을 바꿀 때 후속 일정도 함께 이동해요.","headerAction":{"label":"AI 매니저로 요구서 추가 추출","variant":"secondary","action":"overlay","target":"OV-AI-MANAGER"},"rows":[{"title":"1. 온보딩 5단계 와이어프레임 설계","meta":"마감 12.10 · 초안 단계","badge":{"text":"할 일","tone":"neutral"}},{"title":"2. 디자인 시스템 컬러·타이포 확정","meta":"선행: 1번 · 마감 12.14","badge":{"text":"선행 연결","tone":"info"}},{"title":"3. 1차 UI 시안 공유 및 핀 피드백 수집","meta":"선행: 2번 · 마감 12.18","badge":{"text":"선행 연결","tone":"info"}},{"title":"4. 최종 시안 및 피그마 원본 납품","meta":"선행: 3번 · 마감 12.23","badge":{"text":"납품","tone":"primary"}}]}]}]}],"overlays":[{"id":"OV-MY-TURN","kind":"popover","title":"내 차례 통합 할 일 (3)","subtitle":"대시보드 확인할 항목과 숫자가 100% 일치해요.","items":[{"title":"브라이트앱 계약서 검토 결과 확인","meta":"꼭 협의 2건","target":"F2-04"},{"title":"모드 스튜디오 2차 시안 수정 반영 (2건 묶음)","meta":"마감 D-2","target":"F3-02C"},{"title":"루나 코스메틱 잔금 인보이스 발행","meta":"1,650,000원","target":"F4-02"}],"actions":[{"label":"대시보드에서 모두 보기","variant":"secondary","action":"navigate","target":"F2-01"}]},{"id":"OV-CAL-DRAWER","kind":"drawer","title":"2026.12.09 (수) 일정","subtitle":"개인 일정, 작업 마감, 주요 일정을 한 번에 보고 바로 추가해요.","items":[{"title":"모드 스튜디오 2차 시안 마감","meta":"작업 마감 · 모드 스튜디오 웹 리뉴얼","badge":"작업 마감"},{"title":"클라이언트 중간 피드백 콜","meta":"15:00 · 개인 일정","badge":"개인"}],"fields":[{"label":"새 일정 제목","value":"","placeholder":"예: 루나 룩북 촬영 장소 사전 답사"},{"label":"분류","value":"개인 일정 / 주요 일정"},{"label":"시간","value":"14:00 ~ 15:00"}],"actions":[{"label":"일정 저장","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-CONTRACT-UPLOAD","kind":"modal","title":"계약서 PDF 올리기","fields":[{"label":"PDF 파일","value":"brightapp_onboarding_contract_v2.pdf (1.4 MB · 업로드 100%)"},{"label":"이 계약서의 직군","value":"디자이너"},{"label":"연결할 프로젝트 (선택)","value":"아직 없음 (검토 후 생성)"}],"actions":[{"label":"올리고 조건 추출 시작","variant":"primary","action":"navigate","target":"F2-03"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-CONTRACT-VER","kind":"modal","title":"계약서 새 버전 올리기","fields":[{"label":"현재 버전","value":"v2 (2026.12.05)"},{"label":"새 PDF 파일","value":"brightapp_onboarding_contract_v3_final.pdf"},{"label":"변경 메모","value":"수정 횟수 2회 명시, 잔금 지급 7영업일 반영"}],"actions":[{"label":"v3 올리기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-AI-REVISION","kind":"modal","title":"클라이언트 수정 요청 문구 (2개 조항)","body":"안녕하세요, 브라이트앱 담당자님. 전달해 주신 계약서 잘 확인했습니다. 원활한 진행을 위해 두 가지 조항만 조율 부탁드립니다.\n\n1) 제6조 수정 횟수: 시안 확정 전 2회 포함, 이후 추가 수정은 범위 협의 후 별도 견적으로 진행하면 좋겠습니다.\n2) 제8조 잔금 지급: 납품 후 5영업일 내 회신이 없으면 승인된 것으로 보고, 승인 후 7영업일 이내 입금으로 맞춰 주시면 감사하겠습니다.","actions":[{"label":"문구 복사하기","variant":"primary","action":"toast","target":"OV-TOAST-COPIED"}]},{"id":"OV-AI-MANAGER","kind":"floatingChat","title":"AI 매니저","subtitle":"요구서나 카톡 대화를 올리면 작업과 마감일을 바로 뽑아드려요.","projectSelect":"브라이트앱 온보딩 UI 리뉴얼","attachment":"요구사항_정리_카톡대화.txt · 브라이트앱_기획서.pdf","checklist":[{"checked":true,"title":"소셜 로그인 3종(카카오·애플·구글) 버튼 시안","due":"12.12"},{"checked":true,"title":"온보딩 권한 안내 바텀시트 2안 제작","due":"12.15"},{"checked":true,"title":"개발팀 전달용 Figma 토큰 가이드 정리","due":"12.21"}],"actions":[{"label":"선택한 3건 칸반·달력에 일괄 등록","variant":"primary","action":"navigate","target":"F3-02A"},{"label":"텍스트로 복사","variant":"secondary","action":"toast","target":"OV-TOAST-COPIED"}]},{"id":"OV-TOAST-COPIED","kind":"toast","tone":"success","text":"클립보드에 복사했어요."}]},{"id":"flow-3","pageName":"03. 진행·협업 Flow","title":"진행·협업 Flow","description":"프로젝트 목록 · 프로젝트 상세 6개 탭(칸반·납품·대화/시안핀/사진셀렉·청구·통합 업무도구 13종·참여자) · 수정 계약 반영 · 비로그인 공유 링크","startScreenId":"F3-01","screens":[{"id":"F3-01","route":"/projects","title":"프로젝트 목록","subtitle":"진행 중인 모든 프로젝트의 일정과 완료율을 한눈에 살펴봐요.","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1020,"headerActions":[{"label":"+ 새 프로젝트 만들기","variant":"primary","action":"overlay","target":"OV-NEW-PROJECT"}],"blocks":[{"type":"monthStrip","title":"12월 주요 일정 요약","items":[{"date":"12.09","label":"모드 스튜디오 2차 시안 마감","tone":"warning"},{"date":"12.12","label":"루나 룩북 촬영일 (D+3 셀렉)","tone":"secondary"},{"date":"12.18","label":"브라이트앱 1차 UI 시안 공유","tone":"primary"},{"date":"12.23","label":"브라이트앱 최종 납품","tone":"error"}]},{"type":"filterBar","filters":["전체 4","진행 중 3","완료 1","보관 0"],"active":"전체 4","searchPlaceholder":"프로젝트명, 거래처, 직군 검색"},{"type":"cardGrid","columns":3,"cards":[{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobBadge":"디자이너","statusBadge":{"text":"진행 중","tone":"success"},"progress":65,"amount":"4,500,000원","due":"마감 12.23","footerAction":{"label":"작업 보드 열기","target":"F3-02A"}},{"title":"모드 스튜디오 웹 리뉴얼","client":"모드 스튜디오","jobBadge":"디자이너","statusBadge":{"text":"시안 검수","tone":"info"},"progress":80,"amount":"3,300,000원","due":"마감 12.19","footerAction":{"label":"시안 피드백 보기","target":"F3-02C"}},{"title":"루나 코스메틱 룩북 촬영·보정","client":"루나 코스메틱","jobBadge":"사진가","statusBadge":{"text":"컷 셀렉 중","tone":"warning"},"progress":50,"amount":"2,800,000원","due":"마감 12.28","footerAction":{"label":"컷 셀렉 보드","target":"F3-02C"}},{"title":"아크랩스 디자인 시스템 구축","client":"아크랩스","jobBadge":"디자이너","statusBadge":{"text":"완료","tone":"neutral"},"progress":100,"amount":"5,200,000원","due":"완료 11.29","footerAction":{"label":"포트폴리오 초안 만들기","target":"F5-01"}}]}]},{"id":"F3-02A","route":"/projects/:id?tab=tasks","title":"프로젝트 상세 · ① 작업·일정","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1120,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"tasks"},"blocks":[{"type":"toolbar","leftViews":["칸반 보드","일정 달력","타임라인"],"activeView":"칸반 보드","rightActions":[{"label":"요구서로 채우기","variant":"secondary","action":"overlay","target":"OV-AI-MANAGER"},{"label":"+ 새 작업","variant":"primary","action":"overlay","target":"OV-TASK-DRAWER"}]},{"type":"kanban","columns":[{"title":"할 일 (2)","cards":[{"title":"온보딩 권한 안내 바텀시트 2안","meta":"선행: 컬러 확정 · 마감 12.15","tags":["공개 작업"],"target":"OV-TASK-DRAWER"},{"title":"개발팀 전달용 Figma 토큰 정리","meta":"체크리스트 0/4 · 마감 12.21","tags":["납품 준비"],"target":"OV-TASK-DRAWER"}]},{"title":"진행 중 (3)","cards":[{"title":"온보딩 5단계 핵심 화면 시안 제작","meta":"체크리스트 3/5 · 마감 12.14","tags":["핵심","공개 작업"],"target":"OV-TASK-DRAWER"},{"title":"소셜 로그인 3종 버튼 상태 정의","meta":"마감 12.12","tags":["UI 컴포넌트"],"target":"OV-TASK-DRAWER"},{"title":"사진 촬영일 + 3일 자동 셀렉 보정 (사진가 예시)","meta":"촬영일 12.12 + 3일 = 12.15","tags":["촬영일 연동"],"target":"OV-TASK-DRAWER"}]},{"title":"고객 확인 중 (1)","cards":[{"title":"와이어프레임 5단계 흐름도 v1.1","meta":"박민수 PM 확인 요청 · 12.08","tags":["확인 대기"],"target":"F3-02B"}]},{"title":"완료 (2)","cards":[{"title":"킥오프 미팅 및 요구사항 정리","meta":"완료 12.02","tags":["완료"],"target":"OV-TASK-DRAWER"},{"title":"레퍼런스 무드보드 및 컬러 팔레트 확정","meta":"완료 12.05","tags":["완료"],"target":"OV-TASK-DRAWER"}]}]}]},{"id":"F3-02B","route":"/projects/:id?tab=deliverables","title":"프로젝트 상세 · ② 납품·검수","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1040,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"deliverables"},"blocks":[{"type":"toolbar","leftText":"제출한 결과물 버전과 클라이언트의 승인·수정 요청 이력을 한곳에 보관해요.","rightActions":[{"label":"+ 새 결과물 버전 제출","variant":"primary","action":"overlay","target":"OV-DELIVERABLE-MODAL"}]},{"type":"twoCol","left":[{"type":"listCard","title":"결과물 버전 목록","rows":[{"title":"온보딩 UI 1차 시안 패키지 v1.2","meta":"2026.12.06 제출 · PDF, Figma 링크 · 첨부 3개","badge":{"text":"수정 요청 2건","tone":"warning"}},{"title":"온보딩 5단계 와이어프레임 v1.1","meta":"2026.12.04 제출 · PDF 12p","badge":{"text":"승인 완료","tone":"success"}},{"title":"브랜드 컬러·타이포 무드보드 v1.0","meta":"2026.12.02 제출 · PNG 4장","badge":{"text":"승인 완료","tone":"success"}}]}],"right":[{"type":"listCard","title":"승인 · 수정 피드백 분류 이력","rows":[{"title":"[계약 범위 내 수정] 가입 완료 화면 일러스트 여백 확대","meta":"박민수 PM · 12.06 16:40 · 반영 예정","badge":{"text":"수정 1회차","tone":"info"}},{"title":"[범위 외 추가 요청] 다크모드 온보딩 5화면 추가","meta":"박민수 PM · 12.06 16:45 · 추가 견적 협의 필요","badge":{"text":"범위 외","tone":"error"},"actions":[{"label":"추가 변경 협의 열기","action":"navigate","target":"F3-02D"}]},{"title":"[승인] 와이어프레임 5단계 동선 확정","meta":"박민수 PM · 12.04 11:15","badge":{"text":"승인됨","tone":"success"}}]}]}]},{"id":"F3-02C","route":"/projects/:id?tab=share","title":"프로젝트 상세 · ③ 대화·공유 (시안 핀 보드 · 사진 컷 셀렉)","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1220,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"share"},"blocks":[{"type":"shareStrip","link":"https://freelancehub.kr/share/br8k2m-onboarding","revisionSummary":"포함 수정 1 / 2회 사용 (잔여 1회)","actions":[{"label":"공유 링크 복사","variant":"secondary","action":"toast","target":"OV-TOAST-COPIED"},{"label":"비로그인 공유 화면 미리보기","variant":"primary","action":"navigate","target":"F3-04"}]},{"type":"twoCol","left":[{"type":"pinBoard","title":"디자이너 시안 선택 · 이미지 핀 피드백","subtitle":"클라이언트가 시안 위에 남긴 핀 댓글을 바로 확인하고 해결 표시해요.","variants":["A안 (미니멀 카드)","B안 (풀블리드 히어로)"],"selectedVariant":"A안 (미니멀 카드)","pins":[{"num":1,"x":"28%","y":"32%","author":"박민수 PM","text":"헤드라인 폰트 크기를 2px만 키워 주세요."},{"num":2,"x":"66%","y":"68%","author":"박민수 PM","text":"하단 다음 버튼 문구를 \"바로 시작하기\"로 변경 희망합니다."}]},{"type":"photoSelect","title":"사진 컷 셀렉 보드 (사진가 프로젝트 전용 UI)","subtitle":"기본 제공 20컷 · 현재 선택 23컷 · 초과 3컷 (+90,000원 자동 계산)","included":20,"selected":23,"unitPrice":"30,000원/컷","extraTotal":"+90,000원","cuts":["IMG_0104 ✓","IMG_0112 ✓","IMG_0118 ✓","IMG_0125","IMG_0131 ✓","IMG_0142 ✓"]}],"right":[{"type":"chatBox","title":"실시간 프로젝트 대화","messages":[{"sender":"박민수 PM","time":"10:12","text":"1차 시안 A안 방향이 아주 좋습니다. 핀 2곳만 반영 부탁드려요."},{"sender":"김서연 (나)","time":"10:18","text":"확인했습니다! 오늘 오후 5시까지 반영해서 v1.3 올릴게요."},{"sender":"박민수 PM","time":"10:25","text":"혹시 앱스토어용 스크린샷 3장도 같이 작업 가능할까요?","canPromoteToTask":true}],"promoteAction":{"label":"이 메시지 → 작업 등록","action":"overlay","target":"OV-TASK-DRAWER"}}]}]},{"id":"F3-02D","route":"/projects/:id?tab=billing","title":"프로젝트 상세 · ④ 청구·계약","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1060,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"billing"},"blocks":[{"type":"twoCol","left":[{"type":"listCard","title":"지급 단계별 청구 현황","headerAction":{"label":"수정 계약 반영","variant":"secondary","action":"navigate","target":"F3-03"},"rows":[{"title":"1차 선금 (50%) · 2,250,000원","meta":"예정일 2026.12.05 · INV-2026-038 입금 완료","badge":{"text":"입금 완료","tone":"success"},"target":"F4-03"},{"title":"2차 잔금 (50%) · 2,250,000원","meta":"예정일 2026.12.26 · 검수 완료 후 청구","badge":{"text":"청구 전","tone":"neutral"},"actions":[{"label":"인보이스 만들기","action":"navigate","target":"F4-02"}]}]},{"type":"listCard","title":"추가 요청 · 변경 협의","rows":[{"title":"다크모드 온보딩 5화면 추가 제작","meta":"추가 견적 750,000원 · 일정 +3일 제안 · 고객 확인 대기","badge":{"text":"협의 중","tone":"warning"}}]}],"right":[{"type":"statusCard","badge":{"text":"계약서 연결됨","tone":"success"},"title":"연결된 계약서","body":"브라이트앱 온보딩 UI 디자인 용역 계약서 v2 (2026.12.01 ~ 12.23)","meta":[{"k":"총 계약 금액","v":"4,500,000원"},{"k":"기청구 / 입금 완료","v":"2,250,000원"},{"k":"남은 청구 금액","v":"2,250,000원"}],"actions":[{"label":"계약서 상세","variant":"secondary","action":"navigate","target":"F2-03"},{"label":"수정 계약으로 교체","variant":"primary","action":"navigate","target":"F3-03"},{"label":"계약 연결 해제","variant":"destructive","action":"overlay","target":"OV-REVOKE-CONFIRM"}]}]}]},{"id":"F3-02E","route":"/projects/:id?tab=tools","title":"프로젝트 상세 · ⑤ 업무 도구 (공통 3종 + 직군별 전용 10종 통합)","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1180,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"tools"},"blocks":[{"type":"toolUnified","description":"모든 공통·직군별 도구는 [요약 + 기록 목록 + \"+ 새 기록\" 우측 슬라이드 드로어 + 클라이언트 확인 상태] 하나의 패턴으로 동작해요.","tools":[{"id":"data_request","group":"공통","title":"고객 자료 요청","summary":"대기 1건 · 수신 완료 2건","status":"고객 확인 대기","sample":"브랜드 로고 AI 원본 및 폰트 라이선스 전달 요청 (마감 12.10)"},{"id":"requirement","group":"공통","title":"요구사항 목록","summary":"합의 완료 6건 · 검토 중 1건","status":"합의 완료","sample":"온보딩 5단계 모바일 반응형 지원 및 다크모드 제외"},{"id":"change","group":"공통","title":"결정·변경 요청","summary":"승인 1건 · 확인 대기 1건","status":"고객 확인 대기","sample":"결제 화면 약관 동의 단계 추가 (+2일 일정 조정)"},{"id":"developer_preview","group":"개발","title":"웹·앱 테스트 전달","summary":"v2.4.1 전달됨 · 확인 대기 1건","status":"고객 확인 대기","sample":"스테이징 웹 빌드 v2.4.1 (HTTPS 미리보기 링크 포함)"},{"id":"handover","group":"개발","title":"운영·배포 인수인계","summary":"4항목 중 3항목 확인 완료","status":"사실 확인 완료","sample":"GitHub 저장소 권한 이관 · 도메인 DNS · 운영 매뉴얼"},{"id":"education_brief","group":"교육","title":"교육 의뢰서","summary":"합의 완료 · 25명 대상","status":"합의 완료","sample":"AI 프로덕트 디자인 실무 워크숍 (실습 포함, 6시간)"},{"id":"lesson","group":"교육","title":"회차별 강의 일정","summary":"총 4회차 중 2회 완료","status":"합의 완료","sample":"3회차: 디자인 시스템 토큰 실습 (12.16 14:00~17:00)"},{"id":"materials","group":"교육","title":"교안 검수·이용 조건","summary":"교안 v1.2 검수 승인됨","status":"합의 완료","sample":"사내 교육 한정 배포 허용 · 외부 재배포 및 녹화 불가"},{"id":"delivery_log","group":"교육","title":"강의 실시 확인·추가 비용","summary":"2회차 실시 확인 · 추가 0원","status":"사실 확인 완료","sample":"2회차 180분 정상 진행 · 현장 실습 Q&A 완료"},{"id":"interpreter_brief","group":"통역","title":"통역 의뢰서","summary":"한-영 순차통역 · 확정","status":"합의 완료","sample":"2026 파트너스 서밋 기조연설 및 패널 토크 (코엑스)"},{"id":"interpreter_session","group":"통역","title":"통역 실시·연장 확인","summary":"계약 240분 · 연장 30분","status":"사실 확인 완료","sample":"실제 13:00~17:30 진행 · 연장 30분(+150,000원) 확인"},{"id":"scope","group":"컨설팅","title":"과업 범위 합의서","summary":"산출물 3종 · 범위 확정","status":"합의 완료","sample":"온보딩 퍼널 진단 보고서 · 개선 와이어프레임 · 지표 설계"},{"id":"advisory","group":"컨설팅","title":"자문 회차·시간 관리","summary":"잔여 4회 / 총 8회 (12시간)","status":"사실 확인 완료","sample":"4회차 주간 자문 90분 완료 · 실험 지표 리뷰"}],"activeToolId":"developer_preview","newRecordTarget":"OV-TOOL-DRAWER"}]},{"id":"F3-02F","route":"/projects/:id?tab=members","title":"프로젝트 상세 · ⑥ 참여자","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":980,"projectHeader":{"title":"브라이트앱 온보딩 UI 리뉴얼","client":"주식회사 브라이트앱","jobType":"디자이너","status":{"text":"진행 중","tone":"success"},"metrics":[{"label":"완료율","value":"65% (5/8)"},{"label":"납기","value":"2026.12.23 (D-16)"},{"label":"지급 조건","value":"선금 50% · 잔금 50%"},{"label":"미수액","value":"2,250,000원"},{"label":"환산 일당","value":"281,250원/일"}],"collabBanner":"클라이언트 연결됨 (박민수 PM) · 마지막 확인 1시간 전","portfolioBanner":"프로젝트 완료 시 검증 포트폴리오 초안을 바로 만들 수 있어요.","tabs":[{"id":"tasks","label":"작업·일정","target":"F3-02A"},{"id":"deliverables","label":"납품·검수","target":"F3-02B"},{"id":"share","label":"대화·공유","target":"F3-02C"},{"id":"billing","label":"청구·계약","target":"F3-02D"},{"id":"tools","label":"업무 도구","target":"F3-02E"},{"id":"members","label":"참여자","target":"F3-02F"}],"activeTab":"members"},"blocks":[{"type":"toolbar","leftText":"클라이언트 담당자와 외부 검수자를 초대하고, 금액 열람·승인 권한을 세밀하게 나눠요.","rightActions":[{"label":"+ 클라이언트·검수자 초대","variant":"primary","action":"overlay","target":"OV-INVITE-MODAL"}]},{"type":"table","columns":["이름 · 이메일","역할","권한 범위","상태","관리"],"rows":[{"cells":["김서연 · seoyeon@studio.kr","담당 프리랜서","전체 관리 · 청구 · 설정",{"badge":"활성","tone":"success"},"본인"]},{"cells":["박민수 · minsu@brightapp.kr","클라이언트 담당자","일정·결과물 승인 · 금액 열람",{"badge":"연결됨","tone":"success"},{"button":"권한 해제","target":"OV-REVOKE-CONFIRM"}]},{"cells":["이지은 · jieun@brightapp.kr","외부 검수자","시안 핀 댓글 · 검수 의견 (금액 비공개)",{"badge":"초대 수락됨","tone":"info"},{"button":"권한 해제","target":"OV-REVOKE-CONFIRM"}]}]}]},{"id":"F3-03","route":"/projects/:id/revise","title":"수정 계약 반영","subtitle":"기존에 청구·입금된 금액을 자동으로 이월하고, 바뀐 계약 조건에 맞춰 남은 지급 단계를 조정해요.","shell":"freelancer","activeNav":"nav-projects","width":1440,"height":1000,"headerActions":[{"label":"프로젝트로 돌아가기","variant":"secondary","action":"navigate","target":"F3-02D"},{"label":"수정 계약 조건 적용하기","variant":"primary","action":"navigate","target":"F3-02D"}],"blocks":[{"type":"compareCards","beforeTitle":"기존 계약 (v2)","beforeItems":[{"k":"총 계약 금액","v":"4,500,000원"},{"k":"납기일","v":"2026.12.23"},{"k":"수정 횟수","v":"2회"},{"k":"기청구·입금 완료","v":"2,250,000원 (자동 이월)"}],"afterTitle":"수정 계약 (v3 · 다크모드 범위 추가)","afterItems":[{"k":"새 계약 금액","v":"5,250,000원 (+750,000원)"},{"k":"새 납기일","v":"2026.12.26 (+3일)"},{"k":"수정 횟수","v":"3회"},{"k":"조정된 잔금 단계","v":"2차 잔금 3,000,000원 (12.29 예정)"}]}]},{"id":"F3-04","route":"/share/:token","title":"클라이언트 공유 링크 (비로그인)","subtitle":"회원가입이나 로그인 없이 프로젝트 진행도, 시안 핀 댓글, 사진 셀렉, 인보이스 PDF를 확인해요.","shell":"public","width":1440,"height":1180,"headerActions":[{"label":"결과물 ZIP 받기","variant":"secondary","action":"toast","target":"OV-TOAST-DOWNLOAD"},{"label":"인보이스 PDF 받기","variant":"primary","action":"toast","target":"OV-TOAST-DOWNLOAD"}],"blocks":[{"type":"kpiRow","items":[{"label":"전체 진행률","value":"65%","note":"납기 2026.12.23","tone":"primary"},{"label":"남은 수정 횟수","value":"1회 남음","note":"총 2회 중 1회 사용","tone":"warning"},{"label":"공개 결과물","value":"3건","note":"최신 v1.2 검수 요청","tone":"success"}]},{"type":"twoCol","left":[{"type":"pinBoard","title":"시안 선택 · 이미지 핀 댓글 남기기","subtitle":"시안 이미지를 클릭해 핀을 꽂고 바로 수정 의견을 남길 수 있어요.","variants":["A안 (추천)","B안"],"selectedVariant":"A안 (추천)","pins":[{"num":1,"x":"28%","y":"32%","author":"박민수 PM","text":"헤드라인 크기 +2px 조정 요청"},{"num":2,"x":"66%","y":"68%","author":"박민수 PM","text":"CTA 버튼 문구 \"바로 시작하기\""}]}],"right":[{"type":"photoSelect","title":"사진 셀렉 (초과 컷수 자동 계산)","subtitle":"기본 20컷 포함 · 현재 23컷 선택 · 초과 3컷 (+90,000원)","included":20,"selected":23,"unitPrice":"30,000원/컷","extraTotal":"+90,000원","cuts":["IMG_0104 ✓","IMG_0112 ✓","IMG_0118 ✓","IMG_0125","IMG_0131 ✓","IMG_0142 ✓"]},{"type":"formCard","title":"공개 작업 피드백 · 수정 요청 보내기","fields":[{"label":"작성자 이름","value":"박민수 (브라이트앱)"},{"label":"피드백 내용","value":"A안으로 확정하고, 핀 남긴 2곳만 반영 부탁드립니다."}],"actions":[{"label":"이 시안 승인하기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"수정 요청 보내기 (잔여 1회)","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"}]}]}]}],"overlays":[{"id":"OV-NEW-PROJECT","kind":"modal","title":"새 프로젝트 만들기","subtitle":"필수 5가지만 입력하면 바로 시작할 수 있어요. 직군별 업무 도구는 아래 고급 설정에서 바꿀 수 있어요.","fields":[{"label":"1. 프로젝트명 (필수)","value":"모드 스튜디오 모바일 앱 UI"},{"label":"2. 거래처 (필수)","value":"모드 스튜디오"},{"label":"3. 직군 (필수 · 10개 지원)","value":"디자이너"},{"label":"4. 계약 금액 (필수)","value":"3,800,000원"},{"label":"5. 시작일 / 마감일 (필수)","value":"2026.12.10 ~ 2027.01.10"},{"label":"지급 조건","value":"50 : 50 (선금 1,900,000원 · 잔금 1,900,000원)"}],"collapsedSection":"고급 설정 (접힘): 직군별 업무 도구 켜기/끄기 (기본 3종 + 직군 추천 도구 자동 적용)","actions":[{"label":"프로젝트 만들기","variant":"primary","action":"navigate","target":"F3-02A"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-TASK-DRAWER","kind":"drawer","title":"작업 상세 · 온보딩 5단계 핵심 화면 시안 제작","subtitle":"체크리스트, 선행 작업 연결, 촬영일+N일 자동 일정 계산을 관리해요.","fields":[{"label":"상태","value":"진행 중"},{"label":"마감일","value":"2026.12.14 (선행: 컬러·타이포 확정)"},{"label":"촬영일 기준 자동 마감 (사진가 옵션)","value":"촬영일(12.12) + 3일 = 12.15"},{"label":"체크리스트 (3/5)","value":"✓ 스플래시  ✓ 로그인  ✓ 관심사 선택  ☐ 알림 권한  ☐ 완료 화면"},{"label":"클라이언트 공유 공개 여부","value":"공유 링크에 표시함"}],"actions":[{"label":"작업 저장","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"작업 삭제","variant":"destructive","action":"overlay","target":"OV-REVOKE-CONFIRM"}]},{"id":"OV-TOOL-DRAWER","kind":"drawer","title":"+ 새 기록 작성 · 웹·앱 테스트 전달","subtitle":"기록을 저장하고 클라이언트에게 확인 요청을 보낼 수 있어요.","fields":[{"label":"기록 제목","value":"스테이징 웹 빌드 v2.4.2 전달"},{"label":"대상 기기 · 전달 방식","value":"웹 브라우저 · HTTPS 미리보기 링크"},{"label":"확인할 화면·경로","value":"/onboarding, /signup, /settings"},{"label":"미리보기 URL","value":"https://staging.brightapp.kr/v242"},{"label":"클라이언트 확인 요청","value":"저장 후 바로 확인 요청 보내기"}],"actions":[{"label":"저장하고 확인 요청","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"초안만 저장","variant":"secondary","action":"close"}]},{"id":"OV-DELIVERABLE-MODAL","kind":"modal","title":"새 결과물 버전 제출","fields":[{"label":"버전 제목","value":"온보딩 UI 시안 v1.3 (핀 피드백 반영)"},{"label":"첨부 파일 / 링크","value":"onboarding_v1.3.pdf · Figma 프로토타입 링크"},{"label":"클라이언트 안내 메모","value":"헤드라인 크기와 하단 CTA 문구 반영 완료했습니다."}],"actions":[{"label":"결과물 제출하기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-INVITE-MODAL","kind":"modal","title":"클라이언트 · 외부 검수자 초대","fields":[{"label":"초대할 이메일","value":"designer.lead@brightapp.kr"},{"label":"역할","value":"외부 검수자 (금액·인보이스 비공개)"},{"label":"허용 권한","value":"시안 핀 피드백 · 결과물 검수 의견 작성"}],"actions":[{"label":"초대 링크 만들고 메일 보내기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-REVOKE-CONFIRM","kind":"confirm","title":"정말 권한(또는 연결)을 해제할까요?","body":"해제하면 해당 참여자는 이 프로젝트 화면에 더 이상 접근할 수 없어요. 기존 대화와 승인 기록은 그대로 남아요.","actions":[{"label":"해제하기","variant":"destructive","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-TOAST-DOWNLOAD","kind":"toast","tone":"info","text":"PDF 파일 내려받기를 시작했어요."}]},{"id":"flow-4","pageName":"04. 정산 Flow","title":"정산 Flow","description":"인보이스 목록 · 인보이스 작성/수정 · 인보이스 상세(발행·PDF·부분 입금·입금확인서·취소/재발행) · 서류·정산","startScreenId":"F4-01","screens":[{"id":"F4-01","route":"/invoices","title":"인보이스 목록","subtitle":"발행한 청구서와 입금 현황을 한눈에 보고, 새 인보이스를 바로 작성해요.","shell":"freelancer","activeNav":"nav-invoices","width":1440,"height":1020,"headerActions":[{"label":"+ 새 인보이스 작성","variant":"primary","action":"navigate","target":"F4-02"}],"blocks":[{"type":"sectionTabs","tabs":[{"label":"인보이스","active":true,"target":"F4-01"},{"label":"서류·정산","active":false,"target":"F4-04"}]},{"type":"kpiRow","items":[{"label":"12월 입금 완료","value":"4,200,000원","note":"3건 완납","tone":"success","mono":true},{"label":"미수금 (청구 중)","value":"1,650,000원","note":"2건 대기","tone":"warning","mono":true},{"label":"청구 가능 단계","value":"2,250,000원","note":"브라이트앱 잔금","tone":"primary","mono":true,"target":"F4-02"},{"label":"기한 초과","value":"550,000원","note":"아크랩스 D+2","tone":"error","mono":true,"target":"F4-03"}]},{"type":"filterBar","filters":["전체 6","초안 1","발행됨 2","부분 입금 1","입금 완료 2"],"active":"전체 6","searchPlaceholder":"인보이스 번호, 거래처, 프로젝트 검색 (2026년 12월)"},{"type":"table","columns":["문서 번호","거래처 · 프로젝트","청구 금액 (세후)","입금 기한","상태","작업"],"rows":[{"cells":["INV-2026-041","모드 스튜디오 · 웹 리뉴얼 중도금","1,100,000원","2026.12.10",{"badge":"부분 입금","tone":"info"},{"button":"상세 보기","target":"F4-03"}],"rowTarget":"F4-03"},{"cells":["INV-2026-040","브라이트앱 · 온보딩 UI 1차 선금","2,250,000원","2026.12.05",{"badge":"입금 완료","tone":"success"},{"button":"입금확인서","target":"OV-RECEIPT-PREVIEW"}],"rowTarget":"F4-03"},{"cells":["INV-2026-039","아크랩스 · 추가 시안 정산","550,000원","2026.12.05",{"badge":"기한 초과","tone":"error"},{"button":"안내 복사","target":"OV-TOAST-COPIED"}],"rowTarget":"F4-03"},{"cells":["INV-2026-042 (초안)","루나 코스메틱 · 룩북 촬영 잔금","1,650,000원","2026.12.28",{"badge":"초안","tone":"neutral"},{"button":"계속 작성","target":"F4-02"}],"rowTarget":"F4-02"}]}]},{"id":"F4-02","route":"/invoices/new","title":"인보이스 작성 · 수정","subtitle":"계약 지급 단계와 계약된 청구 항목을 한 번의 클릭으로 담고, 세금을 자동 계산해요.","shell":"freelancer","activeNav":"nav-invoices","width":1440,"height":1100,"headerActions":[{"label":"초안 저장","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"저장하고 미리보기","variant":"primary","action":"navigate","target":"F4-03"}],"blocks":[{"type":"twoCol","ratio":"7:5","left":[{"type":"quickAddBar","title":"계약 지급 단계 · 계약된 청구 항목 원클릭 추가","chips":["+ 브라이트앱 2차 잔금 (2,250,000원)","+ 루나 룩북 초과 컷 3컷 (90,000원)","+ 다크모드 추가 시안 합의 (750,000원)"]},{"type":"formCard","title":"청구 항목 및 세금 계산","fields":[{"label":"거래처 · 프로젝트","value":"주식회사 브라이트앱 · 브라이트앱 온보딩 UI 리뉴얼"},{"label":"입금 기한","value":"2026.12.26"},{"label":"항목 1","value":"온보딩 UI 리뉴얼 2차 잔금 (50%) · 2,250,000원"},{"label":"항목 2","value":"다크모드 온보딩 5화면 추가 제작 · 750,000원"},{"label":"세금 방식","value":"부가세 10% 별도 (+300,000원) / 프리랜서 원천징수 3.3% 전환 가능"},{"label":"최종 청구 합계","value":"3,300,000원 (공급가 3,000,000원 + 부가세 300,000원)"}]}],"right":[{"type":"invoiceDoc","docNumber":"INV-2026-043 (작성 중)","issuer":"김서연 스튜디오 (214-88-01924)","receiver":"주식회사 브라이트앱 (박민수 PM)","bank":"신한은행 110-482-901234 · 예금주 김서연","subtotal":"3,000,000원","tax":"300,000원 (부가세 10%)","total":"3,300,000원"}]}]},{"id":"F4-03","route":"/invoices/:id","title":"인보이스 상세","subtitle":"INV-2026-041 · 발행한 문서는 위변조 방지를 위해 수정할 수 없고, 필요 시 취소 후 재발행해요.","shell":"freelancer","activeNav":"nav-invoices","width":1440,"height":1120,"headerActions":[{"label":"청구 안내 메시지 복사","variant":"secondary","action":"toast","target":"OV-TOAST-COPIED"},{"label":"PDF 내려받기","variant":"secondary","action":"toast","target":"OV-TOAST-DOWNLOAD"},{"label":"부분 입금 기록","variant":"primary","action":"overlay","target":"OV-PARTIAL-PAY"},{"label":"취소 후 재발행","variant":"destructive","action":"overlay","target":"OV-CANCEL-INVOICE"}],"blocks":[{"type":"setupBanner","text":"완납 시 이 프로젝트의 정산 내역과 검증 포트폴리오 초안으로 바로 이어져요.","action":{"label":"포트폴리오 초안 보기","action":"navigate","target":"F5-01"}},{"type":"twoCol","ratio":"7:5","left":[{"type":"invoiceDoc","docNumber":"INV-2026-041 · 발행 완료","issuer":"김서연 스튜디오 (214-88-01924)","receiver":"모드 스튜디오 (정다현 대표)","bank":"신한은행 110-482-901234 · 예금주 김서연","subtotal":"1,000,000원","tax":"100,000원 (부가세 10%)","total":"1,100,000원"}],"right":[{"type":"listCard","title":"입금 기록 (부분 입금 600,000원 / 잔액 500,000원)","headerAction":{"label":"+ 입금 기록","variant":"primary","action":"overlay","target":"OV-PARTIAL-PAY"},"rows":[{"title":"1차 부분 입금 · 600,000원","meta":"2026.12.06 · 신한은행 계좌 입금 확인","badge":{"text":"확인됨","tone":"success"},"actions":[{"label":"입금확인서 PDF","action":"overlay","target":"OV-RECEIPT-PREVIEW"},{"label":"입금 취소","action":"toast","target":"OV-TOAST-SAVED"}]}]},{"type":"statusCard","badge":{"text":"발행 인보이스 보호","tone":"info"},"title":"문서 발행 및 재발행 규칙","body":"이미 발행한 인보이스는 금액과 항목을 직접 고칠 수 없어요. 금액 변경이 필요하면 취소 후 새 번호로 재발행하세요.","actions":[{"label":"서류·정산으로 이동","variant":"secondary","action":"navigate","target":"F4-04"}]}]}]},{"id":"F4-04","route":"/settlement","title":"서류·정산","subtitle":"기간별 수입 추이, 대금 지급 예정일, 세무 신고용 증빙 자료를 한 번에 내려받아요.","shell":"freelancer","activeNav":"nav-invoices","width":1440,"height":1120,"headerActions":[{"label":"조회 기간: 2026년 하반기","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"정산 내역 CSV 내보내기","variant":"primary","action":"toast","target":"OV-TOAST-DOWNLOAD"}],"blocks":[{"type":"sectionTabs","tabs":[{"label":"인보이스","active":false,"target":"F4-01"},{"label":"서류·정산","active":true,"target":"F4-04"}]},{"type":"twoCol","ratio":"7:5","left":[{"type":"barChart","title":"월별 입금 수입 (2026.07 ~ 2026.12)","bars":[{"label":"7월","amount":"3,100,000원","pct":58},{"label":"8월","amount":"4,800,000원","pct":88},{"label":"9월","amount":"3,600,000원","pct":66},{"label":"10월","amount":"5,400,000원","pct":100},{"label":"11월","amount":"3,550,000원","pct":65},{"label":"12월","amount":"4,200,000원","pct":78}]},{"type":"table","columns":["증빙 서류","거래처","발행일","금액","내려받기"],"rows":[{"cells":["입금확인서 · INV-2026-040","주식회사 브라이트앱","2026.12.05","2,250,000원",{"button":"PDF","target":"OV-RECEIPT-PREVIEW"}]},{"cells":["원천징수 정산서 · 11월분","아크랩스","2026.11.30","5,200,000원",{"button":"PDF","target":"OV-TOAST-DOWNLOAD"}]}]}],"right":[{"type":"listCard","title":"대금 지급 예정일 (직군 필터: 전체)","rows":[{"title":"12.10 · 모드 스튜디오 잔액","meta":"디자이너 · 500,000원","badge":{"text":"D-3","tone":"warning"},"target":"F4-03"},{"title":"12.26 · 브라이트앱 2차 잔금","meta":"디자이너 · 2,250,000원","badge":{"text":"예정","tone":"info"},"target":"F4-02"},{"title":"12.28 · 루나 코스메틱 촬영 잔금","meta":"사진가 · 1,650,000원","badge":{"text":"예정","tone":"info"},"target":"F4-02"}]}]}]}],"overlays":[{"id":"OV-PARTIAL-PAY","kind":"modal","title":"부분 입금 기록","fields":[{"label":"미수 잔액","value":"500,000원"},{"label":"이번 입금액","value":"500,000원"},{"label":"입금일","value":"2026.12.07"},{"label":"메모","value":"모드 스튜디오 잔액 계좌이체 확인"}],"actions":[{"label":"입금 기록하고 확인서 생성","variant":"primary","action":"overlay","target":"OV-RECEIPT-PREVIEW"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-RECEIPT-PREVIEW","kind":"modal","title":"입금확인서 PDF 미리보기","body":"발행자: 김서연 스튜디오 (214-88-01924)\n수신처: 주식회사 브라이트앱\n문서번호: RCP-2026-040\n입금 완료 금액: 2,250,000원 (2026.12.05 확인)","actions":[{"label":"PDF 내려받기","variant":"primary","action":"toast","target":"OV-TOAST-DOWNLOAD"}]},{"id":"OV-CANCEL-INVOICE","kind":"confirm","title":"INV-2026-041을 취소하고 새 인보이스를 만들까요?","body":"발행한 인보이스는 수정할 수 없어 취소 기록을 남긴 뒤 새 번호로 재발행해요.","actions":[{"label":"취소 후 재발행 작성","variant":"destructive","action":"navigate","target":"F4-02"},{"label":"유지하기","variant":"secondary","action":"close"}]}]},{"id":"flow-5","pageName":"05. 성장·매칭 Flow","title":"성장·매칭 Flow (프리랜서 성장 + 클라이언트 6개 화면 + 공개 페이지)","description":"검증 포트폴리오 · 공개 프로필 · 받은 의뢰 · 공개 단독 페이지 · 클라이언트 공간/전문가 찾기/의뢰·견적/대시보드/프로젝트 상세/팀·초대","startScreenId":"F5-01","screens":[{"id":"F5-01","route":"/portfolio","title":"검증 포트폴리오","subtitle":"완료된 프로젝트에서 초안을 만들어요. 카드마다 업로드한 사진 5장 이상을 골라야 공개할 수 있어요.","shell":"freelancer","activeNav":"nav-portfolio","width":1440,"height":1060,"headerActions":[{"label":"완료 프로젝트에서 초안 자동 생성","variant":"primary","action":"overlay","target":"OV-PORTFOLIO-DRAWER"}],"blocks":[{"type":"sectionTabs","tabs":[{"label":"검증 포트폴리오","active":true,"target":"F5-01"},{"label":"공개 프로필","active":false,"target":"F5-02"}]},{"type":"cardGrid","columns":3,"cards":[{"title":"아크랩스 디자인 시스템 구축","client":"아크랩스 (고객명 공개 동의)","jobBadge":"고객 확인","statusBadge":{"text":"전체 공개","tone":"success"},"photoCount":5,"progress":100,"amount":"2026.10 ~ 2026.11","due":"조회 128","footerAction":{"label":"편집 · 공개 설정","target":"OV-PORTFOLIO-DRAWER"},"secondaryAction":{"label":"공개 페이지 보기","target":"F5-04"}},{"title":"핀테크 모바일 결제 흐름 개선","client":"비공개 거래처","jobBadge":"기록 연결","statusBadge":{"text":"링크 공개","tone":"info"},"photoCount":6,"progress":100,"amount":"2026.08 ~ 2026.09","due":"조회 64","footerAction":{"label":"편집 · 공개 설정","target":"OV-PORTFOLIO-DRAWER"}},{"title":"모드 스튜디오 웹 리뉴얼 (초안)","client":"모드 스튜디오","jobBadge":"초안 준비","statusBadge":{"text":"비공개","tone":"neutral"},"photoCount":3,"progress":80,"amount":"진행 중 자동 연동","due":"동의 대기","footerAction":{"label":"사진 2장 더 필요","target":"OV-PORTFOLIO-PHOTOS-REQUIRED"}}]}]},{"id":"F5-02","route":"/client-profile","title":"공개 프로필","subtitle":"클라이언트가 전문가 찾기에서 확인하는 전문 서비스, 가격 기준, 착수 가능일을 관리해요.","shell":"freelancer","activeNav":"nav-portfolio","width":1440,"height":1060,"headerActions":[{"label":"+ 외부 작업물 추가","variant":"secondary","action":"overlay","target":"OV-EXTERNAL-WORK"},{"label":"프로필 저장","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"}],"blocks":[{"type":"sectionTabs","tabs":[{"label":"검증 포트폴리오","active":false,"target":"F5-01"},{"label":"공개 프로필","active":true,"target":"F5-02"}]},{"type":"twoCol","left":[{"type":"formCard","title":"서비스 · 가격 · 범위 안내","fields":[{"label":"전문 서비스 한 줄 소개","value":"B2B SaaS·모바일 앱 온보딩과 디자인 시스템을 설계하는 시니어 프로덕트 디자이너"},{"label":"가격 방식 · 시작 금액","value":"프로젝트 단위 · 3,000,000원부터"},{"label":"포함 범위","value":"핵심 화면 UI 시안, Figma 컴포넌트 라이브러리, 개발자 핸드오프"},{"label":"제외 범위","value":"프론트엔드 퍼블리싱, 3D 모션 영상, 상용 폰트 구매"},{"label":"기본 수정 횟수 · 착수 가능일","value":"시안 확정 전 2회 포함 · 2026.12.26부터 착수 가능"}]}],"right":[{"type":"listCard","title":"외부 작업물 (동의 확인 완료)","headerAction":{"label":"+ 외부 작업물","variant":"secondary","action":"overlay","target":"OV-EXTERNAL-WORK"},"rows":[{"title":"노션 스타일 SaaS 대시보드 개편","meta":"behance.net/seoyeon-studio · 외부 링크 공개 동의됨","badge":{"text":"외부 작업","tone":"neutral"}},{"title":"커머스 결제 전환율 개선 케이스 스터디","meta":"linkedin.com/in/seoyeon-kim · 공개 중","badge":{"text":"외부 작업","tone":"neutral"}}]}]}]},{"id":"F5-03","route":"/client-requests","title":"받은 의뢰","subtitle":"클라이언트가 직접 보낸 지정 의뢰를 확인하고, 협의 대화와 견적 버전을 발행해요.","shell":"freelancer","activeNav":"nav-requests","width":1440,"height":1040,"headerActions":[{"label":"+ 새 견적 버전 발행","variant":"primary","action":"overlay","target":"OV-QUOTE-ISSUE"}],"blocks":[{"type":"twoCol","ratio":"5:7","left":[{"type":"listCard","title":"받은 지정 의뢰 (2)","rows":[{"title":"모드 스튜디오 · 모바일 앱 v2 디자인 의뢰","meta":"예산 최대 4,000,000원 · 희망 마감 2027.01.20","badge":{"text":"견적 협의 중","tone":"warning"}},{"title":"그린테이블 · 브랜드 웹 리뉴얼 의뢰","meta":"예산 최대 3,200,000원 · 희망 마감 2027.01.30","badge":{"text":"새 의뢰","tone":"primary"}}]}],"right":[{"type":"statusCard","badge":{"text":"견적 v2 발행됨","tone":"info"},"title":"모드 스튜디오 · 모바일 앱 v2 디자인 의뢰","body":"요구사항: iOS/Android 온보딩 6화면 + 홈 대시보드 + 디자인 토큰 정리. 클라이언트가 v1 검토 후 다크모드 제외·일정 단축으로 v2를 요청했어요.","meta":[{"k":"견적 v1 (12.05)","v":"4,200,000원 · 4주 (다크모드 포함)"},{"k":"견적 v2 (12.07 · 최신)","v":"3,600,000원 · 3주 (라이트 모드 집중)"}],"actions":[{"label":"견적 v3 발행","variant":"primary","action":"overlay","target":"OV-QUOTE-ISSUE"},{"label":"클라이언트 수락 화면 보기","variant":"secondary","action":"navigate","target":"F5-07"}]}]}]},{"id":"F5-04","route":"/p/:slug","title":"공개 포트폴리오 단독 페이지 (비로그인)","subtitle":"링크 하나로 누구에게나 공유하는 검증 완료 포트폴리오 페이지예요.","shell":"public","width":1440,"height":1020,"headerActions":[{"label":"링크 복사","variant":"secondary","action":"toast","target":"OV-TOAST-COPIED"},{"label":"이 전문가에게 지정 의뢰하기","variant":"primary","action":"overlay","target":"OV-DIRECT-REQUEST"}],"blocks":[{"type":"publicPortfolio","freelancer":"김서연 · 프로덕트 디자이너","badges":["고객 확인 이력","실제 프로젝트 기록 연결"],"projectTitle":"아크랩스 디자인 시스템 구축","period":"2026.10.01 ~ 2026.11.29 (9주 · 정시 납품)","summary":"12개 핵심 컴포넌트와 라이트/다크 컬러 토큰을 Figma 변수와 코드 토큰으로 통일해, 신규 화면 제작 속도를 2배 높였어요.","photos":["01_컴포넌트_전체.png","02_색상_토큰.png","03_타이포그래피.png","04_모바일_화면.png","05_대시보드_적용.png"],"deliverables":["Figma 디자인 시스템 라이브러리","컬러·타이포 토큰 문서","개발자 핸드오프 가이드 PDF"],"clientQuote":"\"일정 공유가 명확하고 피드백 반영이 빨라 내부 개발팀과 마찰 없이 도입할 수 있었습니다.\" — 익명 클라이언트 (아크랩스 제품팀)"}]},{"id":"F5-05","route":"/client","title":"클라이언트 공간 선택 · 생성","subtitle":"소속 팀이나 회사별 작업 공간을 고르거나 새로 만들어요.","shell":"client","activeNav":"cnav-spaces","width":1440,"height":920,"headerActions":[{"label":"+ 새 클라이언트 공간 만들기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"}],"blocks":[{"type":"cardGrid","columns":3,"cards":[{"title":"모드 스튜디오","client":"팀원 4명 · 진행 프로젝트 2건","jobBadge":"관리자","statusBadge":{"text":"현재 공간","tone":"success"},"progress":100,"amount":"이번 달 진행 중","due":"의뢰 2건","footerAction":{"label":"이 공간으로 들어가기","target":"F5-08"}},{"title":"주식회사 브라이트앱","client":"팀원 3명 · 진행 프로젝트 1건","jobBadge":"프로젝트 담당","statusBadge":{"text":"활성","tone":"info"},"progress":100,"amount":"온보딩 UI 진행","due":"검수 대기 1건","footerAction":{"label":"이 공간으로 들어가기","target":"F5-08"}}]}]},{"id":"F5-06","route":"/client/experts","title":"전문가 찾기 (클라이언트)","subtitle":"실제 완료 기록과 고객 확인 배지를 바탕으로 검증된 프리랜서에게 바로 지정 의뢰를 보내요.","shell":"client","activeNav":"cnav-experts","width":1440,"height":1060,"blocks":[{"type":"filterBar","filters":["전체 분야","디자이너","개발자","영상","사진가","강사·교육","통역","컨설팅"],"active":"디자이너","searchPlaceholder":"키워드 · 최대 예산(예: 400만원) · 희망 마감일 필터"},{"type":"cardGrid","columns":3,"cards":[{"title":"김서연 · 프로덕트 디자이너","client":"고객 확인 포트폴리오 4건 · 정시 납품 100%","jobBadge":"고객 확인","statusBadge":{"text":"12.26 착수 가능","tone":"success"},"progress":100,"amount":"3,000,000원~","due":"수정 2회 포함","footerAction":{"label":"상세 · 지정 의뢰 보내기","target":"OV-DIRECT-REQUEST"},"secondaryAction":{"label":"공개 포트폴리오","target":"F5-04"}},{"title":"이준호 · 풀스택 웹·앱 개발자","client":"고객 확인 포트폴리오 6건 · React/FastAPI","jobBadge":"기록 연결","statusBadge":{"text":"즉시 착수 가능","tone":"success"},"progress":100,"amount":"4,500,000원~","due":"테스트 빌드 포함","footerAction":{"label":"상세 · 지정 의뢰 보내기","target":"OV-DIRECT-REQUEST"}},{"title":"최민지 · 룩북·제품 사진가","client":"고객 확인 포트폴리오 5건 · 컷 셀렉 보드 지원","jobBadge":"고객 확인","statusBadge":{"text":"12.18 착수 가능","tone":"info"},"progress":100,"amount":"1,800,000원~","due":"기본 20컷 포함","footerAction":{"label":"상세 · 지정 의뢰 보내기","target":"OV-DIRECT-REQUEST"}}]}]},{"id":"F5-07","route":"/client/inquiries","title":"의뢰 · 견적 관리 (클라이언트)","subtitle":"보낸 지정 의뢰의 협의 대화와 견적 버전을 비교하고, 확정 시 프로젝트를 바로 열어요.","shell":"client","activeNav":"cnav-inquiries","width":1440,"height":1040,"headerActions":[{"label":"다른 전문가 찾기","variant":"secondary","action":"navigate","target":"F5-06"}],"blocks":[{"type":"twoCol","ratio":"5:7","left":[{"type":"listCard","title":"보낸 의뢰 목록 (2)","rows":[{"title":"김서연 · 모바일 앱 v2 디자인 의뢰","meta":"견적 v2 도착 · 3,600,000원 · 3주","badge":{"text":"수락 대기","tone":"warning"}},{"title":"최민지 · 신제품 룩북 촬영 의뢰","meta":"협의 중 · 12.06 발송","badge":{"text":"답변 대기","tone":"neutral"}}]}],"right":[{"type":"compareCards","beforeTitle":"견적 v1 (12.05)","beforeItems":[{"k":"금액","v":"4,200,000원 (부가세 별도)"},{"k":"기간","v":"4주 (다크모드 포함)"},{"k":"지급 조건","v":"선금 50% · 잔금 50%"}],"afterTitle":"견적 v2 (12.07 · 최신 제안)","afterItems":[{"k":"금액","v":"3,600,000원 (부가세 별도)"},{"k":"기간","v":"3주 (라이트 모드 집중)"},{"k":"지급 조건","v":"선금 50% · 잔금 50%"}],"primaryAction":{"label":"계약 확정 · 프로젝트 만들기","action":"overlay","target":"OV-ACCEPT-QUOTE"}}]}]},{"id":"F5-08","route":"/client/dashboard","title":"진행 프로젝트 목록 (클라이언트)","subtitle":"우리 팀이 진행 중인 프로젝트와 지금 확인·승인해야 할 요청을 한 화면에서 봐요.","shell":"client","activeNav":"cnav-projects","width":1440,"height":1080,"headerActions":[{"label":"전문가 찾기","variant":"primary","action":"navigate","target":"F5-06"}],"blocks":[{"type":"twoCol","ratio":"7:5","left":[{"type":"listCard","title":"진행 중 프로젝트 (2)","rows":[{"title":"모드 스튜디오 웹 리뉴얼 (담당: 김서연)","meta":"완료 80% · 2차 시안 검수 요청 도착 · 마감 12.19","badge":{"text":"검수 필요","tone":"warning"},"target":"F5-09"},{"title":"루나 룩북 촬영·보정 (담당: 최민지)","meta":"완료 50% · 원본 컷 셀렉 대기 · 마감 12.28","badge":{"text":"셀렉 대기","tone":"info"},"target":"F5-09"}]},{"type":"calendar","monthLabel":"2026년 12월 · 통합 일정","controls":["이전 달","오늘","다음 달"],"filters":["전체","공유 마감","주요 일정"],"activeFilter":"전체","events":[{"day":9,"title":"시안 검수","kind":"task","tone":"warning"},{"day":12,"title":"룩북 촬영","kind":"milestone","tone":"secondary"},{"day":19,"title":"최종 납품","kind":"task","tone":"primary"}],"dayClickTarget":"F5-09"}],"right":[{"type":"actionQueue","title":"클라이언트 협업 요청함 (3)","items":[{"title":"웹 리뉴얼 2차 시안 v1.2 승인 또는 수정 요청","meta":"김서연 · 시안 핀 2건 반영","badge":{"text":"검수","tone":"warning"},"target":"F5-09"},{"title":"공유 일정 제안 확인 (+2일 일정 조정)","meta":"김서연 · 다크모드 추가 협의","badge":{"text":"일정 확인","tone":"info"},"target":"F5-09"},{"title":"INV-2026-041 중도금 잔액 확인","meta":"500,000원 · 기한 12.10","badge":{"text":"정산","tone":"primary"},"target":"F5-09"}]}]}]},{"id":"F5-09","route":"/client/projects/:id","title":"클라이언트 프로젝트 상세 (7개 탭 통합)","subtitle":"모드 스튜디오 웹 리뉴얼 · 개요, 일정 수락, 시안 핀 검수, 대화, 정산, 참여자, 업무 도구를 한곳에서 처리해요.","shell":"client","activeNav":"cnav-projects","width":1440,"height":1140,"headerActions":[{"label":"결과물 승인하기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"수정 요청 보내기","variant":"secondary","action":"toast","target":"OV-TOAST-SAVED"}],"blocks":[{"type":"sectionTabs","tabs":["개요","일정·작업","결과물·검수","대화·자료","계약·정산","참여자","업무 도구"],"active":"결과물·검수"},{"type":"kpiRow","items":[{"label":"진행률","value":"80%","note":"납기 12.19","tone":"primary"},{"label":"내 필요 행동","value":"2건","note":"시안 검수 · 일정 수락","tone":"warning"},{"label":"확정 견적","value":"3,300,000원","note":"잔여 500,000원","tone":"success","mono":true},{"label":"남은 수정 횟수","value":"1 / 2회","note":"1차 수정 반영 완료","tone":"info"}]},{"type":"twoCol","left":[{"type":"pinBoard","title":"결과물 · 시안 핀 검수","subtitle":"승인하거나 수정할 위치에 핀을 남겨 담당 프리랜서에게 바로 전달해요.","variants":["홈 리뉴얼 v1.2","모바일 상세 v1.2"],"selectedVariant":"홈 리뉴얼 v1.2","pins":[{"num":1,"x":"34%","y":"28%","author":"정다현 대표","text":"상단 브랜드 문구 가독성이 좋아요."},{"num":2,"x":"70%","y":"62%","author":"이지은 검수자","text":"푸터 연락처 번호만 새 번호로 교체 부탁해요."}]}],"right":[{"type":"listCard","title":"공유 일정 수락 · 변경 합의 · 업무 도구 확인","rows":[{"title":"[일정·작업] 최종 납품일 12.19 → 12.21 조정 제안","meta":"김서연 제안 · 추가 페이지 1장 포함","badge":{"text":"수락 대기","tone":"warning"},"actions":[{"label":"일정 수락","action":"toast","target":"OV-TOAST-SAVED"}]},{"title":"[계약·정산] 추가 견적 +350,000원 변경 합의","meta":"상세 페이지 1장 추가","badge":{"text":"합의 대기","tone":"info"},"actions":[{"label":"합의 승인","action":"toast","target":"OV-TOAST-SAVED"}]},{"title":"[업무 도구] 웹 테스트 빌드 v2.4.1 전달 확인","meta":"스테이징 링크 검증 요청","badge":{"text":"확인 대기","tone":"warning"},"actions":[{"label":"확인 완료","action":"toast","target":"OV-TOAST-SAVED"}]},{"title":"[참여자] 외부 검수자 초대 · 세부 권한 관리","meta":"금액 열람 제외 검수자 1명 참여 중","badge":{"text":"권한 설정","tone":"neutral"},"target":"F5-10"}]}]}]},{"id":"F5-10","route":"/client/team","title":"공간 · 팀 설정 (클라이언트)","subtitle":"팀원 역할과 초대 링크를 관리해요. 필요할 때만 담당자 변경을 요청할 수 있어요.","shell":"client","activeNav":"cnav-team","width":1440,"height":980,"headerActions":[{"label":"초대 수락 화면 미리보기","variant":"secondary","action":"navigate","target":"F5-11"},{"label":"+ 팀원 초대 링크 만들기","variant":"primary","action":"toast","target":"OV-TOAST-COPIED"}],"blocks":[{"type":"table","columns":["팀원","역할","금액 열람","상태","관리"],"rows":[{"cells":["정다현 · dahyun@modestudio.kr","공간 관리자","허용",{"badge":"활성","tone":"success"},"대표 담당"]},{"cells":["박민수 · minsu@modestudio.kr","프로젝트 담당자","허용",{"badge":"활성","tone":"success"},{"button":"담당자 변경 요청","target":"OV-TOAST-SAVED"}]},{"cells":["이지은 · jieun@modestudio.kr","검수자","비공개",{"badge":"초대됨","tone":"info"},{"button":"권한 해제","target":"OV-REVOKE-CONFIRM"}]}]}]},{"id":"F5-11","route":"/client/invite","title":"클라이언트 초대 수락","subtitle":"초대받은 공간과 내 권한 범위를 미리 확인한 뒤 참여해요.","shell":"auth","width":1440,"height":880,"hero":{"eyebrow":"팀 초대","headline":"모드 스튜디오 작업 공간에 초대받았어요.","subcopy":"정다현님이 이지은님을 [외부 검수자]로 초대했어요.","bullets":["허용 권한: 결과물 확인, 시안 핀 댓글, 검수 의견 작성","제한 범위: 계약 금액과 인보이스는 표시되지 않아요"]},"blocks":[{"type":"statusCard","badge":{"text":"초대 유효","tone":"success"},"title":"초대 내용 미리보기","body":"수락하면 바로 모드 스튜디오의 진행 프로젝트 검수 화면으로 이동해요.","meta":[{"k":"작업 공간","v":"모드 스튜디오"},{"k":"초대한 사람","v":"정다현 (공간 관리자)"},{"k":"부여 역할","v":"외부 검수자 (금액 비공개)"}],"actions":[{"label":"초대 수락하고 프로젝트 보기","variant":"primary","action":"navigate","target":"F5-09"},{"label":"거절하기","variant":"secondary","action":"navigate","target":"F5-05"}]}]}],"overlays":[{"id":"OV-PORTFOLIO-DRAWER","kind":"drawer","title":"포트폴리오 편집 · 공개 설정","subtitle":"카드마다 업로드한 사진 파일 5장 이상이 필요해요. 고객명과 피드백은 동의를 확인한 뒤 공개해요.","fields":[{"label":"프로젝트 제목","value":"아크랩스 디자인 시스템 구축"},{"label":"검증 배지","value":"고객 확인 완료 · 실제 프로젝트 기록 연결됨"},{"label":"공개 범위","value":"전체 공개 (전문가 찾기 노출)"},{"label":"사진 파일","value":"5 / 5장 업로드됨 · PNG·JPG·WEBP·GIF만 사진으로 계산"},{"label":"공개 준비 체크","value":"✓ 사진 5장  ✓ 기간·역할 요약  ✓ 결과물 설명"},{"label":"고객명 · 한마디 공개 동의","value":"✓ 고객명 공개 동의됨  ✓ 익명 한마디 노출 허용"}],"actions":[{"label":"저장하고 공개 URL 복사","variant":"primary","action":"navigate","target":"F5-04"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-PORTFOLIO-PHOTOS-REQUIRED","kind":"drawer","title":"사진을 2장 더 올려 주세요","subtitle":"이 포트폴리오 카드는 사진 파일이 3장이라 아직 공개할 수 없어요. 링크와 문서는 사진 수에 포함되지 않아요.","fields":[{"label":"선택한 사진","value":"3 / 5장 · 초안은 저장 가능"},{"label":"다음 단계","value":"프로젝트에 사진을 올린 뒤 이 카드의 결과물로 선택해 주세요."}],"actions":[{"label":"프로젝트에 사진 올리기","variant":"primary","action":"navigate","target":"F3-02C"},{"label":"닫기","variant":"secondary","action":"close"}]},{"id":"OV-EXTERNAL-WORK","kind":"drawer","title":"외부 작업물 추가 · 공개 동의","fields":[{"label":"작업물 제목","value":"SaaS 대시보드 디자인 개편"},{"label":"외부 링크 URL","value":"https://behance.net/seoyeon-studio/saas"},{"label":"권리·공개 확인","value":"✓ 본인이 참여한 작업물이며 포트폴리오 게시 권한이 있어요"}],"actions":[{"label":"외부 작업물 등록","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-QUOTE-ISSUE","kind":"modal","title":"새 견적 버전 발행 (v3)","fields":[{"label":"대상 의뢰","value":"모드 스튜디오 · 모바일 앱 v2 디자인"},{"label":"제안 금액","value":"3,600,000원 (부가세 별도)"},{"label":"예상 기간 · 지급 조건","value":"3주 · 선금 50% / 잔금 50%"},{"label":"포함 / 제외 범위 메모","value":"라이트 모드 10화면 포함, 다크모드 제외"}],"actions":[{"label":"견적 v3 보내기","variant":"primary","action":"toast","target":"OV-TOAST-SAVED"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-DIRECT-REQUEST","kind":"modal","title":"김서연 전문가에게 지정 의뢰 보내기","subtitle":"선택한 전문가에게만 비공개로 전달돼요.","fields":[{"label":"의뢰 제목","value":"모바일 앱 v2 온보딩 및 홈 화면 리뉴얼"},{"label":"최대 예산 · 희망 마감일","value":"4,000,000원 · 2027.01.20"},{"label":"프로젝트 요약 및 참고 자료","value":"기존 앱 사용자 이탈 구간 개선 및 Figma 컴포넌트 정리 희망"}],"actions":[{"label":"지정 의뢰 보내기","variant":"primary","action":"navigate","target":"F5-07"},{"label":"취소","variant":"secondary","action":"close"}]},{"id":"OV-ACCEPT-QUOTE","kind":"confirm","title":"견적 v2 (3,600,000원)로 계약을 확정하고 프로젝트를 만들까요?","body":"확정하면 프리랜서와 클라이언트 양쪽에 프로젝트와 지급 단계가 자동으로 생성돼요.","actions":[{"label":"계약 확정 · 프로젝트 만들기","variant":"primary","action":"navigate","target":"F5-09"},{"label":"다시 검토하기","variant":"secondary","action":"close"}]}]}]};

// ---------------------------------------------------------------------------
// Color & Style Helpers
// ---------------------------------------------------------------------------
function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const n = parseInt(clean, 16);
  return {
    r: ((n >> 16) & 255) / 255,
    g: ((n >> 8) & 255) / 255,
    b: (n & 255) / 255,
  };
}

function solid(hex, opacity = 1) {
  const p = { type: 'SOLID', color: hexToRgb(hex) };
  if (opacity < 1) p.opacity = opacity;
  return [p];
}

const C = SPEC.tokens.COLORS.light;

function toneColors(tone) {
  switch (tone) {
    case 'success':
      return { bg: C.successContainer, fg: C.onSuccessContainer, border: C.success };
    case 'warning':
      return { bg: C.warningContainer, fg: C.onWarningContainer, border: C.warning };
    case 'error':
      return { bg: C.errorContainer, fg: C.onErrorContainer, border: C.error };
    case 'primary':
      return { bg: C.surfaceContainer, fg: C.primary, border: C.primary };
    case 'secondary':
      return { bg: C.secondaryContainer, fg: C.onSecondaryContainer, border: C.secondary };
    case 'info':
      return { bg: C.surfaceContainerHigh, fg: C.primaryContainer, border: C.primaryContainer };
    default:
      return { bg: C.surfaceVariant, fg: C.onSurfaceVariant, border: C.outlineVariant };
  }
}

// ---------------------------------------------------------------------------
// Safe Font Resolver (detects installed Mac fonts, avoids unloaded-font crash)
// ---------------------------------------------------------------------------
const FONTS = {
  sans: { Regular: null, Medium: null, SemiBold: null, Bold: null },
  mono: { Regular: null, Medium: null, SemiBold: null, Bold: null },
};

async function resolveAndLoadFonts() {
  const available = await figma.listAvailableFontsAsync();
  const byFamily = new Map();
  for (const f of available) {
    const fam = f.fontName.family;
    if (!byFamily.has(fam)) byFamily.set(fam, new Set());
    byFamily.get(fam).add(f.fontName.style);
  }

  function pickFamily(candidates) {
    for (const fam of candidates) {
      if (byFamily.has(fam)) return fam;
    }
    const first = available[0] ? available[0].fontName.family : 'Inter';
    return first;
  }

  function pickStyle(fam, preferred) {
    const styles = byFamily.get(fam) || new Set(['Regular']);
    for (const s of preferred) {
      if (styles.has(s)) return { family: fam, style: s };
    }
    return { family: fam, style: Array.from(styles)[0] || 'Regular' };
  }

  const sansFam = pickFamily(['Noto Sans KR', 'Apple SD Gothic Neo', 'Pretendard', 'Inter']);
  const monoFam = pickFamily(['JetBrains Mono', 'SF Mono', 'Roboto Mono', 'Menlo', sansFam]);

  FONTS.sans.Regular = pickStyle(sansFam, ['Regular', 'Normal', 'Book']);
  FONTS.sans.Medium = pickStyle(sansFam, ['Medium', 'Regular']);
  FONTS.sans.SemiBold = pickStyle(sansFam, ['SemiBold', 'Semi Bold', 'Bold', 'Medium', 'Regular']);
  FONTS.sans.Bold = pickStyle(sansFam, ['Bold', 'SemiBold', 'Semi Bold', 'Regular']);

  FONTS.mono.Regular = pickStyle(monoFam, ['Regular', 'Medium']);
  FONTS.mono.Medium = pickStyle(monoFam, ['Medium', 'Regular']);
  FONTS.mono.SemiBold = pickStyle(monoFam, ['SemiBold', 'Semi Bold', 'Bold', 'Medium', 'Regular']);
  FONTS.mono.Bold = pickStyle(monoFam, ['Bold', 'SemiBold', 'Medium', 'Regular']);

  const unique = new Map();
  for (const group of [FONTS.sans, FONTS.mono]) {
    for (const fn of Object.values(group)) {
      unique.set(fn.family + '::' + fn.style, fn);
    }
  }
  for (const fn of unique.values()) {
    await figma.loadFontAsync(fn);
  }
  return { sansFam, monoFam };
}

function fontFor(weight = 400, mono = false) {
  const g = mono ? FONTS.mono : FONTS.sans;
  if (weight >= 700) return g.Bold;
  if (weight >= 600) return g.SemiBold;
  if (weight >= 500) return g.Medium;
  return g.Regular;
}

// ---------------------------------------------------------------------------
// Primitive Auto-Layout Builders (follows all Figma Plugin API sizing rules)
// ---------------------------------------------------------------------------
function makeAutoFrame(name, opts = {}) {
  const f = figma.createFrame();
  f.name = name;
  f.layoutMode = opts.dir || 'VERTICAL';
  f.primaryAxisSizingMode = opts.primarySizing || 'AUTO';
  f.counterAxisSizingMode = opts.counterSizing || 'AUTO';
  f.itemSpacing = opts.gap ?? 12;
  f.paddingTop = opts.pt ?? opts.p ?? 0;
  f.paddingRight = opts.pr ?? opts.p ?? 0;
  f.paddingBottom = opts.pb ?? opts.p ?? 0;
  f.paddingLeft = opts.pl ?? opts.p ?? 0;
  if (opts.align) f.counterAxisAlignItems = opts.align;
  if (opts.justify) f.primaryAxisAlignItems = opts.justify;
  if (opts.bg) f.fills = solid(opts.bg, opts.bgOpacity ?? 1);
  else f.fills = [];
  if (opts.border) {
    f.strokes = solid(opts.border);
    f.strokeWeight = opts.strokeWeight ?? 1;
  }
  if (opts.radius !== undefined) f.cornerRadius = opts.radius;
  if (opts.shadow) {
    f.effects = [{
      type: 'DROP_SHADOW',
      color: { r: 20 / 255, g: 27 / 255, b: 43 / 255, a: 0.06 },
      offset: { x: 0, y: 2 },
      radius: 8,
      spread: 0,
      visible: true,
      blendMode: 'NORMAL',
    }];
  }
  if (opts.width && opts.height) {
    f.resize(opts.width, opts.height);
    if (opts.dir === 'VERTICAL') {
      f.counterAxisSizingMode = 'FIXED';
      f.primaryAxisSizingMode = opts.fixedHeight ? 'FIXED' : 'AUTO';
    } else {
      f.primaryAxisSizingMode = 'FIXED';
      f.counterAxisSizingMode = opts.fixedHeight ? 'FIXED' : 'AUTO';
    }
  } else if (opts.width) {
    f.resize(opts.width, Math.max(40, opts.minHeight || 40));
    if (opts.dir === 'VERTICAL') {
      f.counterAxisSizingMode = 'FIXED';
      f.primaryAxisSizingMode = 'AUTO';
    } else {
      f.primaryAxisSizingMode = 'FIXED';
    }
  }
  return f;
}

function addChild(parent, child, fillH = false, fillV = false) {
  parent.appendChild(child);
  if (parent.layoutMode && parent.layoutMode !== 'NONE') {
    if (fillH) child.layoutSizingHorizontal = 'FILL';
    if (fillV) child.layoutSizingVertical = 'FILL';
  }
  return child;
}

function makeText(str, opts = {}) {
  const t = figma.createText();
  const fn = fontFor(opts.weight || 400, !!opts.mono);
  t.fontName = fn;
  t.fontSize = opts.size || 14;
  t.characters = String(str ?? '');
  t.fills = solid(opts.color || C.onSurface);
  if (opts.lineHeight) {
    t.lineHeight = { unit: 'PIXELS', value: opts.lineHeight };
  }
  if (opts.width) {
    t.resize(opts.width, Math.max(18, (opts.lineHeight || opts.size || 14) + 4));
    t.textAutoResize = 'HEIGHT';
  } else {
    t.textAutoResize = 'WIDTH_AND_HEIGHT';
  }
  return t;
}

// Track pending interactive links per page so every Figma Prototype reaction targets a same-page node
const pendingLinks = [];
const pageFrameRegistry = new Map(); // pageId -> Map(id -> { node, page, kind })
const allOverlaysById = new Map();
for (const fl of SPEC.flows) {
  for (const ov of fl.overlays) allOverlaysById.set(ov.id, ov);
}
const allScreensById = new Map();
for (const fl of SPEC.flows) {
  for (const sc of fl.screens) allScreensById.set(sc.id, { screen: sc, flow: fl });
}

let currentBuildPageId = null;

function registerInteraction(node, interaction) {
  if (!interaction || (!interaction.target && interaction.action !== 'close')) return;
  pendingLinks.push({
    pageId: currentBuildPageId,
    sourceNode: node,
    action: interaction.action || 'navigate',
    targetId: interaction.target || null,
    label: interaction.label || node.name,
  });
}

function makeBadge(text, tone = 'neutral') {
  const tc = toneColors(tone);
  const f = makeAutoFrame('Badge/' + text, {
    dir: 'HORIZONTAL',
    pt: 3, pb: 3, pl: 8, pr: 8,
    bg: tc.bg,
    radius: 6,
    align: 'CENTER',
  });
  addChild(f, makeText(text, { size: 11, weight: 600, color: tc.fg }));
  return f;
}

function makeButton(label, variant = 'secondary', interaction = null) {
  let bg = C.surfaceBright;
  let fg = C.onSurface;
  let border = C.outlineVariant;
  if (variant === 'primary') {
    bg = C.primary; fg = C.onPrimary; border = null;
  } else if (variant === 'destructive') {
    bg = C.errorContainer; fg = C.onErrorContainer; border = C.error;
  } else if (variant === 'ghost') {
    bg = C.surfaceContainerLow; fg = C.primary; border = null;
  }
  const b = makeAutoFrame('Button/' + label, {
    dir: 'HORIZONTAL',
    pt: 8, pb: 8, pl: 14, pr: 14,
    bg,
    border,
    radius: 8,
    align: 'CENTER',
    justify: 'CENTER',
    gap: 6,
  });
  addChild(b, makeText(label, { size: 13, weight: 600, color: fg }));
  if (interaction) registerInteraction(b, { ...interaction, label });
  return b;
}

function makeCard(name, width, opts = {}) {
  return makeAutoFrame(name, {
    dir: 'VERTICAL',
    width,
    p: opts.p ?? 20,
    gap: opts.gap ?? 12,
    bg: opts.bg || C.surfaceContainerLowest,
    border: opts.border || C.outlineVariant,
    radius: 12,
    shadow: true,
  });
}

function makeFieldRow(label, value, width) {
  const box = makeAutoFrame('Field/' + label, { dir: 'VERTICAL', gap: 4, width });
  addChild(box, makeText(label, { size: 12, weight: 500, color: C.onSurfaceVariant, width }));
  const inp = makeAutoFrame('Input', {
    dir: 'HORIZONTAL',
    width,
    pt: 9, pb: 9, pl: 12, pr: 12,
    bg: C.surfaceBright,
    border: C.outlineVariant,
    radius: 8,
    align: 'CENTER',
  });
  const isMono = /[0-9,]+원|202[0-9]\.[0-9]{2}/.test(String(value || ''));
  addChild(inp, makeText(value || '입력해 주세요', {
    size: 13,
    weight: 400,
    mono: isMono,
    color: value ? C.onSurface : C.outline,
    width: width - 24,
  }));
  addChild(box, inp, true);
  return box;
}

// ---------------------------------------------------------------------------
// Page 00: Design System & Component Library
// ---------------------------------------------------------------------------
async function buildDesignSystemPage(notify) {
  let page = figma.root.children.find(p => p.name === '00. Design System & Component Library');
  if (!page) {
    page = figma.createPage();
    page.name = '00. Design System & Component Library';
  } else {
    for (const c of [...page.children]) c.remove();
  }
  await figma.setCurrentPageAsync(page);
  notify(10, 'Figma Variables (Light/Dark) 및 Text/Paint Styles 생성 중...');

  // 1. Figma Variables Collection
  let collection = null;
  if (figma.variables && figma.variables.getLocalVariableCollectionsAsync) {
    const existing = await figma.variables.getLocalVariableCollectionsAsync();
    collection = existing.find(c => c.name === 'Freelance Hub Tokens');
    if (!collection) {
      collection = figma.variables.createVariableCollection('Freelance Hub Tokens');
    }
    const lightModeId = collection.modes[0].modeId;
    collection.renameMode(lightModeId, 'Light');
    let darkModeId = collection.modes[1] ? collection.modes[1].modeId : null;
    if (!darkModeId) {
      try { darkModeId = collection.addMode('Dark'); } catch (_) { darkModeId = null; }
    }
    const existingVars = await figma.variables.getLocalVariablesAsync('COLOR');
    const byName = new Map(existingVars.map(v => [v.name, v]));

    for (const [key, lightHex] of Object.entries(SPEC.tokens.COLORS.light)) {
      const varName = 'color/' + key;
      let v = byName.get(varName);
      if (!v) {
        v = figma.variables.createVariable(varName, collection, 'COLOR');
      }
      v.setValueForMode(lightModeId, hexToRgb(lightHex));
      if (darkModeId && SPEC.tokens.COLORS.dark[key]) {
        v.setValueForMode(darkModeId, hexToRgb(SPEC.tokens.COLORS.dark[key]));
      }
      if (key.startsWith('on')) v.scopes = ['TEXT_FILL'];
      else if (key.includes('outline')) v.scopes = ['STROKE_COLOR'];
      else v.scopes = ['FRAME_FILL', 'SHAPE_FILL'];
    }
  }

  // 2. Text Styles
  const existingTextStyles = figma.getLocalTextStylesAsync
    ? await figma.getLocalTextStylesAsync()
    : [];
  const textStyleByName = new Map(existingTextStyles.map(s => [s.name, s]));
  for (const [name, tSpec] of Object.entries(SPEC.tokens.TYPOGRAPHY)) {
    const styleName = 'FH/' + name;
    const st = textStyleByName.get(styleName) || figma.createTextStyle();
    st.name = styleName;
    st.fontName = fontFor(tSpec.weight, tSpec.family === 'JetBrains Mono');
    st.fontSize = tSpec.size;
    st.lineHeight = { unit: 'PIXELS', value: tSpec.lineHeight };
    st.letterSpacing = { unit: 'PIXELS', value: tSpec.letterSpacing };
  }

  // 3. Visual Documentation & Reusable Components on Page 00
  const root = makeAutoFrame('Design System Board', {
    dir: 'VERTICAL',
    width: 1520,
    p: 48,
    gap: 36,
    bg: C.background,
  });
  page.appendChild(root);

  // Header
  const hero = makeAutoFrame('DS Header', { dir: 'VERTICAL', gap: 6, width: 1424 });
  addChild(hero, makeText('Freelance Hub Design System & Component Library', { size: 32, weight: 700, color: C.primary }));
  addChild(hero, makeText('Crisp Cobalt (#00288E) + Studio Teal (#006A63) + Alabaster (#F9F9FF) · Noto Sans KR & JetBrains Mono', { size: 15, color: C.onSurfaceVariant }));
  addChild(root, hero, true);

  // Color Palette Section
  const paletteCard = makeCard('01. Color Tokens (Light)', 1424, { p: 24, gap: 16 });
  addChild(paletteCard, makeText('01. Color Tokens (Figma Variables: Light / Dark)', { size: 18, weight: 700 }));
  const swatches = [
    ['primary', C.primary], ['primaryContainer', C.primaryContainer],
    ['secondary', C.secondary], ['secondaryContainer', C.secondaryContainer],
    ['success', C.success], ['warning', C.warning], ['error', C.error],
    ['background', C.background], ['surfaceLowest', C.surfaceContainerLowest],
    ['surfaceLow', C.surfaceContainerLow], ['outlineVariant', C.outlineVariant], ['onSurface', C.onSurface],
  ];
  const swatchRow = makeAutoFrame('Swatches', { dir: 'HORIZONTAL', gap: 12 });
  for (const [k, hex] of swatches) {
    const sw = makeAutoFrame('Swatch/' + k, { dir: 'VERTICAL', gap: 6, width: 104 });
    const chip = makeAutoFrame('Chip', { dir: 'HORIZONTAL', width: 104, height: 52, bg: hex, border: C.outlineVariant, radius: 8, fixedHeight: true });
    addChild(sw, chip);
    addChild(sw, makeText(k, { size: 11, weight: 600, width: 104 }));
    addChild(sw, makeText(hex, { size: 11, mono: true, color: C.onSurfaceVariant, width: 104 }));
    addChild(swatchRow, sw);
  }
  addChild(paletteCard, swatchRow);
  addChild(root, paletteCard, true);

  // Typography Specimen
  const typoCard = makeCard('02. Typography Scale', 1424, { p: 24, gap: 10 });
  addChild(typoCard, makeText('02. Typography Scale (Noto Sans KR + JetBrains Mono)', { size: 18, weight: 700 }));
  const sampleLines = [
    ['display-lg · 36/44 Bold', '소속사는 없어도, 나만의 매니저는 있다.', 28, 700, false],
    ['headline-lg · 24/32 Bold', '안녕하세요, 서연님. 오늘 처리할 3건이 있어요.', 24, 700, false],
    ['title-lg · 16/24 SemiBold', '브라이트앱 온보딩 UI 리뉴얼', 16, 600, false],
    ['body-md · 14/20 Regular', '계약 검토부터 일정, 청구, 검증된 포트폴리오까지 한 곳에서 챙겨요.', 14, 400, false],
    ['mono-lg · 22/28 SemiBold', '4,200,000원  ·  2026.12.23 (D-16)', 20, 600, true],
  ];
  for (const [meta, text, sz, wt, isMono] of sampleLines) {
    const row = makeAutoFrame('Row/' + meta, { dir: 'HORIZONTAL', gap: 24, align: 'CENTER' });
    addChild(row, makeText(meta, { size: 12, mono: true, color: C.onSurfaceVariant, width: 220 }));
    addChild(row, makeText(text, { size: sz, weight: wt, mono: isMono }));
    addChild(typoCard, row);
  }
  addChild(root, typoCard, true);

  // Core Reusable Figma Components
  const compCard = makeCard('03. Core Reusable Components', 1424, { p: 24, gap: 20 });
  addChild(compCard, makeText('03. Core Reusable Figma Components (Buttons, Badges, Inputs, KPI, Overlays, AI Manager)', { size: 18, weight: 700 }));

  const compRow1 = makeAutoFrame('Row 1', { dir: 'HORIZONTAL', gap: 16, align: 'CENTER' });
  const btnVariants = [];
  for (const [vName, label, v] of [
    ['Variant=Primary', '프로젝트 만들기', 'primary'],
    ['Variant=Secondary', '수정 계약 반영', 'secondary'],
    ['Variant=Ghost', '전체 보기', 'ghost'],
    ['Variant=Destructive', '권한 해제', 'destructive'],
  ]) {
    const comp = figma.createComponent();
    comp.name = vName;
    comp.layoutMode = 'HORIZONTAL';
    comp.primaryAxisSizingMode = 'AUTO';
    comp.counterAxisSizingMode = 'AUTO';
    const inner = makeButton(label, v);
    comp.fills = inner.fills;
    comp.strokes = inner.strokes;
    comp.strokeWeight = inner.strokeWeight;
    comp.cornerRadius = inner.cornerRadius;
    comp.paddingTop = 9; comp.paddingBottom = 9; comp.paddingLeft = 16; comp.paddingRight = 16;
    const t = inner.children[0];
    comp.appendChild(t);
    inner.remove();
    addChild(compRow1, comp);
    btnVariants.push(comp);
  }
  if (figma.combineAsVariants && btnVariants.length > 1) {
    const set = figma.combineAsVariants(btnVariants, compRow1);
    set.name = 'FH/Button';
    set.description = 'Freelance Hub primary, secondary, ghost, and destructive action buttons.';
  }

  for (const [tone, label] of [
    ['success', '고객 확인'],
    ['info', '기록 연결'],
    ['warning', '내 차례'],
    ['error', '꼭 협의'],
    ['neutral', '초안'],
  ]) {
    const comp = figma.createComponent();
    comp.name = 'FH/Badge/' + tone;
    comp.description = 'Semantic status badge: ' + tone;
    comp.layoutMode = 'HORIZONTAL';
    comp.primaryAxisSizingMode = 'AUTO';
    comp.counterAxisSizingMode = 'AUTO';
    const b = makeBadge(label, tone);
    comp.fills = b.fills;
    comp.cornerRadius = b.cornerRadius;
    comp.paddingTop = 4; comp.paddingBottom = 4; comp.paddingLeft = 10; comp.paddingRight = 10;
    comp.appendChild(b.children[0]);
    b.remove();
    addChild(compRow1, comp);
  }
  addChild(compCard, compRow1);

  // Shell & Overlay Component Specimens
  const compRow2 = makeAutoFrame('Row 2', { dir: 'HORIZONTAL', gap: 20, align: 'MIN' });

  const headerComp = figma.createComponent();
  headerComp.name = 'FH/CommonHeader';
  headerComp.description = 'Top bar with Freelancer/Client switcher, workspace switcher, and unified My Turn (3) popover trigger.';
  headerComp.layoutMode = 'HORIZONTAL';
  headerComp.counterAxisAlignItems = 'CENTER';
  headerComp.primaryAxisAlignItems = 'SPACE_BETWEEN';
  headerComp.paddingTop = 12; headerComp.paddingBottom = 12; headerComp.paddingLeft = 20; headerComp.paddingRight = 20;
  headerComp.fills = solid(C.surfaceContainerLowest);
  headerComp.strokes = solid(C.outlineVariant);
  headerComp.strokeWeight = 1;
  headerComp.cornerRadius = 10;
  headerComp.resize(860, 56);
  headerComp.primaryAxisSizingMode = 'FIXED';
  headerComp.counterAxisSizingMode = 'FIXED';
  const hLeft = makeAutoFrame('Left', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  addChild(hLeft, makeBadge('작업 공간: 김서연 스튜디오 ▾', 'neutral'));
  addChild(hLeft, makeButton('프리랜서 ↔ 클라이언트 전환', 'ghost'));
  addChild(headerComp, hLeft);
  const hRight = makeAutoFrame('Right', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  addChild(hRight, makeBadge('내 차례 3', 'warning'));
  addChild(hRight, makeBadge('김서연 ▾', 'primary'));
  addChild(headerComp, hRight);
  addChild(compRow2, headerComp);

  const fabComp = figma.createComponent();
  fabComp.name = 'FH/AiManagerFab';
  fabComp.description = 'Quiet bottom-right AI manager mascot button with hover tooltip only (no permanent speech bubble).';
  fabComp.layoutMode = 'HORIZONTAL';
  fabComp.counterAxisAlignItems = 'CENTER';
  fabComp.itemSpacing = 8;
  fabComp.paddingTop = 10; fabComp.paddingBottom = 10; fabComp.paddingLeft = 14; fabComp.paddingRight = 14;
  fabComp.fills = solid(C.secondary);
  fabComp.cornerRadius = 999;
  addChild(fabComp, makeText('AI 매니저 · 요구서 정리', { size: 12, weight: 600, color: C.onSecondary }));
  addChild(compRow2, fabComp);

  const toastComp = figma.createComponent();
  toastComp.name = 'FH/Toast';
  toastComp.description = 'Global non-blocking toast notification.';
  toastComp.layoutMode = 'HORIZONTAL';
  toastComp.paddingTop = 10; toastComp.paddingBottom = 10; toastComp.paddingLeft = 16; toastComp.paddingRight = 16;
  toastComp.fills = solid(C.inverseSurface);
  toastComp.cornerRadius = 10;
  addChild(toastComp, makeText('변경사항을 저장했어요.', { size: 13, weight: 500, color: C.inverseOnSurface }));
  addChild(compRow2, toastComp);

  addChild(compCard, compRow2);
  addChild(root, compCard, true);

  return { page, count: 1 };
}

// ---------------------------------------------------------------------------
// Screen & Block Renderers
// ---------------------------------------------------------------------------
function renderTopHeader(screen, width) {
  const isClient = screen.shell === 'client';
  const bar = makeAutoFrame('TopHeader', {
    dir: 'HORIZONTAL',
    width,
    height: 60,
    fixedHeight: true,
    pt: 12, pb: 12, pl: 24, pr: 24,
    bg: C.surfaceContainerLowest,
    border: C.outlineVariant,
    align: 'CENTER',
    justify: 'SPACE_BETWEEN',
  });

  const left = makeAutoFrame('HeaderLeft', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  const wsLabel = isClient ? '작업 공간: 모드 스튜디오 ▾' : '작업 공간: 김서연 스튜디오 ▾';
  const wsBtn = makeButton(wsLabel, 'secondary', { action: 'navigate', target: isClient ? 'F5-05' : 'F2-01' });
  addChild(left, wsBtn);
  const switchBtn = makeButton(
    isClient ? '프리랜서 화면으로 전환' : '클라이언트 화면으로 전환',
    'ghost',
    { action: 'navigate', target: isClient ? 'F2-01' : 'F5-08' },
  );
  addChild(left, switchBtn);
  addChild(bar, left);

  const right = makeAutoFrame('HeaderRight', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
  const myTurnBtn = makeButton('내 차례 ' + SPEC.meta.myTurnCount, 'secondary', { action: 'overlay', target: 'OV-MY-TURN' });
  addChild(right, myTurnBtn);
  const userBtn = makeButton('김서연 ▾', 'ghost', { action: 'navigate', target: 'F1-04' });
  addChild(right, userBtn);
  addChild(bar, right);

  return bar;
}

function renderSidebar(screen, height) {
  const nav = screen.shell === 'client' ? SPEC.domain.CLIENT_SIDEBAR : SPEC.domain.FREELANCER_SIDEBAR;
  const side = makeAutoFrame('Sidebar', {
    dir: 'VERTICAL',
    width: 240,
    height,
    fixedHeight: true,
    p: 16,
    gap: 18,
    bg: C.surfaceContainerLowest,
    border: C.outlineVariant,
  });

  const brand = makeAutoFrame('Brand', { dir: 'HORIZONTAL', justify: 'SPACE_BETWEEN', align: 'CENTER', width: 208 });
  addChild(brand, makeText('Freelance Hub', { size: 17, weight: 700, color: C.primary }));
  addChild(brand, makeBadge(screen.shell === 'client' ? '클라이언트' : '매니저', 'secondary'));
  addChild(side, brand, true);

  for (const sec of nav.sections) {
    const grp = makeAutoFrame('Group/' + sec.heading, { dir: 'VERTICAL', gap: 4, width: 208 });
    addChild(grp, makeText(sec.heading, { size: 11, weight: 600, color: C.outline }));
    for (const item of sec.items) {
      const isActive = screen.activeNav === item.id;
      const row = makeAutoFrame('Nav/' + item.label, {
        dir: 'HORIZONTAL',
        width: 208,
        pt: 8, pb: 8, pl: 10, pr: 10,
        bg: isActive ? C.surfaceContainer : null,
        radius: 8,
        align: 'CENTER',
        justify: 'SPACE_BETWEEN',
      });
      addChild(row, makeText(item.label, {
        size: 13,
        weight: isActive ? 700 : 500,
        color: isActive ? C.primary : C.onSurface,
      }));
      if (item.badge) addChild(row, makeBadge(item.badge, 'primary'));
      registerInteraction(row, { action: 'navigate', target: item.target, label: item.label });
      addChild(grp, row, true);
    }
    addChild(side, grp, true);
  }

  return side;
}

function renderBlock(block, width) {
  switch (block.type) {
    case 'setupBanner': {
      const f = makeAutoFrame('SetupBanner', {
        dir: 'HORIZONTAL',
        width,
        pt: 10, pb: 10, pl: 16, pr: 16,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
        radius: 10,
        align: 'CENTER',
        justify: 'SPACE_BETWEEN',
      });
      addChild(f, makeText(block.text, { size: 13, weight: 500, color: C.onSurface, width: width - 220 }));
      const acts = makeAutoFrame('Actions', { dir: 'HORIZONTAL', gap: 8, align: 'CENTER' });
      if (block.action) addChild(acts, makeButton(block.action.label, 'ghost', block.action));
      if (block.dismissible) addChild(acts, makeText('닫기', { size: 12, color: C.outline }));
      addChild(f, acts);
      return f;
    }

    case 'kpiRow': {
      const cols = block.columns || block.items.length;
      const gap = 14;
      const itemW = Math.floor((width - gap * (cols - 1)) / cols);
      const wrap = makeAutoFrame('KPIRow', { dir: cols <= 2 ? 'VERTICAL' : 'HORIZONTAL', gap, width });
      const rows = cols <= 2
        ? [block.items.slice(0, 2), block.items.slice(2)]
        : [block.items];
      for (const rItems of rows) {
        if (!rItems.length) continue;
        const rowF = makeAutoFrame('KPILine', { dir: 'HORIZONTAL', gap, width });
        for (const kpi of rItems) {
          const card = makeCard('KPI/' + kpi.label, itemW, { p: 16, gap: 6 });
          addChild(card, makeText(kpi.label, { size: 12, weight: 500, color: C.onSurfaceVariant }));
          addChild(card, makeText(kpi.value, { size: 22, weight: 700, mono: !!kpi.mono, color: toneColors(kpi.tone).fg }));
          if (kpi.note) addChild(card, makeText(kpi.note, { size: 11, color: C.outline }));
          if (kpi.target) registerInteraction(card, { action: 'navigate', target: kpi.target, label: kpi.label });
          addChild(rowF, card);
        }
        addChild(wrap, rowF, true);
      }
      return wrap;
    }

    case 'sectionTabs': {
      const row = makeAutoFrame('SectionTabs', {
        dir: 'HORIZONTAL',
        gap: 6,
        width,
        pb: 8,
        border: C.outlineVariant,
      });
      for (const t of block.tabs) {
        const label = typeof t === 'string' ? t : t.label;
        const active = typeof t === 'string' ? block.active === t : !!t.active;
        const tabBtn = makeAutoFrame('Tab/' + label, {
          dir: 'HORIZONTAL',
          pt: 7, pb: 7, pl: 14, pr: 14,
          bg: active ? C.surfaceContainer : null,
          radius: 8,
        });
        addChild(tabBtn, makeText(label, { size: 13, weight: active ? 700 : 500, color: active ? C.primary : C.onSurfaceVariant }));
        if (typeof t === 'object' && t.target) {
          registerInteraction(tabBtn, { action: 'navigate', target: t.target, label });
        }
        addChild(row, tabBtn);
      }
      return row;
    }

    case 'filterBar': {
      const bar = makeAutoFrame('FilterBar', {
        dir: 'HORIZONTAL',
        width,
        justify: 'SPACE_BETWEEN',
        align: 'CENTER',
        gap: 12,
      });
      const chips = makeAutoFrame('Chips', { dir: 'HORIZONTAL', gap: 6 });
      for (const fl of block.filters) {
        const active = fl === block.active;
        const c = makeAutoFrame('Filter/' + fl, {
          dir: 'HORIZONTAL',
          pt: 6, pb: 6, pl: 12, pr: 12,
          bg: active ? C.primary : C.surfaceContainerLowest,
          border: active ? null : C.outlineVariant,
          radius: 999,
        });
        addChild(c, makeText(fl, { size: 12, weight: 600, color: active ? C.onPrimary : C.onSurfaceVariant }));
        addChild(chips, c);
      }
      addChild(bar, chips);
      const search = makeAutoFrame('SearchBox', {
        dir: 'HORIZONTAL',
        width: 280,
        pt: 7, pb: 7, pl: 12, pr: 12,
        bg: C.surfaceContainerLowest,
        border: C.outlineVariant,
        radius: 8,
      });
      addChild(search, makeText(block.searchPlaceholder || '검색', { size: 12, color: C.outline }));
      addChild(bar, search);
      return bar;
    }

    case 'calendar': {
      const card = makeCard('Calendar', width, { p: 18, gap: 12 });
      // Strictly calendar controls only (rule 7!)
      const head = makeAutoFrame('CalendarHeader', {
        dir: 'HORIZONTAL',
        width: width - 36,
        justify: 'SPACE_BETWEEN',
        align: 'CENTER',
      });
      addChild(head, makeText(block.monthLabel, { size: 16, weight: 700 }));
      const ctrls = makeAutoFrame('CalendarControls', { dir: 'HORIZONTAL', gap: 6 });
      for (const cLabel of block.controls) {
        const isAdd = cLabel.includes('추가');
        addChild(ctrls, makeButton(cLabel, isAdd ? 'primary' : 'secondary', isAdd ? { action: 'overlay', target: block.dayClickTarget } : null));
      }
      addChild(head, ctrls);
      addChild(card, head, true);

      const fRow = makeAutoFrame('CalendarFilters', { dir: 'HORIZONTAL', gap: 6 });
      for (const fl of block.filters) {
        addChild(fRow, makeBadge(fl, fl === block.activeFilter ? 'primary' : 'neutral'));
      }
      addChild(card, fRow);

      // Clean 7-day calendar week preview + event list
      const daysHeader = makeAutoFrame('Weekdays', { dir: 'HORIZONTAL', gap: 6, width: width - 36 });
      const cellW = Math.floor((width - 36 - 36) / 7);
      for (const d of ['월', '화', '수', '목', '금', '토', '일']) {
        const cell = makeAutoFrame('D/' + d, { dir: 'HORIZONTAL', width: cellW, justify: 'CENTER' });
        addChild(cell, makeText(d, { size: 11, weight: 600, color: C.outline }));
        addChild(daysHeader, cell);
      }
      addChild(card, daysHeader, true);

      const weeks = [
        [7, 8, 9, 10, 11, 12, 13],
        [14, 15, 16, 17, 18, 19, 20],
        [21, 22, 23, 24, 25, 26, 27],
      ];
      const byDay = new Map(block.events.map(e => [e.day, e]));
      for (const wk of weeks) {
        const wkRow = makeAutoFrame('Week', { dir: 'HORIZONTAL', gap: 6, width: width - 36 });
        for (const dayNum of wk) {
          const ev = byDay.get(dayNum);
          const cell = makeAutoFrame('Day/' + dayNum, {
            dir: 'VERTICAL',
            width: cellW,
            height: 76,
            fixedHeight: true,
            p: 6,
            gap: 4,
            bg: dayNum === 7 ? C.surfaceContainerLow : C.surfaceBright,
            border: dayNum === 7 ? C.primary : C.outlineVariant,
            radius: 8,
          });
          addChild(cell, makeText(String(dayNum), { size: 11, weight: 600, mono: true, color: dayNum === 7 ? C.primary : C.onSurface }));
          if (ev) {
            const pill = makeAutoFrame('Event', {
              dir: 'HORIZONTAL',
              width: cellW - 12,
              pt: 2, pb: 2, pl: 4, pr: 4,
              bg: toneColors(ev.tone).bg,
              radius: 4,
            });
            addChild(pill, makeText(ev.title.slice(0, 11), { size: 10, weight: 600, color: toneColors(ev.tone).fg }));
            addChild(cell, pill);
            registerInteraction(cell, {
              action: block.dayClickTarget.startsWith('OV-') ? 'overlay' : 'navigate',
              target: block.dayClickTarget,
              label: dayNum + '일 일정',
            });
          }
          addChild(wkRow, cell);
        }
        addChild(card, wkRow, true);
      }
      return card;
    }

    case 'actionQueue': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      addChild(head, makeText(block.title, { size: 15, weight: 700 }));
      if (block.tabs) {
        const tRow = makeAutoFrame('Tabs', { dir: 'HORIZONTAL', gap: 6 });
        for (const t of block.tabs) addChild(tRow, makeBadge(t.label, t.active ? 'primary' : 'neutral'));
        addChild(head, tRow);
      }
      addChild(card, head, true);
      for (const it of block.items) {
        const row = makeAutoFrame('QueueItem', {
          dir: 'HORIZONTAL',
          width: width - 36,
          p: 10,
          bg: C.surfaceContainerLow,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
          gap: 8,
        });
        const left = makeAutoFrame('Text', { dir: 'VERTICAL', gap: 2, width: width - 130 });
        addChild(left, makeText(it.title, { size: 13, weight: 600, width: width - 130 }));
        addChild(left, makeText(it.meta, { size: 11, color: C.onSurfaceVariant, width: width - 130 }));
        addChild(row, left);
        if (it.badge) addChild(row, makeBadge(it.badge.text, it.badge.tone));
        if (it.target) registerInteraction(row, { action: 'navigate', target: it.target, label: it.title });
        addChild(card, row, true);
      }
      return card;
    }

    case 'listCard': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      addChild(head, makeText(block.title, { size: 15, weight: 700 }));
      if (block.headerAction) addChild(head, makeButton(block.headerAction.label, block.headerAction.variant || 'secondary', block.headerAction));
      addChild(card, head, true);
      if (block.description) {
        addChild(card, makeText(block.description, { size: 12, color: C.onSurfaceVariant, width: width - 36 }));
      }
      for (const r of block.rows) {
        const row = makeAutoFrame('Row', {
          dir: 'HORIZONTAL',
          width: width - 36,
          p: 10,
          bg: C.surfaceBright,
          border: C.outlineVariant,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
          gap: 10,
        });
        const left = makeAutoFrame('Text', { dir: 'VERTICAL', gap: 2, width: width - 180 });
        const prefix = r.checked === true ? '☑ ' : r.checked === false ? '☐ ' : '';
        addChild(left, makeText(prefix + r.title, { size: 13, weight: 600, width: width - 180 }));
        if (r.meta) addChild(left, makeText(r.meta, { size: 11, color: C.onSurfaceVariant, width: width - 180 }));
        addChild(row, left);
        const right = makeAutoFrame('Right', { dir: 'HORIZONTAL', gap: 6, align: 'CENTER' });
        if (r.badge) addChild(right, makeBadge(r.badge.text, r.badge.tone));
        if (r.actions) {
          for (const a of r.actions) addChild(right, makeButton(a.label, 'ghost', a));
        }
        addChild(row, right);
        if (r.target) {
          registerInteraction(row, {
            action: r.target.startsWith('OV-') ? 'overlay' : 'navigate',
            target: r.target,
            label: r.title,
          });
        }
        addChild(card, row, true);
      }
      return card;
    }

    case 'formCard':
    case 'form': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      addChild(card, makeText(block.title, { size: 16, weight: 700 }));
      if (block.description) addChild(card, makeText(block.description, { size: 12, color: C.onSurfaceVariant, width: width - 40 }));
      for (const f of (block.fields || [])) {
        addChild(card, makeFieldRow(f.label, f.value || f.placeholder, width - 40), true);
      }
      if (block.urlList) {
        const uBox = makeAutoFrame('UrlList', { dir: 'VERTICAL', gap: 6, width: width - 40 });
        addChild(uBox, makeText('외부 프로필 URL 목록', { size: 12, weight: 600, color: C.onSurfaceVariant }));
        for (const u of block.urlList) {
          const uRow = makeAutoFrame('UrlRow', { dir: 'HORIZONTAL', width: width - 40, pt: 6, pb: 6, pl: 10, pr: 10, bg: C.surfaceContainerLow, radius: 6, justify: 'SPACE_BETWEEN' });
          addChild(uRow, makeText(u, { size: 12, mono: true, color: C.primary }));
          addChild(uRow, makeText('삭제', { size: 11, color: C.error }));
          addChild(uBox, uRow, true);
        }
        addChild(card, uBox, true);
      }
      if (block.choiceGroup) {
        const cBox = makeAutoFrame('ChoiceGroup', { dir: 'VERTICAL', gap: 6, width: width - 40 });
        addChild(cBox, makeText(block.choiceGroup.label, { size: 12, weight: 600, color: C.onSurfaceVariant }));
        const cRow = makeAutoFrame('Choices', { dir: 'HORIZONTAL', gap: 8 });
        for (const opt of block.choiceGroup.options) {
          const sel = opt === block.choiceGroup.selected;
          addChild(cRow, makeBadge(opt, sel ? 'primary' : 'neutral'));
        }
        addChild(cBox, cRow);
        addChild(card, cBox, true);
      }
      const btnRow = makeAutoFrame('FormActions', { dir: 'HORIZONTAL', gap: 8 });
      if (block.primaryAction) addChild(btnRow, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      for (const a of (block.secondaryActions || [])) addChild(btnRow, makeButton(a.label, 'ghost', a));
      for (const a of (block.actions || [])) addChild(btnRow, makeButton(a.label, a.variant || 'secondary', a));
      if (btnRow.children.length) addChild(card, btnRow);
      return card;
    }

    case 'table': {
      const card = makeCard('Table', width, { p: 0, gap: 0 });
      const colW = Math.floor((width - 32) / block.columns.length);
      const thead = makeAutoFrame('Thead', {
        dir: 'HORIZONTAL',
        width,
        pt: 10, pb: 10, pl: 16, pr: 16,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
      });
      for (const col of block.columns) {
        addChild(thead, makeText(col, { size: 12, weight: 600, color: C.onSurfaceVariant, width: colW }));
      }
      addChild(card, thead, true);
      for (const r of block.rows) {
        const tr = makeAutoFrame('Row', {
          dir: 'HORIZONTAL',
          width,
          pt: 12, pb: 12, pl: 16, pr: 16,
          bg: C.surfaceContainerLowest,
          border: C.outlineVariant,
          align: 'CENTER',
        });
        for (const cell of r.cells) {
          if (typeof cell === 'string') {
            const isMono = /원|INV-|2026\./.test(cell);
            addChild(tr, makeText(cell, { size: 13, mono: isMono, width: colW }));
          } else if (cell && cell.badge) {
            const wrap = makeAutoFrame('Cell', { dir: 'HORIZONTAL', width: colW });
            addChild(wrap, makeBadge(cell.badge, cell.tone));
            addChild(tr, wrap);
          } else if (cell && cell.button) {
            const wrap = makeAutoFrame('Cell', { dir: 'HORIZONTAL', width: colW });
            const isOv = cell.target && cell.target.startsWith('OV-');
            addChild(wrap, makeButton(cell.button, 'ghost', { action: isOv ? 'overlay' : 'navigate', target: cell.target }));
            addChild(tr, wrap);
          }
        }
        if (r.rowTarget) registerInteraction(tr, { action: 'navigate', target: r.rowTarget, label: String(r.cells[0]) });
        addChild(card, tr, true);
      }
      return card;
    }

    case 'pdfSplit': {
      const gap = 16;
      const halfW = Math.floor((width - gap) / 2);
      const split = makeAutoFrame('PdfSplit', { dir: 'HORIZONTAL', gap, width });
      const left = makeCard('PDF 원문 뷰어', halfW, { p: 20, gap: 12, bg: C.surfaceContainerLow });
      addChild(left, makeText('PDF 원문 뷰어 · ' + block.pdfTitle, { size: 14, weight: 700 }));
      for (const h of block.highlights) {
        const hBox = makeAutoFrame('Highlight', { dir: 'VERTICAL', width: halfW - 40, p: 12, gap: 4, bg: C.warningContainer, border: C.warning, radius: 8 });
        addChild(hBox, makeText(h.page, { size: 11, weight: 700, mono: true, color: C.onWarningContainer }));
        addChild(hBox, makeText(h.text, { size: 12, color: C.onSurface, width: halfW - 64 }));
        addChild(left, hBox, true);
      }
      addChild(split, left);

      const right = makeCard('계약 조건 수동 확정 폼', halfW, { p: 20, gap: 10 });
      addChild(right, makeBadge(block.extractionStatus.badge, block.extractionStatus.tone));
      for (const f of block.formFields) {
        addChild(right, makeFieldRow(f.label, f.value, halfW - 40), true);
      }
      addChild(right, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      addChild(split, right);
      return split;
    }

    case 'kanban': {
      const gap = 14;
      const colW = Math.floor((width - gap * (block.columns.length - 1)) / block.columns.length);
      const board = makeAutoFrame('KanbanBoard', { dir: 'HORIZONTAL', gap, width });
      for (const col of block.columns) {
        const colF = makeAutoFrame('Col/' + col.title, {
          dir: 'VERTICAL',
          width: colW,
          p: 12,
          gap: 10,
          bg: C.surfaceContainerLow,
          radius: 12,
        });
        addChild(colF, makeText(col.title, { size: 13, weight: 700, color: C.onSurface }));
        for (const c of col.cards) {
          const card = makeCard('Task/' + c.title, colW - 24, { p: 12, gap: 6 });
          addChild(card, makeText(c.title, { size: 13, weight: 600, width: colW - 48 }));
          addChild(card, makeText(c.meta, { size: 11, mono: true, color: C.onSurfaceVariant, width: colW - 48 }));
          const tRow = makeAutoFrame('Tags', { dir: 'HORIZONTAL', gap: 4 });
          for (const tg of (c.tags || [])) addChild(tRow, makeBadge(tg, 'info'));
          addChild(card, tRow);
          if (c.target) {
            registerInteraction(card, {
              action: c.target.startsWith('OV-') ? 'overlay' : 'navigate',
              target: c.target,
              label: c.title,
            });
          }
          addChild(colF, card, true);
        }
        addChild(board, colF);
      }
      return board;
    }

    case 'pinBoard': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      addChild(card, makeText(block.subtitle, { size: 12, color: C.onSurfaceVariant, width: width - 36 }));
      const vRow = makeAutoFrame('Variants', { dir: 'HORIZONTAL', gap: 8 });
      for (const v of block.variants) addChild(vRow, makeBadge(v, v === block.selectedVariant ? 'primary' : 'neutral'));
      addChild(card, vRow);
      const canvas = makeAutoFrame('DesignCanvas', {
        dir: 'VERTICAL',
        width: width - 36,
        p: 16,
        gap: 10,
        bg: C.surfaceContainerLow,
        border: C.outlineVariant,
        radius: 10,
      });
      addChild(canvas, makeText('시안 프리뷰 캔버스 (핀 클릭 시 해당 코멘트 하이라이트)', { size: 12, weight: 600, color: C.primary }));
      for (const pin of block.pins) {
        const pRow = makeAutoFrame('Pin/' + pin.num, { dir: 'HORIZONTAL', gap: 8, align: 'CENTER', width: width - 68, p: 8, bg: C.surfaceBright, border: C.outlineVariant, radius: 8 });
        addChild(pRow, makeBadge('핀 #' + pin.num, 'primary'));
        addChild(pRow, makeText(pin.author + ': ' + pin.text, { size: 12, width: width - 160 }));
        addChild(canvas, pRow, true);
      }
      addChild(card, canvas, true);
      return card;
    }

    case 'photoSelect': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      const bar = makeAutoFrame('CalcBar', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
      addChild(bar, makeBadge('기본 ' + block.included + '컷', 'neutral'));
      addChild(bar, makeBadge('선택 ' + block.selected + '컷', 'primary'));
      addChild(bar, makeBadge('초과 ' + block.extraTotal, 'warning'));
      addChild(card, bar);
      const grid = makeAutoFrame('CutsGrid', { dir: 'HORIZONTAL', gap: 8 });
      for (const cut of block.cuts) {
        const selected = cut.includes('✓');
        const box = makeAutoFrame('Cut/' + cut, {
          dir: 'VERTICAL',
          p: 10,
          bg: selected ? C.surfaceContainer : C.surfaceBright,
          border: selected ? C.primary : C.outlineVariant,
          radius: 8,
        });
        addChild(box, makeText(cut, { size: 11, mono: true, weight: 600, color: selected ? C.primary : C.onSurfaceVariant }));
        addChild(grid, box);
      }
      addChild(card, grid);
      return card;
    }

    case 'toolUnified': {
      const wrap = makeAutoFrame('UnifiedTools', { dir: 'VERTICAL', gap: 14, width });
      addChild(wrap, makeText(block.description, { size: 13, color: C.onSurfaceVariant, width }));
      const pillRow = makeAutoFrame('ToolChips', { dir: 'HORIZONTAL', gap: 6 });
      for (const t of block.tools.slice(0, 7)) {
        addChild(pillRow, makeBadge('[' + t.group + '] ' + t.title, t.id === block.activeToolId ? 'primary' : 'neutral'));
      }
      addChild(wrap, pillRow);
      const pillRow2 = makeAutoFrame('ToolChips2', { dir: 'HORIZONTAL', gap: 6 });
      for (const t of block.tools.slice(7)) {
        addChild(pillRow2, makeBadge('[' + t.group + '] ' + t.title, t.id === block.activeToolId ? 'primary' : 'neutral'));
      }
      addChild(wrap, pillRow2);

      // Consistent pattern: Summary + Record List + '+ 새 기록' Slide Drawer + Client Approval Status
      const activeTool = block.tools.find(t => t.id === block.activeToolId) || block.tools[0];
      const card = makeCard('ToolPanel/' + activeTool.title, width, { p: 20, gap: 12 });
      const head = makeAutoFrame('Head', { dir: 'HORIZONTAL', width: width - 40, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      const hLeft = makeAutoFrame('L', { dir: 'VERTICAL', gap: 4 });
      addChild(hLeft, makeText('[' + activeTool.group + '] ' + activeTool.title, { size: 16, weight: 700 }));
      addChild(hLeft, makeText('요약: ' + activeTool.summary, { size: 12, color: C.onSurfaceVariant }));
      addChild(head, hLeft);
      addChild(head, makeButton('+ 새 기록 (우측 드로어)', 'primary', { action: 'overlay', target: block.newRecordTarget }));
      addChild(card, head, true);

      for (const t of block.tools) {
        const row = makeAutoFrame('ToolRow/' + t.id, {
          dir: 'HORIZONTAL',
          width: width - 40,
          p: 10,
          bg: t.id === block.activeToolId ? C.surfaceContainerLow : C.surfaceBright,
          border: C.outlineVariant,
          radius: 8,
          justify: 'SPACE_BETWEEN',
          align: 'CENTER',
        });
        const l = makeAutoFrame('L', { dir: 'VERTICAL', gap: 2, width: width - 220 });
        addChild(l, makeText('[' + t.group + '] ' + t.title + ' — ' + t.sample, { size: 12, weight: 600, width: width - 220 }));
        addChild(l, makeText(t.summary, { size: 11, color: C.onSurfaceVariant }));
        addChild(row, l);
        addChild(row, makeBadge(t.status, t.status.includes('완료') ? 'success' : 'warning'));
        registerInteraction(row, { action: 'overlay', target: block.newRecordTarget, label: t.title });
        addChild(card, row, true);
      }
      addChild(wrap, card, true);
      return wrap;
    }

    case 'chatBox': {
      const card = makeCard(block.title, width, { p: 18, gap: 10 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      for (const m of block.messages) {
        const b = makeAutoFrame('Msg', { dir: 'VERTICAL', width: width - 36, p: 10, gap: 4, bg: m.sender.includes('(나)') ? C.surfaceContainer : C.surfaceContainerLow, radius: 8 });
        addChild(b, makeText(m.sender + ' · ' + m.time, { size: 11, weight: 600, color: C.onSurfaceVariant }));
        addChild(b, makeText(m.text, { size: 13, width: width - 56 }));
        if (m.canPromoteToTask && block.promoteAction) {
          addChild(b, makeButton(block.promoteAction.label, 'ghost', block.promoteAction));
        }
        addChild(card, b, true);
      }
      return card;
    }

    case 'cardGrid': {
      const cols = block.columns || 3;
      const gap = 16;
      const cardW = Math.floor((width - gap * (cols - 1)) / cols);
      const wrap = makeAutoFrame('CardGrid', { dir: 'VERTICAL', gap, width });
      for (let i = 0; i < block.cards.length; i += cols) {
        const row = makeAutoFrame('GridRow', { dir: 'HORIZONTAL', gap, width });
        for (const c of block.cards.slice(i, i + cols)) {
          const card = makeCard('Card/' + c.title, cardW, { p: 18, gap: 10 });
          const top = makeAutoFrame('Top', { dir: 'HORIZONTAL', gap: 6 });
          if (c.jobBadge) addChild(top, makeBadge(c.jobBadge, 'secondary'));
          if (c.statusBadge) addChild(top, makeBadge(c.statusBadge.text, c.statusBadge.tone));
          addChild(card, top);
          addChild(card, makeText(c.title, { size: 15, weight: 700, width: cardW - 36 }));
          addChild(card, makeText(c.client, { size: 12, color: C.onSurfaceVariant, width: cardW - 36 }));
          if (typeof c.photoCount === 'number') addChild(card, makeText('업로드한 사진 ' + c.photoCount + '/5장' + (c.photoCount < 5 ? ' · 공개 전' : ' · 공개 기준 충족'), { size: 11, color: C.onSurfaceVariant, width: cardW - 36 }));
          const meta = makeAutoFrame('Meta', { dir: 'HORIZONTAL', width: cardW - 36, justify: 'SPACE_BETWEEN' });
          addChild(meta, makeText(c.amount, { size: 13, weight: 600, mono: true }));
          addChild(meta, makeText(c.due, { size: 12, mono: true, color: C.onSurfaceVariant }));
          addChild(card, meta, true);
          const acts = makeAutoFrame('Acts', { dir: 'HORIZONTAL', gap: 8 });
          if (c.footerAction) {
            const isOv = c.footerAction.target.startsWith('OV-');
            addChild(acts, makeButton(c.footerAction.label, 'primary', { action: isOv ? 'overlay' : 'navigate', target: c.footerAction.target }));
          }
          if (c.secondaryAction) {
            addChild(acts, makeButton(c.secondaryAction.label, 'secondary', { action: 'navigate', target: c.secondaryAction.target }));
          }
          addChild(card, acts);
          addChild(row, card);
        }
        addChild(wrap, row, true);
      }
      return wrap;
    }

    case 'invoiceDoc': {
      const card = makeCard('InvoicePreview', width, { p: 24, gap: 12 });
      addChild(card, makeBadge(block.docNumber, 'primary'));
      addChild(card, makeText('청구서 (INVOICE)', { size: 20, weight: 700 }));
      addChild(card, makeText('발행자: ' + block.issuer, { size: 12, color: C.onSurfaceVariant }));
      addChild(card, makeText('수신처: ' + block.receiver, { size: 12, color: C.onSurfaceVariant }));
      addChild(card, makeText('입금 계좌: ' + block.bank, { size: 12, mono: true, color: C.primary }));
      const sumBox = makeAutoFrame('Totals', { dir: 'VERTICAL', width: width - 48, p: 14, gap: 6, bg: C.surfaceContainerLow, radius: 8 });
      addChild(sumBox, makeText('공급가액: ' + block.subtotal, { size: 13, mono: true }));
      addChild(sumBox, makeText('세금: ' + block.tax, { size: 13, mono: true }));
      addChild(sumBox, makeText('최종 청구 합계: ' + block.total, { size: 18, weight: 700, mono: true, color: C.primary }));
      addChild(card, sumBox, true);
      return card;
    }

    case 'barChart': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      addChild(card, makeText(block.title, { size: 15, weight: 700 }));
      const bars = makeAutoFrame('Bars', { dir: 'HORIZONTAL', gap: 14, align: 'MAX', height: 150, fixedHeight: true });
      for (const b of block.bars) {
        const col = makeAutoFrame('Bar/' + b.label, { dir: 'VERTICAL', gap: 6, align: 'CENTER' });
        addChild(col, makeText(b.amount.replace(',000원', 'k'), { size: 10, mono: true, color: C.onSurfaceVariant }));
        const rect = makeAutoFrame('Fill', { dir: 'HORIZONTAL', width: 44, height: Math.max(18, Math.round(b.pct * 1.0)), fixedHeight: true, bg: C.primaryContainer, radius: 6 });
        addChild(col, rect);
        addChild(col, makeText(b.label, { size: 11, weight: 600 }));
        addChild(bars, col);
      }
      addChild(card, bars);
      return card;
    }

    case 'statusCard': {
      const card = makeCard(block.title, width, { p: 20, gap: 12 });
      if (block.badge) addChild(card, makeBadge(block.badge.text, block.badge.tone));
      addChild(card, makeText(block.title, { size: 16, weight: 700 }));
      addChild(card, makeText(block.body, { size: 13, color: C.onSurfaceVariant, width: width - 40 }));
      for (const m of (block.meta || [])) {
        const r = makeAutoFrame('MetaRow', { dir: 'HORIZONTAL', width: width - 40, justify: 'SPACE_BETWEEN', pt: 6, pb: 6, border: C.outlineVariant });
        addChild(r, makeText(m.k, { size: 12, color: C.onSurfaceVariant }));
        addChild(r, makeText(m.v, { size: 12, weight: 600, mono: true }));
        addChild(card, r, true);
      }
      const acts = makeAutoFrame('Actions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of (block.actions || [])) addChild(acts, makeButton(a.label, a.variant || 'secondary', a));
      if (acts.children.length) addChild(card, acts);
      return card;
    }

    case 'compareCards': {
      const gap = 16;
      const halfW = Math.floor((width - gap) / 2);
      const wrap = makeAutoFrame('CompareWrap', { dir: 'VERTICAL', gap: 14, width });
      const row = makeAutoFrame('Compare', { dir: 'HORIZONTAL', gap, width });
      for (const [title, items, highlight] of [
        [block.beforeTitle, block.beforeItems, false],
        [block.afterTitle, block.afterItems, true],
      ]) {
        const card = makeCard(title, halfW, { p: 20, gap: 10, bg: highlight ? C.surfaceContainerLow : C.surfaceContainerLowest, border: highlight ? C.primary : C.outlineVariant });
        addChild(card, makeText(title, { size: 15, weight: 700, color: highlight ? C.primary : C.onSurface }));
        for (const it of items) {
          const r = makeAutoFrame('Row', { dir: 'HORIZONTAL', width: halfW - 40, justify: 'SPACE_BETWEEN' });
          addChild(r, makeText(it.k, { size: 12, color: C.onSurfaceVariant }));
          addChild(r, makeText(it.v, { size: 13, weight: 600, mono: true }));
          addChild(card, r, true);
        }
        addChild(row, card);
      }
      addChild(wrap, row, true);
      if (block.primaryAction) addChild(wrap, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      return wrap;
    }

    case 'emptyState': {
      const card = makeCard('EmptyState', width, { p: 48, gap: 14, align: 'CENTER' });
      addChild(card, makeBadge('시작 안내', 'secondary'));
      addChild(card, makeText(block.title, { size: 20, weight: 700 }));
      addChild(card, makeText(block.description, { size: 14, color: C.onSurfaceVariant, width: 520 }));
      const row = makeAutoFrame('Btns', { dir: 'HORIZONTAL', gap: 10 });
      addChild(row, makeButton(block.primaryAction.label, 'primary', block.primaryAction));
      if (block.secondaryAction) addChild(row, makeButton(block.secondaryAction.label, 'secondary', block.secondaryAction));
      addChild(card, row);
      return card;
    }

    case 'publicPortfolio': {
      const card = makeCard('PublicPortfolio', width, { p: 28, gap: 14 });
      const bRow = makeAutoFrame('Badges', { dir: 'HORIZONTAL', gap: 8 });
      for (const b of block.badges) addChild(bRow, makeBadge(b, 'success'));
      addChild(card, bRow);
      addChild(card, makeText(block.projectTitle, { size: 24, weight: 700 }));
      addChild(card, makeText(block.freelancer + ' · ' + block.period, { size: 13, color: C.onSurfaceVariant }));
      addChild(card, makeText(block.summary, { size: 14, width: width - 56 }));
      addChild(card, makeText('작업 사진 ' + block.photos.length + '장', { size: 14, weight: 700 }));
      const photoGap = 8;
      const photoWidth = Math.floor((width - 56 - photoGap * 4) / 5);
      const photoRow = makeAutoFrame('PortfolioPhotos', { dir: 'HORIZONTAL', gap: photoGap, width: width - 56 });
      for (const [index, photo] of block.photos.entries()) {
        const tile = makeAutoFrame('Photo/' + (index + 1), { dir: 'VERTICAL', width: photoWidth, height: 104, p: 8, bg: C.surfaceContainerHigh, border: C.outlineVariant, radius: 8, fixedHeight: true, justify: 'MAX' });
        addChild(tile, makeText(photo, { size: 10, color: C.onSurfaceVariant, width: photoWidth - 16 }));
        addChild(photoRow, tile);
      }
      addChild(card, photoRow, true);
      const delRow = makeAutoFrame('Deliverables', { dir: 'HORIZONTAL', gap: 8 });
      for (const d of block.deliverables) addChild(delRow, makeBadge(d, 'info'));
      addChild(card, delRow);
      const quote = makeAutoFrame('ClientQuote', { dir: 'VERTICAL', width: width - 56, p: 16, bg: C.surfaceContainerLow, border: C.secondary, radius: 10 });
      addChild(quote, makeText(block.clientQuote, { size: 13, weight: 500, color: C.onSurface, width: width - 88 }));
      addChild(card, quote, true);
      return card;
    }

    case 'twoCol': {
      const gap = 20;
      const leftRatio = block.ratio === '7:5' ? 0.58 : block.ratio === '5:7' ? 0.42 : 0.5;
      const leftW = Math.floor((width - gap) * leftRatio);
      const rightW = width - gap - leftW;
      const row = makeAutoFrame('TwoCol', { dir: 'HORIZONTAL', gap, width });
      const lCol = makeAutoFrame('LeftCol', { dir: 'VERTICAL', gap: 16, width: leftW });
      for (const b of block.left) addChild(lCol, renderBlock(b, leftW), true);
      const rCol = makeAutoFrame('RightCol', { dir: 'VERTICAL', gap: 16, width: rightW });
      for (const b of block.right) addChild(rCol, renderBlock(b, rightW), true);
      addChild(row, lCol);
      addChild(row, rCol);
      return row;
    }

    case 'toolbar': {
      const bar = makeAutoFrame('Toolbar', { dir: 'HORIZONTAL', width, justify: 'SPACE_BETWEEN', align: 'CENTER' });
      if (block.leftViews) {
        const l = makeAutoFrame('Views', { dir: 'HORIZONTAL', gap: 6 });
        for (const v of block.leftViews) addChild(l, makeBadge(v, v === block.activeView ? 'primary' : 'neutral'));
        addChild(bar, l);
      } else if (block.leftText) {
        addChild(bar, makeText(block.leftText, { size: 13, color: C.onSurfaceVariant, width: width - 260 }));
      }
      const r = makeAutoFrame('RightActions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of (block.rightActions || [])) addChild(r, makeButton(a.label, a.variant || 'secondary', a));
      addChild(bar, r);
      return bar;
    }

    case 'shareStrip':
    case 'quickAddBar':
    case 'monthStrip':
    case 'presetCard': {
      const card = makeCard(block.title || 'Strip', width, { p: 16, gap: 10 });
      if (block.title) addChild(card, makeText(block.title, { size: 14, weight: 700 }));
      if (block.link) addChild(card, makeText('공유 링크: ' + block.link + '   ·   ' + block.revisionSummary, { size: 12, mono: true, color: C.primary }));
      if (block.chips || block.presets) {
        const row = makeAutoFrame('Chips', { dir: 'HORIZONTAL', gap: 8 });
        for (const ch of (block.chips || block.presets)) addChild(row, makeBadge(ch, ch === block.active ? 'primary' : 'info'));
        addChild(card, row);
      }
      if (block.items) {
        const row = makeAutoFrame('Items', { dir: 'HORIZONTAL', gap: 10 });
        for (const it of block.items) {
          addChild(row, makeBadge((it.date ? it.date + ' ' : '') + it.label + (it.amount ? ' ' + it.amount : ''), it.tone || 'neutral'));
        }
        addChild(card, row);
      }
      if (block.actions) {
        const aRow = makeAutoFrame('Acts', { dir: 'HORIZONTAL', gap: 8 });
        for (const a of block.actions) addChild(aRow, makeButton(a.label, a.variant || 'secondary', a));
        addChild(card, aRow);
      }
      return card;
    }

    default:
      return makeCard('Block', width, { p: 16 });
  }
}

function renderScreenFrame(screen) {
  const frame = makeAutoFrame(screen.id + ' · ' + screen.title + ' (' + screen.route + ')', {
    dir: screen.shell === 'freelancer' || screen.shell === 'client' ? 'HORIZONTAL' : 'VERTICAL',
    width: screen.width,
    height: screen.height,
    fixedHeight: false,
    bg: C.background,
    border: C.outlineVariant,
    radius: 16,
    gap: 0,
    shadow: true,
  });

  if (screen.shell === 'auth') {
    const split = makeAutoFrame('AuthSplit', { dir: 'HORIZONTAL', width: screen.width, p: 48, gap: 48, align: 'CENTER' });
    const left = makeAutoFrame('AuthHero', { dir: 'VERTICAL', width: 640, gap: 16, p: 36, bg: C.primary, radius: 20 });
    addChild(left, makeBadge(screen.hero.eyebrow, 'secondary'));
    addChild(left, makeText(screen.hero.headline, { size: 32, weight: 700, color: C.onPrimary, width: 568 }));
    addChild(left, makeText(screen.hero.subcopy, { size: 15, color: C.inversePrimary, width: 568 }));
    for (const b of screen.hero.bullets) {
      addChild(left, makeText('• ' + b, { size: 13, color: C.onPrimary, width: 568 }));
    }
    addChild(split, left);

    const right = makeAutoFrame('AuthForm', { dir: 'VERTICAL', width: 560, gap: 16 });
    for (const blk of screen.blocks) addChild(right, renderBlock(blk, 560), true);
    addChild(split, right);
    addChild(frame, split, true);
    return frame;
  }

  if (screen.shell === 'mobile') {
    const top = makeAutoFrame('MobileTop', {
      dir: 'HORIZONTAL',
      width: 390,
      height: 54,
      fixedHeight: true,
      pt: 12, pb: 12, pl: 16, pr: 16,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    addChild(top, makeText('Freelance Hub', { size: 15, weight: 700, color: C.primary }));
    addChild(top, makeButton('내 차례 3', 'ghost', { action: 'overlay', target: 'OV-MY-TURN' }));
    addChild(frame, top, true);

    const body = makeAutoFrame('MobileBody', { dir: 'VERTICAL', width: 390, p: 16, gap: 14 });
    addChild(body, makeText(screen.subtitle, { size: 18, weight: 700, width: 358 }));
    for (const blk of screen.blocks) addChild(body, renderBlock(blk, 358), true);
    addChild(frame, body, true);

    const tabBar = makeAutoFrame('MobileBottom5Tabs', {
      dir: 'HORIZONTAL',
      width: 390,
      height: 60,
      fixedHeight: true,
      pt: 8, pb: 8, pl: 8, pr: 8,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    for (const tb of SPEC.domain.MOBILE_TABS) {
      const item = makeAutoFrame('MTab/' + tb.label, { dir: 'VERTICAL', align: 'CENTER', p: 4 });
      addChild(item, makeText(tb.label, { size: 11, weight: tb.label === screen.activeNav ? 700 : 500, color: tb.label === screen.activeNav ? C.primary : C.onSurfaceVariant }));
      registerInteraction(item, { action: 'navigate', target: tb.target, label: tb.label });
      addChild(tabBar, item);
    }
    addChild(frame, tabBar, true);
    return frame;
  }

  if (screen.shell === 'public') {
    const pubHead = makeAutoFrame('PublicHeader', {
      dir: 'HORIZONTAL',
      width: screen.width,
      height: 64,
      fixedHeight: true,
      pt: 14, pb: 14, pl: 32, pr: 32,
      bg: C.surfaceContainerLowest,
      border: C.outlineVariant,
      justify: 'SPACE_BETWEEN',
      align: 'CENTER',
    });
    const l = makeAutoFrame('L', { dir: 'HORIZONTAL', gap: 10, align: 'CENTER' });
    addChild(l, makeText('Freelance Hub', { size: 16, weight: 700, color: C.primary }));
    addChild(l, makeBadge('비로그인 외부 공개', 'secondary'));
    addChild(pubHead, l);
    const r = makeAutoFrame('R', { dir: 'HORIZONTAL', gap: 8 });
    for (const a of (screen.headerActions || [])) addChild(r, makeButton(a.label, a.variant, a));
    addChild(pubHead, r);
    addChild(frame, pubHead, true);

    const content = makeAutoFrame('PublicBody', { dir: 'VERTICAL', width: screen.width, p: 32, gap: 20 });
    addChild(content, makeText(screen.title, { size: 24, weight: 700 }));
    if (screen.subtitle) addChild(content, makeText(screen.subtitle, { size: 14, color: C.onSurfaceVariant }));
    for (const blk of screen.blocks) addChild(content, renderBlock(blk, screen.width - 64), true);
    addChild(frame, content, true);
    return frame;
  }

  // Freelancer or Client desktop app shell
  const side = renderSidebar(screen, screen.height);
  addChild(frame, side);

  const mainW = screen.width - 240;
  const main = makeAutoFrame('MainColumn', { dir: 'VERTICAL', width: mainW, gap: 0 });
  addChild(main, renderTopHeader(screen, mainW), true);

  const body = makeAutoFrame('MainBody', { dir: 'VERTICAL', width: mainW, p: 28, gap: 18 });
  const contentW = mainW - 56;

  if (screen.projectHeader) {
    const ph = screen.projectHeader;
    const pCard = makeCard('ProjectHeader', contentW, { p: 18, gap: 12 });
    const top = makeAutoFrame('Top', { dir: 'HORIZONTAL', width: contentW - 36, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const tL = makeAutoFrame('L', { dir: 'HORIZONTAL', gap: 8, align: 'CENTER' });
    addChild(tL, makeText(ph.title, { size: 20, weight: 700 }));
    addChild(tL, makeBadge(ph.jobType, 'secondary'));
    addChild(tL, makeBadge(ph.status.text, ph.status.tone));
    addChild(top, tL);
    addChild(top, makeText(ph.client, { size: 13, color: C.onSurfaceVariant }));
    addChild(pCard, top, true);

    const mRow = makeAutoFrame('Metrics', { dir: 'HORIZONTAL', gap: 16 });
    for (const m of ph.metrics) {
      addChild(mRow, makeBadge(m.label + ': ' + m.value, 'neutral'));
    }
    addChild(pCard, mRow);
    addChild(pCard, makeText(ph.collabBanner + '  ·  ' + ph.portfolioBanner, { size: 12, color: C.secondary }));

    const tabRow = makeAutoFrame('ProjectTabs', { dir: 'HORIZONTAL', gap: 6 });
    for (const tb of ph.tabs) {
      const active = tb.id === ph.activeTab;
      const tBtn = makeAutoFrame('PTab/' + tb.label, {
        dir: 'HORIZONTAL',
        pt: 7, pb: 7, pl: 14, pr: 14,
        bg: active ? C.primary : C.surfaceContainerLow,
        radius: 8,
      });
      addChild(tBtn, makeText(tb.label, { size: 13, weight: 600, color: active ? C.onPrimary : C.onSurface }));
      registerInteraction(tBtn, { action: 'navigate', target: tb.target, label: tb.label });
      addChild(tabRow, tBtn);
    }
    addChild(pCard, tabRow);
    addChild(body, pCard, true);
  } else {
    const pageHead = makeAutoFrame('PageHeader', { dir: 'HORIZONTAL', width: contentW, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const titleBox = makeAutoFrame('TitleBox', { dir: 'VERTICAL', gap: 4 });
    addChild(titleBox, makeText(screen.title, { size: 24, weight: 700 }));
    if (screen.subtitle) addChild(titleBox, makeText(screen.subtitle, { size: 13, color: C.onSurfaceVariant }));
    addChild(pageHead, titleBox);
    if (screen.headerActions) {
      const aRow = makeAutoFrame('HeaderActions', { dir: 'HORIZONTAL', gap: 8 });
      for (const a of screen.headerActions) addChild(aRow, makeButton(a.label, a.variant || 'secondary', a));
      addChild(pageHead, aRow);
    }
    addChild(body, pageHead, true);
  }

  for (const blk of screen.blocks) {
    addChild(body, renderBlock(blk, contentW), true);
  }

  // Quiet bottom-right AI Manager FAB (for freelancer screens)
  if (screen.shell === 'freelancer') {
    const fabRow = makeAutoFrame('AiManagerDock', { dir: 'HORIZONTAL', width: contentW, justify: 'MAX' });
    const fab = makeButton('AI 매니저 · 요구서 정리', 'secondary', { action: 'overlay', target: 'OV-AI-MANAGER' });
    addChild(fabRow, fab);
    addChild(body, fabRow, true);
  }

  addChild(main, body, true);
  addChild(frame, main);
  return frame;
}

function renderOverlayFrame(ov) {
  const isDrawer = ov.kind === 'drawer';
  const isToast = ov.kind === 'toast';
  const isPopover = ov.kind === 'popover';
  const width = isToast ? 380 : isPopover ? 380 : isDrawer ? 460 : ov.kind === 'floatingChat' ? 440 : 540;

  const frame = makeAutoFrame(ov.id + ' · ' + (ov.title || ov.text), {
    dir: 'VERTICAL',
    width,
    p: isToast ? 14 : 24,
    gap: 12,
    bg: isToast ? C.inverseSurface : C.surfaceContainerLowest,
    border: isToast ? null : C.outlineVariant,
    radius: isToast ? 10 : 14,
    shadow: true,
  });

  if (isToast) {
    addChild(frame, makeText(ov.text, { size: 13, weight: 600, color: C.inverseOnSurface, width: width - 28 }));
    return frame;
  }

  const head = makeAutoFrame('OverlayHead', { dir: 'HORIZONTAL', width: width - 48, justify: 'SPACE_BETWEEN', align: 'CENTER' });
  addChild(head, makeText(ov.title, { size: 17, weight: 700, width: width - 110 }));
  addChild(head, makeButton('닫기', 'ghost', { action: 'close' }));
  addChild(frame, head, true);

  if (ov.subtitle) addChild(frame, makeText(ov.subtitle, { size: 12, color: C.onSurfaceVariant, width: width - 48 }));
  if (ov.body) addChild(frame, makeText(ov.body, { size: 13, color: C.onSurface, width: width - 48 }));

  if (ov.projectSelect) {
    addChild(frame, makeFieldRow('대상 프로젝트', ov.projectSelect, width - 48), true);
    addChild(frame, makeFieldRow('첨부 요구서 (PDF · DOCX · TXT · 카톡)', ov.attachment, width - 48), true);
  }

  for (const ch of (ov.checklist || [])) {
    const r = makeAutoFrame('CheckItem', { dir: 'HORIZONTAL', width: width - 48, p: 8, bg: C.surfaceContainerLow, radius: 8, justify: 'SPACE_BETWEEN' });
    addChild(r, makeText('☑ ' + ch.title, { size: 12, weight: 500, width: width - 130 }));
    addChild(r, makeText(ch.due, { size: 11, mono: true, color: C.primary }));
    addChild(frame, r, true);
  }

  for (const it of (ov.items || [])) {
    const r = makeAutoFrame('Item', { dir: 'HORIZONTAL', width: width - 48, p: 10, bg: C.surfaceContainerLow, radius: 8, justify: 'SPACE_BETWEEN', align: 'CENTER' });
    const l = makeAutoFrame('L', { dir: 'VERTICAL', gap: 2, width: width - 120 });
    addChild(l, makeText(it.title, { size: 13, weight: 600, width: width - 120 }));
    addChild(l, makeText(it.meta, { size: 11, color: C.onSurfaceVariant }));
    addChild(r, l);
    if (it.target) registerInteraction(r, { action: 'navigate', target: it.target, label: it.title });
    addChild(frame, r, true);
  }

  for (const f of (ov.fields || [])) {
    addChild(frame, makeFieldRow(f.label, f.value || f.placeholder, width - 48), true);
  }

  if (ov.collapsedSection) {
    const acc = makeAutoFrame('CollapsedAdvanced', { dir: 'HORIZONTAL', width: width - 48, p: 10, bg: C.surfaceContainerLow, border: C.outlineVariant, radius: 8 });
    addChild(acc, makeText('▸ ' + ov.collapsedSection, { size: 12, color: C.onSurfaceVariant, width: width - 68 }));
    addChild(frame, acc, true);
  }

  if (ov.actions && ov.actions.length) {
    const row = makeAutoFrame('OverlayActions', { dir: 'HORIZONTAL', gap: 8 });
    for (const a of ov.actions) addChild(row, makeButton(a.label, a.variant || 'secondary', a));
    addChild(frame, row);
  }

  return frame;
}

// ---------------------------------------------------------------------------
// Flow Page Builder + Visual Flow Connectors + Same-Page Prototype Reactions
// ---------------------------------------------------------------------------
async function buildFlowPage(flow, notify, pct) {
  let page = figma.root.children.find(p => p.name === flow.pageName);
  if (!page) {
    page = figma.createPage();
    page.name = flow.pageName;
  } else {
    for (const c of [...page.children]) c.remove();
  }
  await figma.setCurrentPageAsync(page);
  currentBuildPageId = page.id;
  const localReg = new Map();
  pageFrameRegistry.set(page.id, localReg);

  notify(pct, flow.pageName + ' 생성 중 (' + flow.screens.length + '개 화면, ' + flow.overlays.length + '개 오버레이)...');

  // Section header on canvas
  const banner = makeAutoFrame('FlowBanner/' + flow.id, {
    dir: 'VERTICAL',
    width: 1440,
    p: 28,
    gap: 8,
    bg: C.primary,
    radius: 16,
  });
  banner.x = 0;
  banner.y = 0;
  addChild(banner, makeText(flow.pageName + ' — ' + flow.title, { size: 28, weight: 700, color: C.onPrimary }));
  addChild(banner, makeText(flow.description, { size: 14, color: C.inversePrimary, width: 1380 }));
  page.appendChild(banner);

  // Lay out primary screens horizontally with visual step connectors
  let cursorX = 0;
  const screenY = 160;
  let maxScreenHeight = 960;
  let prevFrame = null;
  const linksBefore = pendingLinks.length;

  for (const scr of flow.screens) {
    const f = renderScreenFrame(scr);
    f.x = cursorX;
    f.y = screenY;
    page.appendChild(f);
    localReg.set(scr.id, { node: f, page, kind: 'screen' });

    if (prevFrame) {
      const arrow = makeAutoFrame('FlowArrow', {
        dir: 'HORIZONTAL',
        pt: 6, pb: 6, pl: 12, pr: 12,
        bg: C.secondaryContainer,
        border: C.secondary,
        radius: 999,
      });
      addChild(arrow, makeText('→ ' + scr.id, { size: 12, weight: 700, mono: true, color: C.onSecondaryContainer }));
      arrow.x = prevFrame.x + prevFrame.width + 24;
      arrow.y = screenY + 40;
      page.appendChild(arrow);
    }

    maxScreenHeight = Math.max(maxScreenHeight, f.height);
    cursorX += f.width + 140;
    prevFrame = f;
  }

  // Collect all overlays belonging to this flow PLUS shared overlays referenced by this page's screens
  const neededOverlayIds = new Set(flow.overlays.map(o => o.id));
  const crossFlowScreenIds = new Set();
  for (let i = linksBefore; i < pendingLinks.length; i++) {
    const tId = pendingLinks[i].targetId;
    if (!tId) continue;
    if (allOverlaysById.has(tId)) neededOverlayIds.add(tId);
    else if (!localReg.has(tId) && allScreensById.has(tId)) crossFlowScreenIds.add(tId);
  }

  // Lay out Overlays row below screens
  const overlayY = screenY + maxScreenHeight + 120;
  const ovHeader = makeAutoFrame('OverlaysHeading', {
    dir: 'HORIZONTAL',
    pt: 8, pb: 8, pl: 16, pr: 16,
    bg: C.surfaceContainerHigh,
    radius: 8,
  });
  addChild(ovHeader, makeText('연결된 모달 · 우측 슬라이드 드로어 · 확인 다이얼로그 · 토스트 오버레이', { size: 15, weight: 700, color: C.primary }));
  ovHeader.x = 0;
  ovHeader.y = overlayY - 52;
  page.appendChild(ovHeader);

  let ovX = 0;
  let maxOvH = 300;
  const renderedOvIds = new Set();
  // Two-pass queue so overlays that trigger toasts also bring those toasts onto the same page
  const ovQueue = Array.from(neededOverlayIds);
  while (ovQueue.length > 0) {
    const ovId = ovQueue.shift();
    if (renderedOvIds.has(ovId)) continue;
    const ov = allOverlaysById.get(ovId);
    if (!ov) continue;
    renderedOvIds.add(ovId);
    const beforeOvLinks = pendingLinks.length;
    const f = renderOverlayFrame(ov);
    f.x = ovX;
    f.y = overlayY;
    page.appendChild(f);
    localReg.set(ov.id, { node: f, page, kind: ov.kind });
    ovX += f.width + 48;
    maxOvH = Math.max(maxOvH, f.height);

    for (let j = beforeOvLinks; j < pendingLinks.length; j++) {
      const subTarget = pendingLinks[j].targetId;
      if (subTarget && allOverlaysById.has(subTarget) && !renderedOvIds.has(subTarget)) {
        ovQueue.push(subTarget);
      } else if (subTarget && !localReg.has(subTarget) && allScreensById.has(subTarget)) {
        crossFlowScreenIds.add(subTarget);
      }
    }
  }

  // Cross-Flow Handoff Portal Cards (keeps 100% of Figma Prototype buttons live within same page)
  if (crossFlowScreenIds.size > 0) {
    const portalY = overlayY + maxOvH + 100;
    const pHead = makeAutoFrame('CrossFlowHeading', {
      dir: 'HORIZONTAL',
      pt: 8, pb: 8, pl: 16, pr: 16,
      bg: C.secondaryContainer,
      radius: 8,
    });
    addChild(pHead, makeText('다른 Flow 페이지로 이어지는 연결 화면 (Cross-Flow Handoff)', { size: 14, weight: 700, color: C.onSecondaryContainer }));
    pHead.x = 0;
    pHead.y = portalY - 48;
    page.appendChild(pHead);

    let pX = 0;
    for (const targetId of crossFlowScreenIds) {
      const meta = allScreensById.get(targetId);
      if (!meta) continue;
      const card = makeCard('Handoff/' + targetId, 340, { p: 20, gap: 10, bg: C.surfaceContainerLow, border: C.secondary });
      addChild(card, makeBadge(meta.flow.pageName, 'secondary'));
      addChild(card, makeText(meta.screen.id + ' · ' + meta.screen.title, { size: 16, weight: 700, width: 300 }));
      addChild(card, makeText('경로: ' + meta.screen.route + ' · 좌측 페이지 목록에서 "' + meta.flow.pageName + '"으로 이동해 상세 화면을 확인하세요.', { size: 12, color: C.onSurfaceVariant, width: 300 }));
      addChild(card, makeButton('이전 화면으로 돌아가기', 'secondary', { action: 'close' }));
      card.x = pX;
      card.y = portalY;
      page.appendChild(card);
      localReg.set(targetId, { node: card, page, kind: 'handoff' });
      pX += 372;
    }
  }

  const startEntry = localReg.get(flow.startScreenId);
  if (startEntry) {
    page.flowStartingPoints = [{ nodeId: startEntry.node.id, name: flow.title }];
  }

  return { page, screenCount: flow.screens.length, overlayCount: flow.overlays.length };
}

async function wirePrototypeReactions(notify) {
  notify(92, '버튼·탭·모달·드로어 Figma Prototype 인터랙션 연결 중...');
  let wired = 0;
  for (const link of pendingLinks) {
    if (!link.sourceNode || !link.sourceNode.setReactionsAsync) continue;
    if (link.action === 'close') {
      await link.sourceNode.setReactionsAsync([
        { trigger: { type: 'ON_CLICK' }, actions: [{ type: 'CLOSE' }] },
      ]);
      wired++;
      continue;
    }
    const localReg = pageFrameRegistry.get(link.pageId);
    if (!localReg) continue;
    const targetEntry = localReg.get(link.targetId);
    if (!targetEntry || targetEntry.page.id !== link.pageId) continue;
    const isOverlay = link.action === 'overlay' || link.action === 'toast' || targetEntry.kind !== 'screen';
    const navType = isOverlay ? 'OVERLAY' : 'NAVIGATE';
    await link.sourceNode.setReactionsAsync([
      {
        trigger: { type: 'ON_CLICK' },
        actions: [
          {
            type: 'NODE',
            destinationId: targetEntry.node.id,
            navigation: navType,
            transition: {
              type: isOverlay ? 'DISSOLVE' : 'SMART_ANIMATE',
              easing: { type: 'EASE_OUT' },
              duration: isOverlay ? 0.18 : 0.22,
            },
          },
        ],
      },
    ]);
    wired++;
  }
  return wired;
}

// ---------------------------------------------------------------------------
// Entry Point (supports both Figma Desktop UI and headless test runner)
// ---------------------------------------------------------------------------
async function runGeneration(scope = 'all') {
  pendingLinks.length = 0;
  pageFrameRegistry.clear();
  currentBuildPageId = null;
  const notify = (percent, message) => {
    if (figma.ui && figma.ui.postMessage) {
      figma.ui.postMessage({ type: 'PROGRESS', percent, message });
    }
  };

  const fonts = await resolveAndLoadFonts();
  notify(5, '폰트 준비 완료: ' + fonts.sansFam + ' / ' + fonts.monoFam);

  let totalScreens = 0;
  let totalOverlays = 0;
  let pagesBuilt = 0;

  if (scope === 'all' || scope === 'design-system') {
    await buildDesignSystemPage(notify);
    pagesBuilt++;
  }

  const targetFlows = scope === 'all'
    ? SPEC.flows
    : SPEC.flows.filter(f => f.id === scope);

  for (let i = 0; i < targetFlows.length; i++) {
    const fl = targetFlows[i];
    const pct = 20 + Math.round(((i + 1) / Math.max(1, targetFlows.length)) * 68);
    const res = await buildFlowPage(fl, notify, pct);
    totalScreens += res.screenCount;
    totalOverlays += res.overlayCount;
    pagesBuilt++;
  }

  const wired = await wirePrototypeReactions(notify);
  const summary = pagesBuilt + '페이지, ' + totalScreens + '화면, ' + totalOverlays + '오버레이, ' + wired + '개 프로토타입 인터랙션 생성 완료';
  if (figma.ui && figma.ui.postMessage) {
    figma.ui.postMessage({ type: 'DONE', summary });
  }
  return { pagesBuilt, totalScreens, totalOverlays, wired, fonts };
}

if (typeof figma !== 'undefined' && typeof __TEST_MODE__ === 'undefined') {
  figma.showUI(__html__, { width: 420, height: 520, title: 'Freelance Hub Figma Generator' });
  figma.ui.onmessage = async (msg) => {
    if (msg && msg.type === 'GENERATE') {
      try {
        await runGeneration(msg.scope || 'all');
      } catch (err) {
        figma.ui.postMessage({ type: 'ERROR', message: String(err && err.stack ? err.stack : err) });
      }
    }
  };
}
