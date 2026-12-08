import { useState, type CSSProperties } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'

import type { User } from '../api/auth'
import { useCalendarTaskMutation, useDeletedCalendarTasks, useProjectCalendar, useProjects, useUndatedCalendarTasks, type ProjectStatus, type ProjectSummary, type ProjectCalendarUndatedTask } from '../api/projects'
import { NewProjectDialog } from '../components/ProjectForm'
import { Dialog } from '../components/Dialog'
import { EmptyState, FilterTabs, LoadError, Loading, ProgressBar } from '../components/ui'
import { formatMonthDay, formatWon, JOB_TYPE_SHORT, todayIso } from '../lib/format'
import { calendarColors } from '../lib/calendarColors'

type Filter = ProjectStatus | 'all'
const FILTERS: Filter[] = ['all', 'active', 'completed', 'archived']
const FILTER_LABELS: Record<Filter, string> = { all: '전체', active: '진행 중', completed: '완료', archived: '보관' }

function ProjectCard({ project, color }: { project: ProjectSummary; color?: string }) {
  return (
    <article className="card project-card" style={color ? { '--project-color': color } as CSSProperties : undefined}>
      <div className="project-card-top">
        <span className="badge badge-gray">{JOB_TYPE_SHORT[project.job_type]}</span>
        {project.status !== 'active' && (
          <span className="badge badge-green">{FILTER_LABELS[project.status]}</span>
        )}
      </div>
      <h2 className="project-card-title">{project.name}</h2>
      <p className="muted">{project.client.name}</p>

      <div className="project-card-progress">
        <div className="between">
          <span className="muted">작업 진행률</span>
          <strong className="pct">{project.progress_pct === null ? '산정 전' : `${project.progress_pct}%`}</strong>
        </div>
        <ProgressBar value={project.progress_pct} label={`${project.name} 진행률`} />
        <div className="between muted small">
          <span>
            완료 작업 {project.done_tasks} / {project.total_tasks}
          </span>
          <span>{project.due_date ? `마감 ${formatMonthDay(project.due_date)}` : '마감일 미정'}</span>
        </div>
      </div>

      <dl className="money-box">
        <div>
          <dt>계약 금액</dt>
          <dd>{formatWon(project.contract_amount)}</dd>
        </div>
        <div>
          <dt>미수액</dt>
          <dd>{formatWon(project.outstanding_amount)}</dd>
        </div>
      </dl>

      <Link to={`/projects/${project.id}`} className="btn btn-secondary btn-block">
        프로젝트 열기 →
      </Link>
    </article>
  )
}

function MonthCalendar({ month, setMonth, colors }: { month: string; setMonth: (month: string) => void; colors: Map<string, string> }) {
  const today = todayIso()
  const calendar = useProjectCalendar(month)
  const undatedTasks = useUndatedCalendarTasks()
  const deletedTasks = useDeletedCalendarTasks()
  const mutation = useCalendarTaskMutation()
  const [pendingDelete, setPendingDelete] = useState<ProjectCalendarUndatedTask | null>(null)
  const [showDeleted, setShowDeleted] = useState(false)
  const [year, monthNumber] = month.split('-').map(Number) as [number, number]
  const firstWeekday = new Date(year, monthNumber - 1, 1).getDay()
  const dayCount = new Date(year, monthNumber, 0).getDate()
  const weeks = Math.ceil((firstWeekday + dayCount) / 7)
  const changeMonth = (offset: number) => {
    const next = new Date(year, monthNumber - 1 + offset, 1)
    setMonth(`${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`)
  }

  return (
    <section className="card project-calendar-card" aria-labelledby="project-calendar-title">
      <div className="card-head project-calendar-head">
        <h2 id="project-calendar-title" className="card-title">프로젝트 일정</h2>
        <div className="project-calendar-controls">
          <button type="button" className="btn btn-secondary btn-sm" aria-label="이전 달" onClick={() => changeMonth(-1)}>←</button>
          <strong aria-live="polite">{year}년 {monthNumber}월</strong>
          <button type="button" className="btn btn-secondary btn-sm" aria-label="다음 달" onClick={() => changeMonth(1)}>→</button>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setMonth(today.slice(0, 7))}>오늘</button>
        </div>
      </div>
      {calendar.isPending ? <Loading /> : calendar.isError ? (
        <LoadError error={calendar.error} onRetry={() => void calendar.refetch()} />
      ) : (
        <div className="project-calendar-scroll">
          <div className="project-calendar-grid" role="group" aria-label={`${year}년 ${monthNumber}월 프로젝트 일정`}>
            {['일', '월', '화', '수', '목', '금', '토'].map((day) => <div className="project-calendar-weekday" key={day}>{day}</div>)}
            {Array.from({ length: weeks * 7 }, (_, index) => {
              const day = index - firstWeekday + 1
              if (day < 1 || day > dayCount) return <div className="project-calendar-day is-outside" key={`empty-${index}`} />
              const iso = `${month}-${String(day).padStart(2, '0')}`
              const events = calendar.data.filter((event) => event.date === iso)
              return (
                <div className={`project-calendar-day${iso === today ? ' is-today' : ''}`} aria-label={`${monthNumber}월 ${day}일`} key={iso}>
                  <span className="project-calendar-number">{day}</span>
                  <div className="project-calendar-events">
                    {events.map((event) => (
                      <Link key={`${event.project_id ?? event.contract_id}-${event.kind}-${event.event_id ?? event.task_id ?? ''}`} to={event.invoice_id ? `/invoices/${event.invoice_id}` : event.project_id ? `/projects/${event.project_id}` : `/contracts/${event.contract_id}`} className={`project-calendar-event${event.completed ? ' is-completed' : ''}`} style={event.completed ? undefined : { backgroundColor: colors.get(event.project_id ?? event.contract_id ?? '') }} title={`${event.project_name}) ${event.label}${event.completed ? ' (완료)' : ''}`}>
                        {event.completed ? '✓ ' : ''}{event.project_name}) {event.label}
                      </Link>
                    ))}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {undatedTasks.isError ? <LoadError error={undatedTasks.error} onRetry={() => void undatedTasks.refetch()} /> :
        undatedTasks.data && undatedTasks.data.length > 0 && (
          <div className="project-calendar-undated">
            <h3>마감일이 없는 할 일</h3>
            <p className="field-hint">날짜를 지정하면 해당 날짜의 달력에 표시돼요.</p>
            <div className="project-calendar-undated-list">
              {undatedTasks.data.map((task) => (
                <div key={task.task_id} className={`project-calendar-event calendar-task-chip${task.completed ? ' is-completed' : ''}`}
                  style={task.completed ? undefined : { backgroundColor: colors.get(task.project_id) }}>
                  <Link to={`/projects/${task.project_id}`}>{task.completed ? '✓ ' : ''}{task.project_name}) {task.label}{task.completed ? ' (완료)' : ''}</Link>
                  <button type="button" aria-label={`${task.project_name} ${task.label} 삭제`} onClick={() => setPendingDelete(task)}>×</button>
                </div>
              ))}
            </div>
          </div>
        )}
      {deletedTasks.isError && <LoadError error={deletedTasks.error} onRetry={() => void deletedTasks.refetch()} />}
      <button type="button" className="link-button calendar-restore-toggle" onClick={() => setShowDeleted(!showDeleted)} aria-expanded={showDeleted}>
        삭제한 할 일 다시 되돌리기 {showDeleted ? '▴' : '▾'}
      </button>
      {showDeleted && (deletedTasks.data?.length ? (
        <div className="project-calendar-undated-list">
          {deletedTasks.data.map((task) => (
            <button key={task.task_id} type="button" className="project-calendar-event calendar-restore-button"
              style={{ backgroundColor: colors.get(task.project_id) }} disabled={mutation.isPending}
              onClick={() => mutation.mutate({ id: task.task_id, restore: true })}>
              {task.project_name}) {task.label} · 복원
            </button>
          ))}
        </div>
      ) : <p className="field-hint">삭제한 할 일이 없어요.</p>)}
      {mutation.isError && <p className="field-error" role="alert">처리하지 못했어요. 다시 시도해 주세요.</p>}
      {pendingDelete && <Dialog open title="할 일 삭제" onClose={() => setPendingDelete(null)} footer={<>
        <button type="button" className="btn btn-secondary" onClick={() => setPendingDelete(null)}>취소</button>
        <button type="button" className="btn btn-danger" disabled={mutation.isPending}
          onClick={() => mutation.mutate({ id: pendingDelete.task_id, restore: false }, { onSuccess: () => setPendingDelete(null) })}>삭제</button>
      </>}>
        <p>‘{pendingDelete.project_name}) {pendingDelete.label}’을(를) 삭제할까요? 프로젝트에서도 삭제되며 나중에 되돌릴 수 있어요.</p>
        {mutation.isError && <p className="field-error" role="alert">삭제하지 못했어요. 다시 시도해 주세요.</p>}
      </Dialog>}
    </section>
  )
}

/** 08 프로젝트 목록 */
export function ProjectsPage() {
  const user = useOutletContext<User>()
  const [searchParams, setSearchParams] = useSearchParams()
  const filter = (FILTERS.find((f) => f === searchParams.get('status')) ?? 'active') as Filter
  const projects = useProjects(filter)
  const allProjects = useProjects('all')
  const [month, setMonth] = useState(() => todayIso().slice(0, 7))
  const calendar = useProjectCalendar(month)
  const undatedTasks = useUndatedCalendarTasks()
  const deletedTasks = useDeletedCalendarTasks()
  const colors = calendarColors([
    ...(allProjects.data?.items.map((project) => project.id) ?? []),
    ...(projects.data?.items.map((project) => project.id) ?? []),
    ...(calendar.data?.map((event) => event.project_id ?? event.contract_id ?? '') ?? []),
    ...(undatedTasks.data?.map((task) => task.project_id) ?? []),
    ...(deletedTasks.data?.map((task) => task.project_id) ?? []),
  ].filter(Boolean))
  for (const project of [...(allProjects.data?.items ?? []), ...(projects.data?.items ?? [])]) {
    colors.set(project.id, project.calendar_color)
  }
  for (const event of calendar.data ?? []) {
    if (event.project_id && event.project_color) colors.set(event.project_id, event.project_color)
  }
  for (const task of [...(undatedTasks.data ?? []), ...(deletedTasks.data ?? [])]) {
    colors.set(task.project_id, task.project_color)
  }
  const [creating, setCreating] = useState(false)

  const counts = projects.data?.counts
  const tabs = FILTERS.filter((f) => f !== 'archived' || (counts?.archived ?? 0) > 0).map((f) => ({
    value: f,
    label: FILTER_LABELS[f],
    count: counts?.[f],
  }))

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">나의 워크스페이스</p>
          <h1 className="page-title">프로젝트</h1>
          <p className="page-desc">여러 프로젝트의 진행 상황과 일정을 한곳에서 관리하세요.</p>
        </div>
        <button type="button" className="btn btn-primary" onClick={() => setCreating(true)}>
          + 새 프로젝트
        </button>
      </div>

      <FilterTabs
        label="프로젝트 상태"
        items={tabs}
        value={filter}
        onChange={(value) => setSearchParams(value === 'active' ? {} : { status: value }, { replace: true })}
      />

      {projects.isPending ? (
        <Loading />
      ) : projects.isError ? (
        <LoadError error={projects.error} onRetry={() => void projects.refetch()} />
      ) : projects.data.items.length === 0 ? (
        <div className="card">
          <EmptyState title={filter === 'active' ? '진행 중인 프로젝트가 없어요.' : '해당하는 프로젝트가 없어요.'}>
            <button type="button" className="btn btn-secondary" onClick={() => setCreating(true)}>
              새 프로젝트 만들기
            </button>
          </EmptyState>
        </div>
      ) : (
        <>
          <div className="project-grid">
            {projects.data.items.map((p) => (
              <ProjectCard key={p.id} project={p} color={colors.get(p.id)} />
            ))}
          </div>
        </>
      )}

      <MonthCalendar month={month} setMonth={setMonth} colors={colors} />

      {creating && <NewProjectDialog defaultJobType={user.job_type} onClose={() => setCreating(false)} />}
    </>
  )
}
