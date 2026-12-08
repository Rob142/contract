import { useState, type CSSProperties } from 'react'
import { Link, useOutletContext, useSearchParams } from 'react-router'

import type { User } from '../api/auth'
import { useProjectCalendar, useProjects, useUndatedCalendarTasks, type ProjectStatus, type ProjectSummary } from '../api/projects'
import { NewProjectDialog } from '../components/ProjectForm'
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
                <Link key={task.task_id} to={`/projects/${task.project_id}`}
                  className={`project-calendar-event${task.completed ? ' is-completed' : ''}`}
                  style={task.completed ? undefined : { backgroundColor: colors.get(task.project_id) }}>
                  {task.completed ? '✓ ' : ''}{task.project_name}) {task.label}{task.completed ? ' (완료)' : ''}
                </Link>
              ))}
            </div>
          </div>
        )}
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
  const colors = calendarColors([
    ...(allProjects.data?.items.map((project) => project.id) ?? []),
    ...(projects.data?.items.map((project) => project.id) ?? []),
    ...(calendar.data?.map((event) => event.project_id ?? event.contract_id ?? '') ?? []),
    ...(undatedTasks.data?.map((task) => task.project_id) ?? []),
  ].filter(Boolean))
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
