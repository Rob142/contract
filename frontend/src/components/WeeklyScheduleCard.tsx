import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { useQueries, useQueryClient } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import {
  CalendarDays,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
} from 'lucide-react'

import { useMe } from '../api/auth'
import { api, ApiError } from '../api/client'
import { projectCalendarKey, type EventOut as ProjectEvent } from '../api/projectCalendar'
import { keys, useProjects, type ProjectMilestone } from '../api/projects'
import type { components } from '../api/schema'
import { completeScheduleTask } from '../lib/actionSummary'
import { projectCalendarDays } from '../lib/calendar'
import { addDaysIso, formatMonthDay } from '../lib/format'
import { showToast } from '../lib/toast'
import { Dialog } from './Dialog'
import { PersonalCalendar, ScheduleEditor } from './PersonalCalendar'
import { LoadError } from './ui'

type PersonalEvent = components['schemas']['app__api__routes__personal_calendar__EventOut']
type UpcomingTask = components['schemas']['UpcomingTask']

type WeekFilter = 'all' | 'deadline' | 'project' | 'personal'
type WeekCategory = 'deadline' | 'project' | 'personal'

interface WeekEntry {
  id: string
  category: WeekCategory
  title: string
  subtitle: string
  date: string
  time?: string
  endsOn?: string
  href?: string
  isDone?: boolean
  personalEvent?: PersonalEvent
  taskId?: string
  projectId?: string
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'] as const

const FILTERS: { id: WeekFilter; label: string }[] = [
  { id: 'all', label: '전체' },
  { id: 'deadline', label: '작업 마감' },
  { id: 'project', label: '프로젝트' },
  { id: 'personal', label: '개인' },
]

function parseIsoDay(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d!))
}

export function weekStartMonday(iso: string): string {
  const dayOfWeek = parseIsoDay(iso).getUTCDay()
  return addDaysIso(iso, -((dayOfWeek + 6) % 7))
}

function formatDotDate(iso: string): string {
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)}`
}

function formatSelectedHeading(iso: string): string {
  const dow = WEEKDAYS[parseIsoDay(iso).getUTCDay()]
  return `${formatMonthDay(iso)} (${dow})`
}

/** Stitch _13 기반 7일 주간 일정 스트립 + 이전/다음 주 이동 + 인라인 일별 확인 + 전체 캘린더 모달 */
export function WeeklyScheduleCard({
  today,
  fullOpen,
  onFullOpenChange,
}: {
  today: string
  fullOpen: boolean
  onFullOpenChange: (open: boolean) => void
}) {
  const qc = useQueryClient()
  const me = useMe()
  const projects = useProjects('all')

  const [weekAnchor, setWeekAnchor] = useState(today)
  const [selectedDate, setSelectedDate] = useState(today)
  const [filter, setFilter] = useState<WeekFilter>('all')
  const [editing, setEditing] = useState<PersonalEvent | 'new' | null>(null)
  const [addingDate, setAddingDate] = useState<string>(today)
  const [updatePending, setUpdatePending] = useState(false)

  const weekStart = weekStartMonday(weekAnchor)
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i)),
    [weekStart],
  )
  const weekEnd = weekDays[6]!
  const isCurrentWeek = today >= weekStart && today <= weekEnd

  const months = useMemo(
    () => Array.from(new Set([weekStart.slice(0, 7), weekEnd.slice(0, 7)])),
    [weekStart, weekEnd],
  )

  const enabled = Boolean(me.data)

  const personalQueries = useQueries({
    queries: months.map((m) => ({
      queryKey: ['personal-calendar', me.data?.id, m],
      enabled,
      queryFn: () => api<PersonalEvent[]>('GET', `/personal-calendar?month=${m}`),
    })),
  })

  const projectEventQueries = useQueries({
    queries: months.map((m) => ({
      queryKey: [...projectCalendarKey, me.data?.id, m],
      enabled,
      queryFn: () => api<ProjectEvent[]>('GET', `/project-calendar?month=${m}`),
    })),
  })

  const deadlineQueries = useQueries({
    queries: months.map((m) => ({
      queryKey: [...keys.dashboard, 'calendar', m],
      enabled,
      queryFn: () => api<UpcomingTask[]>('GET', `/dashboard/calendar?month=${m}`),
    })),
  })

  const milestoneQueries = useQueries({
    queries: months.map((m) => ({
      queryKey: [...keys.dashboard, 'project-milestones', m],
      enabled,
      queryFn: () => api<ProjectMilestone[]>('GET', `/dashboard/project-milestones?month=${m}`),
    })),
  })

  const visibleQueries = [
    ...(filter === 'all' || filter === 'personal' ? personalQueries : []),
    ...(filter === 'all' || filter === 'project' ? [...projectEventQueries, ...milestoneQueries] : []),
    ...(filter === 'all' || filter === 'deadline' ? deadlineQueries : []),
  ]
  const failed = visibleQueries.filter((query) => query.isError)
  const loading = failed.length === 0 && visibleQueries.some((query) => query.isPending)

  const allEntries = useMemo<WeekEntry[]>(() => {
    const items: WeekEntry[] = []
    const seen = new Set<string>()

    for (const q of deadlineQueries) {
      for (const t of q.data ?? []) {
        const key = `deadline:${t.task_id}`
        if (seen.has(key)) continue
        seen.add(key)
        items.push({
          id: key,
          category: 'deadline',
          title: t.title,
          subtitle: t.project_name,
          date: t.due_date,
          href: `/projects/${t.project_id}?tab=schedule&task=${t.task_id}`,
          taskId: t.task_id,
          projectId: t.project_id,
        })
      }
    }

    for (const q of projectEventQueries) {
      for (const e of q.data ?? []) {
        if (e.state !== 'accepted' && e.state !== 'pending') continue
        const key = `pevt:${e.id}`
        if (seen.has(key)) continue
        seen.add(key)
        const span = projectCalendarDays(e.starts_at, e.ends_at)
        items.push({
          id: key,
          category: 'project',
          title: e.title,
          subtitle: `${e.project_name} · ${e.visibility === 'private' ? '나만 보기' : e.state === 'pending' ? '확인 대기' : '고객 공유'}`,
          date: span.dueDate,
          endsOn: span.endsOn,
          href: `/projects/${e.project_id}?tab=schedule`,
          projectId: e.project_id,
        })
      }
    }

    for (const q of milestoneQueries) {
      for (const m of q.data ?? []) {
        const key = `ms:${m.project_id}:${m.kind}:${m.date}`
        if (seen.has(key)) continue
        seen.add(key)
        items.push({
          id: key,
          category: 'project',
          title: m.label,
          subtitle: `주요 일정 · ${m.project_name}`,
          date: m.date,
          href: `/projects/${m.project_id}`,
          projectId: m.project_id,
        })
      }
    }

    for (const q of personalQueries) {
      for (const e of q.data ?? []) {
        const key = `pers:${e.id}`
        if (seen.has(key)) continue
        seen.add(key)
        items.push({
          id: key,
          category: 'personal',
          title: e.title,
          subtitle: e.notes ? e.notes : '개인 일정',
          date: e.scheduled_on,
          time: e.scheduled_time?.slice(0, 5),
          isDone: e.is_done,
          personalEvent: e,
        })
      }
    }

    return items
  }, [deadlineQueries, projectEventQueries, milestoneQueries, personalQueries])

  const filteredEntries = useMemo(
    () => (filter === 'all' ? allEntries : allEntries.filter((item) => item.category === filter)),
    [allEntries, filter],
  )

  const entriesByDate = useMemo(() => {
    const map = new Map<string, WeekEntry[]>()
    for (const day of weekDays) map.set(day, [])
    for (const entry of filteredEntries) {
      const end = entry.endsOn ?? entry.date
      for (const day of weekDays) {
        if (day >= entry.date && day <= end) {
          map.get(day)!.push(entry)
        }
      }
    }
    for (const entries of map.values()) {
      entries.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'))
    }
    return map
  }, [filteredEntries, weekDays])

  const activeDate = selectedDate >= weekStart && selectedDate <= weekEnd ? selectedDate : weekStart
  const selectedItems = entriesByDate.get(activeDate) ?? []

  const ownedProjectOptions = (projects.data?.items ?? []).filter((p) => p.status !== 'archived')
  const selectDate = (date: string) => {
    setWeekAnchor(date)
    setSelectedDate(date)
  }

  const shiftWeek = (deltaDays: number) => {
    const nextAnchor = addDaysIso(weekAnchor, deltaDays)
    const nextStart = weekStartMonday(nextAnchor)
    setWeekAnchor(nextAnchor)
    setSelectedDate(today >= nextStart && today <= addDaysIso(nextStart, 6) ? today : nextStart)
  }

  const setPersonalDone = async (event: PersonalEvent, isDone: boolean, failureMessage: string) => {
    const refresh = () => qc.invalidateQueries({ queryKey: ['personal-calendar'] })
    try {
      const updated = await api<PersonalEvent>('PUT', `/personal-calendar/${event.id}`, {
        title: event.title,
        notes: event.notes,
        scheduled_on: event.scheduled_on,
        scheduled_time: event.scheduled_time,
        is_done: isDone,
        version: event.updated_at,
      })
      await refresh()
      return updated
    } catch (error) {
      const conflict = error instanceof ApiError && error.status === 409
      showToast(`${failureMessage} ${conflict ? '변경된 내용을 다시 불러올게요.' : '다시 시도해 주세요.'}`, { tone: 'warning' })
      if (conflict) await refresh()
    }
  }

  const togglePersonalDone = async (event: PersonalEvent) => {
    if (updatePending) return
    setUpdatePending(true)
    try {
      const updated = await setPersonalDone(event, !event.is_done, '일정의 완료 상태를 바꾸지 못했어요.')
      if (!updated) return
      showToast(updated.is_done ? `«${event.title}» 일정을 완료했어요.` : `«${event.title}» 완료를 취소했어요.`, {
        action: {
          label: '되돌리기',
          onClick: () => void setPersonalDone(updated, event.is_done, '일정의 완료 상태를 되돌리지 못했어요.'),
        },
      })
    } finally {
      setUpdatePending(false)
    }
  }

  const completeDeadlineTask = async ({ taskId, projectId, title }: WeekEntry) => {
    if (!taskId || !projectId || updatePending) return
    setUpdatePending(true)
    try {
      await completeScheduleTask(qc, { taskId, projectId }, title)
    } finally {
      setUpdatePending(false)
    }
  }

  const openAddDrawer = (date: string) => {
    setAddingDate(date)
    setEditing('new')
  }

  return (
    <section className="card weekly-card" aria-labelledby="weekly-schedule-title" aria-busy={loading}>
      <div className="weekly-head">
        <div className="weekly-title-group">
          <h2 id="weekly-schedule-title" className="card-title">
            {isCurrentWeek ? '이번 주 일정' : '주간 일정'}
          </h2>
          <span className="weekly-range">
            {formatDotDate(weekStart)} ~ {formatDotDate(weekEnd)}
          </span>
        </div>

        <div className="weekly-nav" role="group" aria-label="주간 이동">
          <button
            type="button"
            className="weekly-nav-btn"
            aria-label="이전 주"
            onClick={() => shiftWeek(-7)}
          >
            <ChevronLeft size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
          <button
            type="button"
            className={`weekly-nav-today${isCurrentWeek ? ' is-current' : ''}`}
            onClick={() => selectDate(today)}
          >
            오늘
          </button>
          <button
            type="button"
            className="weekly-nav-btn"
            aria-label="다음 주"
            onClick={() => shiftWeek(7)}
          >
            <ChevronRight size={16} strokeWidth={1.75} aria-hidden="true" />
          </button>
        </div>
      </div>

      <div className="weekly-toolbar">
        <div className="weekly-filter-group" role="tablist" aria-label="일정 종류 필터">
          {FILTERS.map((f) => {
            const active = filter === f.id
            return (
              <button
                key={f.id}
                type="button"
                role="tab"
                aria-selected={active}
                className={`weekly-filter-pill${active ? ' is-active' : ''}`}
                onClick={() => setFilter(f.id)}
              >
                {active && (
                  <motion.span
                    layoutId="weekly-filter-indicator"
                    className="weekly-filter-bg"
                    transition={{ duration: 0.15, ease: 'easeOut' }}
                  />
                )}
                <span className="weekly-filter-label">{f.label}</span>
              </button>
            )
          })}
        </div>

        <button
          type="button"
          className="btn btn-secondary btn-sm weekly-full-btn"
          onClick={() => onFullOpenChange(true)}
        >
          <CalendarDays size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>전체 캘린더</span>
        </button>
      </div>

      {failed.length > 0 && (
        <LoadError error={failed[0]?.error} onRetry={() => void Promise.all(failed.map((query) => query.refetch()))} />
      )}

      <div className="weekly-grid" role="grid" aria-label="주간 일정">
        {weekDays.map((day, idx) => {
          const weekday = (idx + 1) % 7
          const dayItems = entriesByDate.get(day) ?? []
          const isToday = day === today
          const isSelected = day === activeDate
          const extra = Math.max(0, dayItems.length - 2)
          return (
            <div key={day} className="weekly-col">
              <span
                className={`weekly-dow${weekday === 0 ? ' is-sun' : weekday === 6 ? ' is-sat' : ''}`}
                aria-hidden="true"
              >
                {WEEKDAYS[weekday]}
              </span>
              <button
                type="button"
                aria-pressed={isSelected}
                aria-label={`${formatSelectedHeading(day)} 일정 ${dayItems.length}건`}
                className={[
                  'weekly-day-cell',
                  isToday && 'is-today',
                  isSelected && 'is-selected',
                ]
                  .filter(Boolean)
                  .join(' ')}
                onClick={() => setSelectedDate(day)}
              >
                <div className="weekly-day-head">
                  <span className="weekly-day-num">{Number(day.slice(8))}</span>
                  {isToday ? (
                    <span className="weekly-today-tag">오늘</span>
                  ) : extra > 0 ? (
                    <span className="weekly-more-tag">+{extra}</span>
                  ) : null}
                </div>
                <div className="weekly-day-pills">
                  {dayItems.slice(0, 2).map((item) => (
                    <span
                      key={item.id}
                      className={`weekly-pill weekly-pill-${item.category}${item.isDone ? ' is-done' : ''}`}
                      title={item.title}
                    >
                      {item.title}
                    </span>
                  ))}
                </div>
              </button>
            </div>
          )
        })}
      </div>

      {/* 선택한 날짜의 인라인 일정 상세 · 바로 완료/추가 */}
      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={`${activeDate}:${filter}`}
          className="weekly-focus-panel"
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -4 }}
          transition={{ duration: 0.16, ease: 'easeOut' }}
        >
          <div className="weekly-focus-head">
            <div className="weekly-focus-date">
              <strong>{formatSelectedHeading(activeDate)}</strong>
              <span className="weekly-focus-count">{selectedItems.length}건</span>
            </div>
            <button
              type="button"
              className="weekly-add-btn"
              onClick={() => openAddDrawer(activeDate)}
            >
              <Plus size={14} strokeWidth={2} aria-hidden="true" />
              <span>일정 추가</span>
            </button>
          </div>

          {loading && <p className="weekly-focus-empty" role="status">일정을 불러오는 중이에요.</p>}
          {selectedItems.length === 0 && !loading && failed.length === 0 && (
            <p className="weekly-focus-empty">선택한 날짜에 일정이 없어요.</p>
          )}
          {selectedItems.length > 0 && (
            <ul className="weekly-focus-list">
              {selectedItems.map((item) => {
                return (
                  <li key={item.id} className={`weekly-focus-item${item.isDone ? ' is-done' : ''}`}>
                    {item.personalEvent ? (
                      <button
                        type="button"
                        className={`weekly-check-btn${item.isDone ? ' is-checked' : ''}`}
                        disabled={updatePending}
                        aria-label={item.isDone ? `${item.title} 완료 취소` : `${item.title} 완료 처리`}
                        onClick={() => void togglePersonalDone(item.personalEvent!)}
                      >
                        {item.isDone && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
                      </button>
                    ) : item.taskId ? (
                      <button
                        type="button"
                        className="weekly-check-btn"
                        disabled={updatePending}
                        aria-label={`${item.title} 작업 완료 처리`}
                        onClick={() => void completeDeadlineTask(item)}
                      />
                    ) : null}

                    <div className="weekly-focus-body">
                      {item.href ? (
                        <Link to={item.href} className="weekly-focus-link">
                          <span className="weekly-focus-title">{item.title}</span>
                          <span className="weekly-focus-sub">{item.time ? `${item.time} · ` : ''}{item.subtitle}</span>
                        </Link>
                      ) : (
                        <div className="weekly-focus-link">
                          <span className="weekly-focus-title">{item.title}</span>
                          <span className="weekly-focus-sub">{item.time ? `${item.time} · ` : ''}{item.subtitle}</span>
                        </div>
                      )}
                    </div>

                    {item.personalEvent ? (
                      <button
                        type="button"
                        className="weekly-edit-btn"
                        aria-label={`${item.title} 수정`}
                        onClick={() => setEditing(item.personalEvent!)}
                      >
                        <Pencil size={13} strokeWidth={1.75} aria-hidden="true" />
                      </button>
                    ) : (
                      <span className={`weekly-kind-chip weekly-kind-${item.category}`}>
                        {item.category === 'deadline' ? '마감' : '프로젝트'}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </motion.div>
      </AnimatePresence>

      {fullOpen && (
        <Dialog open wide title="전체 일정 · 마감 달력" onClose={() => onFullOpenChange(false)}>
          <PersonalCalendar today={today} initialDate={activeDate} onSelectDate={selectDate} />
        </Dialog>
      )}

      {editing && (
        <ScheduleEditor
          event={editing === 'new' ? null : editing}
          date={addingDate}
          projects={ownedProjectOptions}
          onClose={() => setEditing(null)}
          onSaved={(date, projectId) => {
            selectDate(date)
            if (filter !== 'all' && filter !== (projectId ? 'project' : 'personal')) setFilter('all')
          }}
        />
      )}
    </section>
  )
}
