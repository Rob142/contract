import type { QueryClient } from '@tanstack/react-query'
import { api, ApiError } from '../api/client'
import type { InquiryAction } from '../api/clientService'
import type { ActionQueueItem } from '../api/dealEngine'
import { keys, type Dashboard, type Task, type TaskStatus } from '../api/projects'
import { formatShortDate } from './format'
import { showToast } from './toast'

export type Todo = Dashboard['todos'][number]
export type UpcomingTask = Dashboard['upcoming'][number]
type ActionSide = InquiryAction['side']
type IncompleteTaskStatus = Exclude<TaskStatus, 'done'>
type CompletableTask = { taskId: string; projectId: string; previousStatus?: IncompleteTaskStatus }

export type InboxRow = {
  project_id: string
  project_name: string
  event_id: string
  kind: 'conversation' | 'deliveries' | 'schedule' | 'professional' | 'tasks'
  title: string
  detail: string
  bucket: 'mine' | 'waiting'
  side: 'freelancer' | 'client'
}

export type UnifiedActionItem = {
  key: string
  href: string
  badgeClass: string
  badgeLabel: string
  title: string
  meta: string
  priority: number
  isOverdue?: boolean
  side?: 'freelancer' | 'client'
  /** 우측 1차 행동 버튼 라벨 (발행하기 · 검토하기 · 응답하기 등) */
  actionLabel?: string
  actionTone?: 'primary' | 'danger' | 'neutral'
  dueDate?: string | null
  projectName?: string
  /** 실제 완료 처리(POST /tasks/{id}/move)가 가능한 작업 ID */
  completableTask?: CompletableTask
}

export async function completeScheduleTask(qc: QueryClient, { taskId, projectId, previousStatus }: CompletableTask, title: string) {
  const refresh = () => Promise.all([
    qc.invalidateQueries({ queryKey: keys.dashboard }),
    qc.invalidateQueries({ queryKey: keys.projects }),
  ])
  const move = (status: TaskStatus) => api('POST', `/tasks/${taskId}/move`, { status, index: 0 })
  const reportFailure = async (error: unknown, message: string) => {
    if (error instanceof ApiError && error.status === 409) {
      showToast(`${message} 변경된 내용을 다시 불러올게요.`, { tone: 'warning' })
      await refresh()
    } else {
      showToast(`${message} 다시 시도해 주세요.`, { tone: 'warning' })
    }
  }
  try {
    const status = previousStatus ?? (await api<Task[]>('GET', `/projects/${projectId}/tasks`))
      .find((task) => task.id === taskId)?.status
    if (status !== 'todo' && status !== 'doing') {
      showToast('작업 상태가 바뀌었어요. 변경된 내용을 다시 불러올게요.', { tone: 'warning' })
      await refresh()
      return
    }
    await move('done')
    await refresh()
    showToast(`«${title}» 작업을 완료했어요.`, {
      action: {
        label: '되돌리기',
        onClick: async () => {
          try {
            await move(status)
            await refresh()
          } catch (error) {
            await reportFailure(error, '작업 완료를 되돌리지 못했어요.')
          }
        },
      },
    })
  } catch (error) {
    await reportFailure(error, '작업을 완료하지 못했어요.')
  }
}

export function invoiceActionItems(items: readonly UnifiedActionItem[]): UnifiedActionItem[] {
  return items.filter(({ href }) => /^\/invoices(?:[/?#]|$)/.test(href ?? ''))
}

export function todoPath(t: Todo, task?: UpcomingTask): string {
  switch (t.target) {
    case 'contract':
      return `/contracts/${t.target_id}`
    case 'contract_project':
      return `/contracts/${t.target_id}/project`
    case 'invoice':
      return `/invoices/${t.target_id}`
    case 'invoice_new': {
      const params = new URLSearchParams({ project: t.target_id })
      if (t.payment_term_id) params.set('term', t.payment_term_id)
      return `/invoices/new?${params}`
    }
    case 'project':
      if (t.kind === 'task_due') {
        const search = new URLSearchParams({ tab: 'schedule' })
        const taskId = t.task_id ?? task?.task_id
        if (taskId) search.set('task', taskId)
        return `/projects/${t.target_id}?${search}`
      }
      return t.kind === 'client_revision' || t.kind === 'client_feedback'
        ? `/projects/${t.target_id}?section=share`
        : `/projects/${t.target_id}`
    case 'project_revision':
      return `/projects/${t.target_id}/revise`
  }
}

const TODO_BADGE: Record<Todo['tone'], string> = {
  warning: 'badge badge-red',
  action: 'badge badge-green',
  info: 'badge badge-gray',
}

const TODO_LABEL: Record<Todo['tone'], string> = {
  warning: '급함',
  action: '할 일',
  info: '추천',
}

const INBOX_KIND_LABEL: Record<InboxRow['kind'], string> = {
  conversation: '대화',
  deliveries: '검수',
  schedule: '일정',
  professional: '자료',
  tasks: '고객 자료',
}

const inboxTabFor = (kind: InboxRow['kind']) =>
  kind === 'tasks' ? 'schedule' : kind === 'professional' ? 'professional' : kind

function inboxPath(row: InboxRow): string {
  const projects = row.side === 'client' ? '/client/projects' : '/projects'
  return `${projects}/${row.project_id}?tab=${inboxTabFor(row.kind)}`
}

export function normalizeActionText(text: string): string {
  return text
    .replace(/담당자 복구 승인 요청/g, '새 담당자 확인 요청')
    .replace(/복구 승인·거절/g, '새 담당자 확인')
    .replace(/후임 담당자 지정을 요청했습니다/g, '새 담당자 지정을 요청했어요')
    .replace(/기본 업무 종류 보완 요청/g, '기본 업무 종류를 확인해 주세요')
    .replace(/기본 직군/g, '기본 업무 종류')
    .replace(/자료 충분성 확인|충분성 확인/g, '받은 자료 확인')
    .replace(/외부 발주서 금액 충돌/g, '발주서 금액 확인')
    .replace(/리마인드를 보내세요/g, '알림을 보내 주세요')
}

function todoActionSpec(t: Todo): { actionLabel: string; actionTone: 'primary' | 'danger' | 'neutral' } {
  switch (t.kind) {
    case 'invoice_overdue':
      return { actionLabel: '입금 확인', actionTone: 'danger' }
    case 'invoice_due_soon':
      return { actionLabel: '인보이스 보기', actionTone: 'neutral' }
    case 'invoice_draft':
      return { actionLabel: '초안 보기', actionTone: 'primary' }
    case 'stage_to_bill':
      return { actionLabel: '인보이스 작성', actionTone: 'primary' }
    case 'contract_review':
      return { actionLabel: '검토 필요', actionTone: 'danger' }
    case 'contract_failed':
      return { actionLabel: '다시 추출', actionTone: 'danger' }
    case 'contract_to_project':
      return { actionLabel: '프로젝트 만들기', actionTone: 'primary' }
    case 'contract_revision':
      return { actionLabel: '수정 반영', actionTone: 'primary' }
    case 'client_revision':
    case 'client_feedback':
      return { actionLabel: '피드백 보기', actionTone: t.tone === 'warning' ? 'danger' : 'primary' }
    case 'task_due':
      return { actionLabel: '작업 보기', actionTone: 'neutral' }
  }
}

/** 대시보드와 헤더 '내 차례'가 동일한 숫자와 목록을 쓰도록 통합·중복 묶기한다. */
export function mergeUnifiedActions(
  queueItems: ActionQueueItem[],
  inboxRows: InboxRow[],
  todos: Todo[],
  upcoming: UpcomingTask[] = [],
  side?: ActionSide,
): { mine: UnifiedActionItem[]; waiting: UnifiedActionItem[] } {
  const mine: UnifiedActionItem[] = []
  const coveredProjectCats = new Set<string>()
  const inbox = inboxRows.filter((item) => item.side === (side ?? 'freelancer'))
  const visibleTodos = side === 'client' ? [] : todos
  const stagesToBill = new Map(
    visibleTodos.flatMap((todo) =>
      todo.kind === 'stage_to_bill' && todo.payment_term_id ? [[todo.payment_term_id, todo] as const] : [],
    ),
  )
  const matchedBillingStages = new Set<Todo>()

  const linkedTaskIds = new Set(visibleTodos.filter((todo) => todo.kind === 'task_due').map((todo) => todo.task_id))
  const remainingTasks = [...new Map(upcoming.map((task) => [task.task_id, task])).values()]
    .filter((task) => !linkedTaskIds.has(task.task_id))

  for (const item of queueItems) {
    if (side && item.side !== side) continue
    const stage = item.category === 'billing_eligible' && item.payment_term_id
      ? stagesToBill.get(item.payment_term_id)
      : undefined
    if (stage && matchedBillingStages.has(stage)) continue
    if (stage) matchedBillingStages.add(stage)
    if (item.project_id) {
      coveredProjectCats.add(`${item.project_id}:${item.category}`)
    }
    const href = stage
      ? todoPath(stage)
      : item.category === 'manager_recovery' && item.project_id
        ? `/projects/${item.project_id}?tab=members`
        : item.href
    mine.push({
      key: `aq:${item.key}`,
      href,
      badgeClass: item.is_overdue
        ? 'badge badge-red'
        : item.side === 'client'
          ? 'badge badge-info'
          : 'badge badge-green',
      badgeLabel: item.is_overdue ? '기한 지남' : item.side === 'client' ? '의뢰 공간' : '내 차례',
      title: stage?.title ?? normalizeActionText(item.title),
      meta: stage?.detail ?? [item.project_name, normalizeActionText(item.detail || item.required_action)].filter(Boolean).join(' · '),
      priority: item.is_overdue ? 200 : 100 + item.priority,
      isOverdue: item.is_overdue,
      side: item.side,
      actionLabel: stage ? todoActionSpec(stage).actionLabel : item.is_overdue ? '지금 확인' : '처리하기',
      actionTone: item.is_overdue ? 'danger' : 'primary',
      projectName: item.project_name ?? undefined,
    })
  }

  for (const row of inbox) {
    if (row.bucket !== 'mine') continue
    if (row.kind === 'deliveries' && coveredProjectCats.has(`${row.project_id}:delivery_review`)) continue
    if (
      row.kind === 'tasks' &&
      (coveredProjectCats.has(`${row.project_id}:material_request`) ||
        coveredProjectCats.has(`${row.project_id}:material_sufficiency`))
    ) {
      continue
    }
    mine.push({
      key: `inbox:${row.kind}:${row.event_id}`,
      href: inboxPath(row),
      badgeClass: 'badge badge-info',
      badgeLabel: INBOX_KIND_LABEL[row.kind],
      title: row.title,
      meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
      priority: 120,
      side: row.side,
      actionLabel: row.kind === 'conversation' ? '답장하기' : '확인하기',
      actionTone: 'primary',
      projectName: row.project_name,
    })
  }

  // 같은 유형의 반복 추천(info) 항목은 1줄로 묶어 대시보드 도배를 방지한다
  const groupedInfo = new Map<string, Todo[]>()
  for (const [index, t] of visibleTodos.entries()) {
    if (matchedBillingStages.has(t)) continue
    if (
      (t.kind === 'client_revision' || t.kind === 'client_feedback') &&
      coveredProjectCats.has(`${t.target_id}:delivery_review`)
    ) {
      continue
    }
    if (t.tone === 'info' && t.kind !== 'task_due') {
      const gk = `${t.kind}:${t.title}`
      const list = groupedInfo.get(gk) ?? []
      list.push(t)
      groupedInfo.set(gk, list)
      continue
    }
    const spec = todoActionSpec(t)
    const taskTitle = t.title.replace(/^마감 (?:임박|지남) · /, '')
    const taskIndex = t.kind === 'task_due' && !t.task_id ? remainingTasks.findIndex((u) =>
      u.project_id === t.target_id && u.title === taskTitle && (!t.due_date || u.due_date === t.due_date),
    ) : -1
    const matchedTask = taskIndex >= 0 ? remainingTasks.splice(taskIndex, 1)[0] : undefined
    const taskId = t.kind === 'task_due' ? t.task_id ?? matchedTask?.task_id : undefined
    const targetKey = t.kind === 'task_due' ? taskId ?? index : t.payment_term_id ?? t.title
    mine.push({
      key: `todo:${t.kind}:${t.target_id}:${targetKey}`,
      href: todoPath(t, matchedTask),
      badgeClass: TODO_BADGE[t.tone],
      badgeLabel: TODO_LABEL[t.tone],
      title: t.title,
      meta: `${t.detail}${t.due_date ? ` · ${formatShortDate(t.due_date)}` : ''}`,
      priority: t.tone === 'warning' ? 180 : t.tone === 'info' ? 50 : 90,
      isOverdue: t.tone === 'warning',
      side: 'freelancer',
      actionLabel: spec.actionLabel,
      actionTone: spec.actionTone,
      dueDate: t.due_date,
      completableTask: taskId ? {
        taskId,
        projectId: t.target_id,
        previousStatus: t.task_status === 'todo' || t.task_status === 'doing' ? t.task_status : undefined,
      } : undefined,
    })
  }

  for (const [gk, list] of groupedInfo) {
    const first = list[0]!
    const extra = list.length - 1
    const spec = todoActionSpec(first)
    mine.push({
      key: `todo-group:${gk}`,
      href: todoPath(first),
      badgeClass: TODO_BADGE.info,
      badgeLabel: TODO_LABEL.info,
      title: first.title,
      meta:
        extra > 0
          ? `${first.detail} 외 ${extra}건`
          : `${first.detail}${first.due_date ? ` · ${formatShortDate(first.due_date)}` : ''}`,
      priority: 50,
      side: 'freelancer',
      actionLabel: spec.actionLabel,
      actionTone: spec.actionTone,
      dueDate: first.due_date,
    })
  }

  mine.sort((a, b) => b.priority - a.priority)

  const waiting: UnifiedActionItem[] = inbox
    .filter((row) => row.bucket === 'waiting')
    .map((row) => ({
      key: `wait:${row.kind}:${row.event_id}`,
      href: inboxPath(row),
      badgeClass: 'badge badge-gray',
      badgeLabel: INBOX_KIND_LABEL[row.kind],
      title: row.title,
      meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
      priority: 0,
      side: row.side,
      projectName: row.project_name,
    }))

  return { mine, waiting }
}

export function summarizeNotifications({
  side, queueItems, inboxRows, todos, upcoming, inquiryItems,
}: {
  side: ActionSide
  queueItems: ActionQueueItem[]
  inboxRows: InboxRow[]
  todos: Todo[]
  upcoming: UpcomingTask[]
  inquiryItems: InquiryAction[]
}) {
  const { mine: actionItems, waiting } = mergeUnifiedActions(queueItems, inboxRows, todos, upcoming, side)
  const seenQuotes = new Set(queueItems
    .filter((item) => item.side === side && item.category === 'inquiry_preparation')
    .map((item) => item.target_id))
  const visibleInquiries = inquiryItems.flatMap((item) => {
    if (item.side !== side || seenQuotes.has(item.quote_id)) return []
    seenQuotes.add(item.quote_id)
    return [{ ...item, next_action: normalizeActionText(item.next_action) }]
  })
  return {
    actionItems,
    waiting,
    inquiryItems: visibleInquiries,
    overdueCount: actionItems.filter((item) => item.isOverdue).length,
    invoiceActionCount: invoiceActionItems(actionItems).length,
    totalCount: actionItems.length + visibleInquiries.length,
  }
}
