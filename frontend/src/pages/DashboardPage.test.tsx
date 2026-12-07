import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { describe, expect, it } from 'vitest'

import { meKey, type User } from '../api/auth'
import { actionQueueKey, clientServiceKey } from '../api/clientService'
import { projectCalendarKey } from '../api/projectCalendar'
import { keys, type Dashboard } from '../api/projects'
import { DashboardPage } from './DashboardPage'

const user = {
  id: 'u-1',
  name: '김서연',
  email: 'sy@example.test',
  job_type: 'design',
  preferred_mode: 'freelancer',
  issuer_name: '김서연 스튜디오',
  bank_name: '토스뱅크',
  bank_account: '1000-0000-0000',
  issuer_email: 'sy@example.test',
} as User

function makeDashboard(overrides: Partial<Dashboard> = {}): Dashboard {
  return {
    today: '2026-12-06',
    active_projects: 2,
    tasks_completed_this_month: 5,
    tasks_due_this_week: 2,
    tasks_due_today: 0,
    nearest_due_date: '2026-12-08',
    billed_this_month: '4000000',
    received_this_month: '2500000',
    paid_total: '9500000',
    outstanding_total: '1200000',
    projects: [
      {
        id: 'proj-1',
        name: '모드 스튜디오 웹 리뉴얼',
        job_type: 'design',
        status: 'active',
        client: { id: 'c-1', name: '모드 스튜디오' },
        start_date: '2026-11-20',
        due_date: '2026-12-08',
        contract_amount: '3000000',
        total_tasks: 8,
        done_tasks: 5,
        progress_pct: 63,
        billed_amount: '1500000',
        paid_amount: '1500000',
        outstanding_amount: '1200000',
        has_contract: true,
        version: '2026-12-06T00:00:00Z',
      },
    ],
    upcoming: [
      {
        task_id: 'task-1',
        title: '2차 시안 피드백 반영',
        project_id: 'proj-1',
        project_name: '모드 스튜디오 웹 리뉴얼',
        due_date: '2026-12-08',
      },
    ],
    invoices: [],
    todos: [
      {
        kind: 'stage_to_bill',
        title: '잔금 인보이스 발행',
        detail: '모드 스튜디오 웹 리뉴얼',
        target: 'invoice_new',
        target_id: 'proj-1',
        due_date: null,
        tone: 'action',
      },
      {
        kind: 'task_due',
        title: '2차 시안 피드백 반영',
        detail: '모드 스튜디오 웹 리뉴얼',
        target: 'project',
        target_id: 'proj-1',
        due_date: '2026-12-08',
        tone: 'action',
      },
    ],
    ai_briefing: null,
    ...overrides,
  }
}

function renderDashboard(dashboard: Dashboard) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(meKey, user)
  qc.setQueryData(keys.dashboard, dashboard)
  qc.setQueryData(keys.projectList('all'), { items: dashboard.projects, total: dashboard.projects.length })
  qc.setQueryData(actionQueueKey, [])
  qc.setQueryData(clientServiceKey('/inbox'), [])
  qc.setQueryData(['personal-calendar', user.id, '2026-12'], [
    {
      id: 'pe-1',
      title: '치과 예약',
      notes: '오후 3시',
      scheduled_on: '2026-12-06',
      is_done: false,
      updated_at: '2026-12-06T00:00:00Z',
    },
  ])
  qc.setQueryData([...projectCalendarKey, user.id, '2026-12'], [])
  qc.setQueryData([...keys.dashboard, 'calendar', '2026-12'], dashboard.upcoming)
  qc.setQueryData([...keys.dashboard, 'project-milestones', '2026-12'], [])

  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/dashboard']}>
        <Routes>
          <Route element={<Outlet context={user} />}>
            <Route path="/dashboard" element={<DashboardPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('DashboardPage Stitch upgraded 4-card flow', () => {
  it('renders weekly calendar strip, inline day focus, real vs non-checkable actions, and D-day projects while hiding AI briefing when clean', () => {
    const html = renderDashboard(makeDashboard())

    // 1. 주간 캘린더 스트립 + 이동 + 전체 캘린더 + 선택일 인라인 일정
    expect(html).toContain('이번 주 일정')
    expect(html).toContain('12.06 - 12.12')
    expect(html).toContain('전체 캘린더')
    expect(html).toContain('aria-label="이전 주"')
    expect(html).toContain('aria-label="다음 주"')
    expect(html).toContain('치과 예약')

    // 2. 할 일 / 대기 탭: 실제 완료 가능한 작업만 체크 버튼, 인보이스 발행은 체크 버튼 없이 '발행하기' 버튼
    expect(html).toContain('지금 처리할 일')
    expect(html).toContain('상대방 대기')
    expect(html).toContain('aria-label="2차 시안 피드백 반영 완료 처리"')
    expect(html).not.toContain('aria-label="잔금 인보이스 발행 완료 처리"')
    expect(html).toContain('발행하기')

    // 3. 실제 주의 항목(계약서 caution · 연체 인보이스 · 1일 이내 마감)이 없으면 AI 브리핑 숨김
    expect(html).not.toContain('AI 매니저 브리핑')

    // 4. 진행 프로젝트 현황: D-day, 직군, 작업 수, 미수금, 빠른 이동 칩
    expect(html).toContain('진행 프로젝트 현황')
    expect(html).toContain('D-2')
    expect(html).toContain('디자이너')
    expect(html).toContain('작업 5/8')
    expect(html).toContain('미수 1,200,000원')
    expect(html).toContain('보드')
    expect(html).toContain('청구')
  })

  it('shows priority 1 contract caution briefing when ai_briefing exists', () => {
    const html = renderDashboard(
      makeDashboard({
        ai_briefing: {
          contract_id: 'c-99',
          contract_title: '브라이트앱 수정 계약서',
          caution_count: 2,
          clause_title: '수정 횟수 제한 없음',
          explanation: '제4조에 수정 횟수 제한이 빠져 있습니다.',
          draft_message: '수정 횟수를 3회로 명시 부탁드립니다.',
          evidence_page: 2,
        },
      }),
    )

    expect(html).toContain('AI 매니저 브리핑')
    expect(html).toContain('브라이트앱 수정 계약서 주의 조항 2건')
    expect(html).toContain('2쪽 원문 근거')
    expect(html).toContain('수정 횟수를 3회로 명시 부탁드립니다.')
    expect(html).toContain('/contracts/c-99/analysis')
  })

  it('falls back to priority 2 overdue invoice briefing when contract caution is absent', () => {
    const html = renderDashboard(
      makeDashboard({
        ai_briefing: null,
        invoices: [
          {
            invoice_id: 'inv-7',
            invoice_no: 'INV-2026-007',
            title: '잔금 청구',
            project_id: 'proj-1',
            client_name: '스튜디오 온',
            total: '1200000',
            paid_amount: '0',
            balance: '1200000',
            due_date: '2026-12-03',
            payment_status: 'unpaid',
            is_overdue: true,
          },
        ],
      }),
    )

    expect(html).toContain('AI 매니저 브리핑')
    expect(html).toContain('스튜디오 온 연체 입금 1,200,000원')
    expect(html).toContain('안내 문구 복사')
    expect(html).toContain('/invoices/inv-7')
  })

  it('falls back to priority 3 urgent task briefing when due within 1 day', () => {
    const html = renderDashboard(
      makeDashboard({
        ai_briefing: null,
        invoices: [],
        upcoming: [
          {
            task_id: 'task-urgent',
            title: '최종 시안 전달',
            project_id: 'proj-1',
            project_name: '모드 스튜디오 웹 리뉴얼',
            due_date: '2026-12-07',
          },
        ],
      }),
    )

    expect(html).toContain('AI 매니저 브리핑')
    expect(html).toContain('모드 스튜디오 웹 리뉴얼 마감 임박')
    expect(html).toContain('내일 마감')
    expect(html).toContain('진행 공유 복사')
  })
})
