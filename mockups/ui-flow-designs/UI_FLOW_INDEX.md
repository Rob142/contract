# Freelance Hub — 상용 리디자인 UI-Flow & 전체 뷰 목업 디자인 (12종)

작성일: 2026-12-06  
목적: 1인 계약서 MVP와 양방향 클라이언트 협업·6개 직군 도구·사건 기반 AI를 단일 상용 SaaS 디자인 시스템(Linear · Stripe · 토스 비즈니스 톤)으로 통폐합한 전체 UI-Flow 및 12개 핵심 뷰 시안.

---

## 1. 전체 UI-Flow

```mermaid
flowchart LR
  V01["V01 가입·초대 진입<br/>(단일 계정·이메일 확인)"] --> SW{작업 공간 선택<br/>탐색 위치만 전환}
  SW -->|내 프리랜서 업무| V02["V02 프리랜서 홈 대시보드<br/>(KPI·정산 바·1줄 액션·마감)"]
  SW -->|고객 의뢰 공간| V09["V09 고객 결정 포털<br/>(승인·자료·일정 경량 뷰)"]

  V02 --> V03["V03 의뢰·견적<br/>(발송 전 검증·AI 누락 질문)"]
  V03 --> V04["V04 프로젝트 목록<br/>(거래별 구조·미참여 격리)"]
  V04 --> V05["V05 웹 개발 프로젝트<br/>(외부 발주서 충돌·변경·AI)"]
  V04 --> V06["V06 통역 회차 프로젝트<br/>(시간 자동계산·현장/비용 분리)"]
  V04 --> V07["V07 단건 경량 프로젝트<br/>(3탭 경량·도구 on/off 드로어)"]

  V05 & V06 & V07 --> V08["V08 청구·입금·종료<br/>(영수증 발행 시트·업무/정산 분리)"]
  V08 --> V12["V12 전체 정산·미수 장부<br/>(월별 차트·미수금 추적)"]

  V09 --> V10["V10 고객 검수·승인<br/>(영수증 승인·권한 차단)"]
  V02 & V09 --> V11["V11 계정·권한·공석 회복<br/>(4권한 매트릭스·거래별 직군)"]
```

---

## 2. 전체 뷰 목업 디자인 목록 (12종)

| 번호 | 화면 | 파일 | 핵심 UX 포인트 |
|---|---|---|---|
| **V01** | 가입 · 첫 할 일 & 초대 이메일 확인 | [`01_signup_invite_verification.jpg`](./01_signup_invite_verification.jpg) | 단일 계정 가입 + 이메일 소유 확인 후 3종 초대(팀·연결·검수) 최소 상세 미리보기 |
| **V02** | 프리랜서 홈 대시보드 | [`02_freelancer_home_dashboard.jpg`](./02_freelancer_home_dashboard.jpg) | 3중 중복 할 일을 1줄 액션 테이블로 통합 + 정산 파이프라인 누적 바 + 마감 타임라인 |
| **V03** | 의뢰 · 견적 (사전 검증 + AI) | [`03_inquiries_quotes_ai.jpg`](./03_inquiries_quotes_ai.jpg) | 발송 전 거래 분류·지급/검수 검증 + 컴팩트 인라인 AI 누락 질문 초안 + 상단 의뢰 보완함 |
| **V04** | 프로젝트 목록 | [`04_projects_list.jpg`](./04_projects_list.jpg) | 거래별 지급 진행 바·활성 모듈 칩 + 공간 멤버지만 미참여 프로젝트 접근 격리 |
| **V05** | 웹 개발 프로젝트 (사례 A) | [`05_project_web_dev_case_a.jpg`](./05_project_web_dev_case_a.jpg) | 외부 발주서 PDF 충돌 비교 + 변경 합의(Change Order) + 빌드 미리보기 & 인라인 AI 의견 정리 |
| **V06** | 통역 회차 프로젝트 (사례 B) | [`06_project_interpreter_case_b.jpg`](./06_project_interpreter_case_b.jpg) | 약정 단가 기반 자동 계산 영수증 + `[1단계 현장 시간 확인]` / `[2단계 상한 초과비 승인]` 분리 |
| **V07** | 단건 경량 디자인 (사례 C) | [`07_project_lightweight_case_c.jpg`](./07_project_lightweight_case_c.jpg) | 계약서·인수인계 없는 경량 3탭 + 수정 회차 카운터 + 우측 `프로젝트 도구 구성` 토글 드로어 |
| **V08** | 청구 · 입금 · 종료 점검 | [`08_billing_closure_receipt.jpg`](./08_billing_closure_receipt.jpg) | 선금 즉시·부분 승인·미합의 차단 청구 자격표 + 영수증형 발행 시트 + 업무/정산 종료 분리 |
| **V09** | 고객 결정 포털 (`모노 스튜디오`) | [`09_client_home_portal.jpg`](./09_client_home_portal.jpg) | 프리랜서보다 훨씬 가벼운 밀도 — 지금 확인할 3건 카드 + 제출 자료 + 확정 공유 일정 |
| **V10** | 고객 검수 · 승인 & 권한 차단 | [`10_client_review_permission_modal.jpg`](./10_client_review_permission_modal.jpg) | 댓글과 상단 결정 바 분리 + 우측 영수증형 승인 시트 + 현장 실무자 비용 합의 차단 배너 |
| **V11** | 계정 · 4권한 · 공석 회복 | [`11_settings_permissions_recovery.jpg`](./11_settings_permissions_recovery.jpg) | 1명 겸임/실무·비용 분리 프리셋 + 본문 비노출 관리자 공석 회복 + 거래별 직군 독립성 |
| **V12** | 전체 정산 · 미수금 장부 | [`12_global_settlement_ledger.jpg`](./12_global_settlement_ledger.jpg) | 월별 입금·미수 막대 차트 + 업무 종료 후 남은 미수금 추적 테이블 |
