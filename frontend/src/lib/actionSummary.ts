import type { ActionQueueItem } from '../api/dealEngine'
import type { Dashboard } from '../api/projects'
import { formatShortDate } from './format'

export type Todo = Dashboard['todos'][number]
export type UpcomingTask = Dashboard['upcoming'][number]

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
  completableTaskId?: string
  completableProjectId?: string
}

export function todoPath(t: Todo): string {
  switch (t.target) {
    case 'contract':
      return `/contracts/${t.target_id}`
    case 'contract_project':
      return `/contracts/${t.target_id}/project`
    case 'invoice':
      return `/invoices/${t.target_id}`
    case 'invoice_new':
      return `/invoices/new?project=${t.target_id}`
    case 'project':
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

function todoActionSpec(t: Todo): { actionLabel: string; actionTone: 'primary' | 'danger' | 'neutral' } {
  switch (t.kind) {
    case 'invoice_overdue':
      return { actionLabel: '입금 확인', actionTone: 'danger' }
    case 'invoice_due_soon':
      return { actionLabel: '인보이스 보기', actionTone: 'neutral' }
    case 'invoice_draft':
    case 'stage_to_bill':
      return { actionLabel: '발행하기', actionTone: 'primary' }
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
): { mine: UnifiedActionItem[]; waiting: UnifiedActionItem[] } {
  const mine: UnifiedActionItem[] = []
  const coveredProjectCats = new Set<string>()
  const freelancerInbox = inboxRows.filter((item) => item.side === 'freelancer')

  // task_due todo와 실제 task_id를 연결할 수 있도록 (project_id + title) 인덱스 생성
  const upcomingIndex = new Map<string, UpcomingTask>()
  for (const u of upcoming) {
    upcomingIndex.set(`${u.project_id}:${u.title}`, u)
  }

  for (const item of queueItems) {
    if (item.project_id) {
      coveredProjectCats.add(`${item.project_id}:${item.category}`)
    }
    const href =
      item.category === 'manager_recovery' && item.project_id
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
      title: item.title,
      meta: [item.project_name, item.detail || item.required_action].filter(Boolean).join(' · '),
      priority: item.is_overdue ? 200 : 100 + item.priority,
      isOverdue: item.is_overdue,
      side: item.side,
      actionLabel: item.is_overdue ? '지금 확인' : '처리하기',
      actionTone: item.is_overdue ? 'danger' : 'primary',
      projectName: item.project_name ?? undefined,
    })
  }

  for (const row of freelancerInbox) {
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
      href: `/projects/${row.project_id}?tab=${inboxTabFor(row.kind)}`,
      badgeClass: 'badge badge-info',
      badgeLabel: INBOX_KIND_LABEL[row.kind],
      title: row.title,
      meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
      priority: 120,
      side: 'freelancer',
      actionLabel: row.kind === 'conversation' ? '답장하기' : '확인하기',
      actionTone: 'primary',
      projectName: row.project_name,
    })
  }

  // 같은 유형의 반복 추천(info) 항목은 1줄로 묶어 대시보드 도배를 방지한다
  const groupedInfo = new Map<string, Todo[]>()
  for (const t of todos) {
    if (
      (t.kind === 'client_revision' || t.kind === 'client_feedback') &&
      coveredProjectCats.has(`${t.target_id}:delivery_review`)
    ) {
      continue
    }
    if (t.tone === 'info') {
      const gk = `${t.kind}:${t.title}`
      const list = groupedInfo.get(gk) ?? []
      list.push(t)
      groupedInfo.set(gk, list)
      continue
    }
    const spec = todoActionSpec(t)
    const matchedTask =
      t.kind === 'task_due'
        ? upcomingIndex.get(`${t.target_id}:${t.title}`) ??
          upcoming.find((u) => u.project_id === t.target_id && t.title.includes(u.title))
        : undefined
    mine.push({
      key: `todo:${t.kind}:${t.target_id}:${t.title}`,
      href: matchedTask ? `/projects/${matchedTask.project_id}?tab=schedule&task=${matchedTask.task_id}` : todoPath(t),
      badgeClass: TODO_BADGE[t.tone],
      badgeLabel: TODO_LABEL[t.tone],
      title: t.title,
      meta: `${t.detail}${t.due_date ? ` · ${formatShortDate(t.due_date)}` : ''}`,
      priority: t.tone === 'warning' ? 180 : 90,
      isOverdue: t.tone === 'warning',
      side: 'freelancer',
      actionLabel: spec.actionLabel,
      actionTone: spec.actionTone,
      dueDate: t.due_date,
      completableTaskId: matchedTask?.task_id,
      completableProjectId: matchedTask?.project_id,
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

  const waiting: UnifiedActionItem[] = freelancerInbox
    .filter((row) => row.bucket === 'waiting')
    .map((row) => ({
      key: `wait:${row.kind}:${row.event_id}`,
      href: `/projects/${row.project_id}?tab=${inboxTabFor(row.kind)}`,
      badgeClass: 'badge badge-gray',
      badgeLabel: INBOX_KIND_LABEL[row.kind],
      title: row.title,
      meta: [row.project_name, row.detail].filter(Boolean).join(' · '),
      priority: 0,
      side: 'freelancer',
      projectName: row.project_name,
    }))

  return { mine, waiting }
}
