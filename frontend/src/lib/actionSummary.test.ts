import { describe, expect, it } from 'vitest'
import type { ActionQueueItem } from '../api/dealEngine'
import { mergeUnifiedActions, summarizeNotifications, type InboxRow, type Todo } from './actionSummary'

describe('invoice tasks from project payment stages', () => {
  it('combines the same stage but retains other stages with the same title', () => {
    const eligible: ActionQueueItem = {
      key: 'bill-eligible:entitlement',
      side: 'freelancer',
      category: 'billing_eligible',
      priority: 75,
      project_id: 'project',
      project_name: '가상 프로젝트',
      counterparty_name: '',
      title: '선금 40% 청구 가능',
      detail: '1,200,000원',
      target_id: 'entitlement',
      payment_term_id: 'first',
      version_ref: '',
      required_action: '인보이스 작성',
      is_overdue: true,
      href: '/projects/project?engine=entitlements',
    }
    const first: Todo = {
      kind: 'stage_to_bill',
      title: '선금 40% 청구하기',
      detail: '가상 프로젝트 · 1,200,000원',
      target: 'invoice_new',
      target_id: 'project',
      payment_term_id: 'first',
      tone: 'action',
    }
    const second: Todo = { ...first, payment_term_id: 'second' }
    const { mine } = mergeUnifiedActions([eligible], [], [first, second])
    expect(mine.map(({ href, actionLabel }) => ({ href, actionLabel }))).toEqual([
      { href: '/invoices/new?project=project&term=first', actionLabel: '인보이스 작성' },
      { href: '/invoices/new?project=project&term=second', actionLabel: '인보이스 작성' },
    ])
    expect(new Set(mine.map(({ key }) => key)).size).toBe(2)
    expect(mine.map(({ isOverdue }) => isOverdue)).toEqual([true, false])
  })
})

it('오늘 마감 알림은 프로젝트 일정에서 해당 작업을 연다', () => {
  const todo: Todo = {
    kind: 'task_due', title: '마감 임박 · 시안 전달', detail: '웹사이트',
    target: 'project', target_id: 'p1', tone: 'info', due_date: '2026-12-07',
  }
  const { mine } = mergeUnifiedActions([], [], [todo], [{
    title: '시안 전달', project_id: 'p1', project_name: '웹사이트',
    task_id: 't1', due_date: '2026-12-07',
  }])
  expect(mine[0]?.href).toBe('/projects/p1?tab=schedule&task=t1')
})

it('현재 역할의 작업과 의뢰만 집계하고 같은 견적 준비 항목을 한 번 센다', () => {
  const recovery: ActionQueueItem = {
    key: 'recovery', side: 'freelancer', category: 'manager_recovery', priority: 80,
    project_id: 'p1', project_name: '프로젝트', counterparty_name: '',
    title: '담당자 복구 승인 요청', detail: '', target_id: 'r1',
    version_ref: 'recovery', required_action: '복구 승인·거절', is_overdue: false,
    href: '/projects/p1?engine=governance',
  }
  const quote: ActionQueueItem = {
    ...recovery, key: 'quote', side: 'client', category: 'inquiry_preparation', target_id: 'q1',
    title: '견적 확인', project_id: null, href: '/client/inquiries?quote=q1',
  }
  const inboxRow: InboxRow = {
    project_id: 'p1', project_name: '프로젝트', event_id: 'event', kind: 'conversation',
    title: '고객 답변', detail: '', bucket: 'mine', side: 'freelancer',
  }
  const inquiry = {
    inquiry_id: 'i1', quote_id: 'q1', quote_seq: 1, workspace_id: 'w1',
    title: '견적', counterparty_name: '전문가', side: 'client' as const,
    preparation_state: 'ready' as const, next_action: '견적 수락', view_url: '/client/inquiries?quote=q1',
  }
  const input = {
    queueItems: [recovery, quote],
    inboxRows: [inboxRow, { ...inboxRow, event_id: 'other', side: 'client' as const }],
    todos: [{
      kind: 'invoice_overdue', target: 'invoice', target_id: 'invoice', tone: 'warning',
      title: '연체 입금 확인', detail: '',
    } satisfies Todo],
    upcoming: [],
    inquiryItems: [
      inquiry,
      { ...inquiry, quote_id: 'q2' },
      { ...inquiry, side: 'freelancer' as const },
    ],
  }
  const client = summarizeNotifications({ ...input, side: 'client' })
  expect(client.actionItems.map((item) => item.href)).toEqual([
    '/client/inquiries?quote=q1', '/client/projects/p1?tab=conversation',
  ])
  expect(client.inquiryItems.map((item) => item.quote_id)).toEqual(['q2'])
  expect(client.invoiceActionCount).toBe(0)
  expect(client.totalCount).toBe(3)

  const freelancer = summarizeNotifications({ ...input, side: 'freelancer' })
  expect(freelancer.actionItems.map((item) => item.title)).toContain('새 담당자 확인 요청')
  expect(freelancer.actionItems.find((item) => item.key === 'aq:recovery')?.meta).toContain('새 담당자 확인')
  expect(freelancer.inquiryItems.map((item) => item.side)).toEqual(['freelancer'])
  expect(freelancer.invoiceActionCount).toBe(1)
  expect(freelancer.totalCount).toBe(4)
})

it('예정 마감 목록에 없는 연체 작업도 열고 완료할 수 있다', () => {
  const { mine } = mergeUnifiedActions([], [], [{
    kind: 'task_due', title: '마감 지남 · 시안 전달', detail: '웹사이트',
    target: 'project', target_id: 'p1', tone: 'warning', due_date: '2026-12-01',
    task_id: 'overdue-task', task_status: 'doing',
  }])
  expect(mine[0]).toMatchObject({
    href: '/projects/p1?tab=schedule&task=overdue-task',
    completableTask: { taskId: 'overdue-task', projectId: 'p1', previousStatus: 'doing' },
  })
})
