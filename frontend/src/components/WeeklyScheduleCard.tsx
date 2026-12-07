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
import { api } from '../api/client'
import { projectCalendarKey, saveProjectEvent, type EventOut as ProjectEvent } from '../api/projectCalendar'
import { keys, useProjects, type ProjectMilestone } from '../api/projects'
import type { components } from '../api/schema'
import { projectCalendarDays } from '../lib/calendar'
import { addDaysIso, formatMonthDay } from '../lib/format'
import { showToast } from '../lib/toast'
import { ActionForm, Area, Check as FormCheck, ErrorNotice, Input, str } from './ClientServiceUI'
import { Dialog } from './Dialog'
import { PersonalCalendar } from './PersonalCalendar'
import { calendarLinks, ProjectCalendarFields } from './ProjectCalendarFields'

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

function weekStartSun(iso: string): string {
  const dayOfWeek = parseIsoDay(iso).getUTCDay()
  return addDaysIso(iso, -dayOfWeek)
}

function formatDotDate(iso: string): string {
  return `${iso.slice(5, 7)}.${iso.slice(8, 10)}`
}

function formatSelectedHeading(iso: string): string {
  const dow = WEEKDAYS[parseIsoDay(iso).getUTCDay()]
  return `${formatMonthDay(iso)} (${dow})`
}

/** Stitch _13 기반 7일 주간 일정 스트립 + 이전/다음 주 이동 + 인라인 일별 확인 + 전체 캘린더 모달 */
export function WeeklyScheduleCard({ today }: { today: string }) {
  const qc = useQueryClient()
  const me = useMe()
  const projects = useProjects('all')

  const [weekAnchor, setWeekAnchor] = useState(today)
  const [selectedDate, setSelectedDate] = useState(today)
  const [filter, setFilter] = useState<WeekFilter>('all')
  const [fullOpen, setFullOpen] = useState(false)
  const [editing, setEditing] = useState<PersonalEvent | 'new' | null>(null)
  const [addingDate, setAddingDate] = useState<string>(today)
  const [addingProjectId, setAddingProjectId] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  const weekStart = weekStartSun(weekAnchor)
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

  const loading =
    personalQueries.some((q) => q.isPending) ||
    projectEventQueries.some((q) => q.isPending) ||
    deadlineQueries.some((q) => q.isPending) ||
    milestoneQueries.some((q) => q.isPending)

  const firstError =
    personalQueries.find((q) => q.error)?.error ??
    projectEventQueries.find((q) => q.error)?.error ??
    deadlineQueries.find((q) => q.error)?.error ??
    milestoneQueries.find((q) => q.error)?.error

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
          subtitle: e.notes ? e.notes : '개인 일정 · 나만 보기',
          date: e.scheduled_on,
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
    return map
  }, [filteredEntries, weekDays])

  const activeDate = selectedDate >= weekStart && selectedDate <= weekEnd ? selectedDate : weekStart
  const selectedItems = entriesByDate.get(activeDate) ?? []

  const ownedProjectOptions = (projects.data?.items ?? []).filter((p) => p.status !== 'archived')
  const editingEvent = editing && editing !== 'new' ? editing : null

  const invalidateAllCalendars = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ['personal-calendar'] }),
      qc.invalidateQueries({ queryKey: projectCalendarKey }),
      qc.invalidateQueries({ queryKey: keys.dashboard }),
      qc.invalidateQueries({ queryKey: keys.projects }),
    ])
  }

  const shiftWeek = (deltaDays: number) => {
    const nextAnchor = addDaysIso(weekAnchor, deltaDays)
    const nextStart = weekStartSun(nextAnchor)
    setWeekAnchor(nextAnchor)
    setSelectedDate(today >= nextStart && today <= addDaysIso(nextStart, 6) ? today : nextStart)
  }

  const jumpToday = () => {
    setWeekAnchor(today)
    setSelectedDate(today)
  }

  const togglePersonalDone = async (ev: PersonalEvent) => {
    const nextDone = !ev.is_done
    setBusyId(`pers:${ev.id}`)
    try {
      const updated = await api<PersonalEvent>('PUT', `/personal-calendar/${ev.id}`, {
        title: ev.title,
        notes: ev.notes,
        scheduled_on: ev.scheduled_on,
        is_done: nextDone,
        version: ev.updated_at,
      })
      await invalidateAllCalendars()
      showToast(nextDone ? `«${ev.title}» 일정을 완료했어요.` : `«${ev.title}» 완료를 취소했어요.`, {
        action: {
          label: '되돌리기',
          onClick: () => {
            void api('PUT', `/personal-calendar/${ev.id}`, {
              title: updated.title,
              notes: updated.notes,
              scheduled_on: updated.scheduled_on,
              is_done: !nextDone,
              version: updated.updated_at,
            }).then(() => invalidateAllCalendars())
          },
        },
      })
    } finally {
      setBusyId(null)
    }
  }

  const completeDeadlineTask = async (entry: WeekEntry) => {
    if (!entry.taskId || !entry.projectId) return
    setBusyId(entry.id)
    try {
      await api('POST', `/tasks/${entry.taskId}/move`, { status: 'done', index: 0 })
      await Promise.all([
        invalidateAllCalendars(),
        qc.invalidateQueries({ queryKey: keys.tasks(entry.projectId) }),
      ])
      showToast(`«${entry.title}» 작업을 완료했어요.`, {
        action: {
          label: '되돌리기',
          onClick: () => {
            void api('POST', `/tasks/${entry.taskId}/move`, { status: 'todo', index: 0 }).then(() =>
              Promise.all([
                invalidateAllCalendars(),
                qc.invalidateQueries({ queryKey: keys.tasks(entry.projectId!) }),
              ]),
            )
          },
        },
      })
    } finally {
      setBusyId(null)
    }
  }

  const openAddDrawer = (date: string) => {
    setAddingDate(date)
    setAddingProjectId('')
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
            {formatDotDate(weekStart)} - {formatDotDate(weekEnd)}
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
            onClick={jumpToday}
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
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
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
          onClick={() => setFullOpen(true)}
        >
          <CalendarDays size={15} strokeWidth={1.75} aria-hidden="true" />
          <span>전체 캘린더</span>
        </button>
      </div>

      {Boolean(firstError) && <ErrorNotice error={firstError} />}

      <div className="weekly-grid" role="grid" aria-label="주간 일정">
        {weekDays.map((day, idx) => {
          const dayItems = entriesByDate.get(day) ?? []
          const isToday = day === today
          const isSelected = day === activeDate
          const extra = Math.max(0, dayItems.length - 2)
          return (
            <div key={day} className="weekly-col">
              <span
                className={`weekly-dow${idx === 0 ? ' is-sun' : idx === 6 ? ' is-sat' : ''}`}
                aria-hidden="true"
              >
                {WEEKDAYS[idx]}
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

          {selectedItems.length === 0 ? (
            <p className="weekly-focus-empty">
              선택한 날짜에 등록된 일정이 없어요. 오른쪽 버튼으로 개인·업무 일정을 바로 추가할 수 있어요.
            </p>
          ) : (
            <ul className="weekly-focus-list">
              {selectedItems.map((item) => {
                const isBusy = busyId === item.id
                return (
                  <li key={item.id} className={`weekly-focus-item${item.isDone ? ' is-done' : ''}`}>
                    {item.personalEvent ? (
                      <button
                        type="button"
                        className={`weekly-check-btn${item.isDone ? ' is-checked' : ''}`}
                        disabled={isBusy}
                        aria-label={item.isDone ? `${item.title} 완료 취소` : `${item.title} 완료 처리`}
                        onClick={() => void togglePersonalDone(item.personalEvent!)}
                      >
                        {item.isDone && <Check size={12} strokeWidth={2.5} aria-hidden="true" />}
                      </button>
                    ) : item.taskId ? (
                      <button
                        type="button"
                        className="weekly-check-btn"
                        disabled={isBusy}
                        aria-label={`${item.title} 작업 완료 처리`}
                        onClick={() => void completeDeadlineTask(item)}
                      />
                    ) : (
                      <span className={`weekly-dot weekly-dot-${item.category}`} aria-hidden="true" />
                    )}

                    <div className="weekly-focus-body">
                      {item.href ? (
                        <Link to={item.href} className="weekly-focus-link">
                          <span className="weekly-focus-title">{item.title}</span>
                          <span className="weekly-focus-sub">{item.subtitle}</span>
                        </Link>
                      ) : (
                        <div className="weekly-focus-link">
                          <span className="weekly-focus-title">{item.title}</span>
                          <span className="weekly-focus-sub">{item.subtitle}</span>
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

      <footer className="weekly-footer">
        <div className="weekly-legend">
          <span className="weekly-legend-item">
            <span className="weekly-dot weekly-dot-deadline" aria-hidden="true" />
            작업 마감
          </span>
          <span className="weekly-legend-item">
            <span className="weekly-dot weekly-dot-project" aria-hidden="true" />
            프로젝트
          </span>
          <span className="weekly-legend-item">
            <span className="weekly-dot weekly-dot-personal" aria-hidden="true" />
            개인
          </span>
        </div>
        <span className="weekly-hint">날짜를 눌러 바로 관리하거나 전체 캘린더를 열어 보세요</span>
      </footer>

      {fullOpen && (
        <Dialog open wide title="전체 일정 · 마감 달력" onClose={() => setFullOpen(false)}>
          <PersonalCalendar today={today} />
        </Dialog>
      )}

      {editing && (
        <Dialog
          open
          guardUnsaved
          variant="drawer"
          title={editingEvent ? '일정 수정' : '새 일정 추가'}
          onClose={() => setEditing(null)}
        >
          <ActionForm
            title={editingEvent ? '일정 수정' : '새 일정'}
            label="일정 저장"
            onSubmit={async (d) => {
              const projectId = str(d, 'project_id')
              if (!editingEvent && projectId) {
                const date = str(d, 'scheduled_on')
                const startsAt = new Date(`${date}T${str(d, 'start_time')}:00+09:00`)
                const endsAt = new Date(`${date}T${str(d, 'end_time')}:00+09:00`)
                await saveProjectEvent(projectId, {
                  title: str(d, 'title'),
                  notes: str(d, 'notes'),
                  starts_at: startsAt.toISOString(),
                  ends_at: endsAt.toISOString(),
                  ...calendarLinks(d),
                })
                await invalidateAllCalendars()
                setWeekAnchor(date)
                setSelectedDate(date)
                setEditing(null)
                showToast('프로젝트 일정을 달력에 등록했어요.')
                return
              }
              const body = {
                title: str(d, 'title'),
                notes: str(d, 'notes'),
                scheduled_on: str(d, 'scheduled_on'),
                is_done: d.has('is_done'),
              }
              await api(
                editingEvent ? 'PUT' : 'POST',
                editingEvent ? `/personal-calendar/${editingEvent.id}` : '/personal-calendar',
                editingEvent ? { ...body, version: editingEvent.updated_at } : body,
              )
              await invalidateAllCalendars()
              setWeekAnchor(body.scheduled_on)
              setSelectedDate(body.scheduled_on)
              setEditing(null)
              showToast(editingEvent ? '일정을 수정했어요.' : '새 일정을 달력에 추가했어요.')
            }}
          >
            {!editingEvent && (
              <label className="cs-field">
                <span>일정 종류</span>
                <select
                  className="input"
                  name="project_id"
                  value={addingProjectId}
                  onChange={(e) => setAddingProjectId(e.target.value)}
                >
                  <option value="">개인 · 나만 보기</option>
                  {ownedProjectOptions.map((p) => (
                    <option key={p.id} value={p.id}>
                      업무 · {p.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Input label="일정 제목" name="title" value={editingEvent?.title} required />
            <Input
              label="날짜"
              name="scheduled_on"
              type="date"
              value={editingEvent?.scheduled_on ?? addingDate}
              required
            />
            {!editingEvent && addingProjectId && (
              <>
                <Input label="시작" name="start_time" type="time" value="10:00" required />
                <Input label="종료" name="end_time" type="time" value="11:00" required />
                <ProjectCalendarFields key={addingProjectId} projectId={addingProjectId} />
              </>
            )}
            <Area label="메모" name="notes" value={editingEvent?.notes} />
            {editingEvent && <FormCheck label="완료한 일정" name="is_done" checked={editingEvent.is_done} />}
            <p className="field-hint">업무 일정은 고객 공유를 켜면 상대방 확인 후 함께 확정됩니다.</p>
          </ActionForm>
          {editingEvent && (
            <ActionForm
              title="일정 삭제"
              label="달력에서 삭제"
              onSubmit={async () => {
                await api('DELETE', `/personal-calendar/${editingEvent.id}`)
                await invalidateAllCalendars()
                setEditing(null)
                showToast('일정을 달력에서 삭제했어요.', { tone: 'info' })
              }}
            >
              <p className="field-hint">달력에서 이 일정을 삭제합니다.</p>
            </ActionForm>
          )}
        </Dialog>
      )}
    </section>
  )
}
