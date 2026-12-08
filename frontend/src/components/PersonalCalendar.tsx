import { useRef, useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
import { CustomSelect } from '@/components/ui/custom-select'
import { api } from '../api/client'
import { useMe } from '../api/auth'
import { projectCalendarKey, saveProjectEvent, type EventOut as ProjectEvent } from '../api/projectCalendar'
import type { components } from '../api/schema'
import { useCalendarMilestones, useCalendarTasks, useProjects } from '../api/projects'
import { ActionForm, Area, Check, ErrorNotice, Input, str } from './ClientServiceUI'
import { Dialog } from './Dialog'
import { calendarLinks, ProjectCalendarFields } from './ProjectCalendarFields'
import { TaskCalendar, type CalendarEntry } from './TaskCalendar'
import { projectCalendarDays } from '../lib/calendar'
import { showToast } from '../lib/toast'
import { LoadError } from './ui'

type Event = components['schemas']['app__api__routes__personal_calendar__EventOut']

/** Personal entries never acquire a project_id or a client-visible flag. */
export function PersonalCalendar({
  today, initialDate = today, onSelectDate, projectEntries, clientProjects = [],
}: {
  today: string
  initialDate?: string
  onSelectDate?: (date: string) => void
  projectEntries?: CalendarEntry[]
  clientProjects?: { id: string; name: string }[]
}) {
  const [month, setMonth] = useState(initialDate.slice(0, 7))
  const [selectedDate, setSelectedDate] = useState(initialDate)
  const [overlay, setOverlay] = useState(true)
  const [filter, setFilter] = useState('all')
  const [addingDate, setAddingDate] = useState<string | null>(null)
  const [editing, setEditing] = useState<Event | 'new' | null>(null)
  const me = useMe()
  const projects = useProjects('all')
  const personal = useQuery({
    queryKey: ['personal-calendar', me.data?.id, month],
    enabled: !!me.data,
    queryFn: () => api<Event[]>('GET', `/personal-calendar?month=${month}`),
  })
  const deadlines = useCalendarTasks(month, projectEntries === undefined && overlay)
  const milestones = useCalendarMilestones(month, projectEntries === undefined && overlay)
  const projectEvents = useQuery({
    queryKey: [...projectCalendarKey, me.data?.id, month],
    enabled: !!me.data,
    queryFn: () => api<ProjectEvent[]>('GET', `/project-calendar?month=${month}`),
  })
  const clientCalendars = useQueries({
    queries: clientProjects.map((project) => ({
      queryKey: [...projectCalendarKey, project.id, month],
      queryFn: () => api<ProjectEvent[]>('GET', `/project-calendar?month=${month}&project_id=${project.id}`),
    })),
  })
  const shared =
    projectEntries ??
    (deadlines.data ?? []).map((t) => ({
      id: t.task_id,
      title: t.title,
      dueDate: t.due_date,
      subtitle: t.project_name,
      href: `/projects/${t.project_id}?tab=schedule&task=${t.task_id}`,
    }))
  const allOwnedProjects = projects.data?.items ?? []
  const ownedProjectOptions = allOwnedProjects.filter((p) => p.status !== 'archived')
  const projectOptions = [...allOwnedProjects, ...clientProjects.filter((p) => !allOwnedProjects.some((owned) => owned.id === p.id))]
  const visibleProjectEvents = [
    ...(projectEvents.data ?? []).map((e) => ({ ...e, href: `/projects/${e.project_id}?tab=schedule` })),
    ...clientCalendars.flatMap((query) => query.data ?? []).filter((e) => e.visibility === 'shared' && e.state === 'accepted').map((e) => ({ ...e, href: `/client/projects/${e.project_id}?tab=schedule` })),
  ]
  const showPersonal = filter === 'all' || filter === 'personal'
  const showProjects = filter !== 'personal'
  const showOverlays = showProjects && overlay && projectEntries === undefined
  const visibleQueries = [
    ...(showPersonal ? [personal] : []),
    ...(showProjects ? [projectEvents, ...clientCalendars] : []),
    ...(showOverlays ? [deadlines, milestones] : []),
  ]
  const failed = visibleQueries.filter((query) => query.isError)
  const loading = failed.length === 0 && visibleQueries.some((query) => query.isPending)
  const defaultDate = selectedDate.startsWith(month) ? selectedDate : today.startsWith(month) ? today : `${month}-01`
  const selectDate = (date: string) => {
    setSelectedDate(date)
    onSelectDate?.(date)
  }
  const openAdd = (date: string) => {
    selectDate(date)
    setAddingDate(date)
    setEditing('new')
  }
  return (
    <>
      <div className="calendar-filter-bar">
        <label className="calendar-filter-select">
          <span className="visually-hidden">일정 보기</span>
          <CustomSelect size="sm" className="w-44 max-w-full" aria-label="일정 보기" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">전체 일정</option>
            <option value="personal">개인 일정</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </CustomSelect>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />
          작업 마감·주요 일정 표시
        </label>
      </div>
      {failed.length > 0 && (
        <LoadError error={failed[0]?.error} onRetry={() => void Promise.all(failed.map((query) => query.refetch()))} />
      )}
      <TaskCalendar
        month={month}
        onMonthChange={setMonth}
        today={today}
        loading={loading}
        showCount={failed.length === 0}
        emptyMessage="이 달에 표시할 일정이 없어요."
        entryLabel="일정"
        onAdd={() => openAdd(defaultDate)}
        onDateSelect={openAdd}
        entries={[
          ...(showPersonal ? personal.data ?? [] : []).map((e) => ({
            id: e.id,
            title: e.title,
            dueDate: e.scheduled_on,
            time: e.scheduled_time?.slice(0, 5),
            status: e.is_done ? ('done' as const) : ('todo' as const),
            subtitle: '개인 일정',
          })),
          ...(showProjects ? visibleProjectEvents.filter((e) => (e.state === 'accepted' || e.state === 'pending') && (filter === 'all' || e.project_id === filter)).map((e) => ({
            id: e.id, title: e.title, ...projectCalendarDays(e.starts_at, e.ends_at),
            subtitle: `${e.project_name} · ${e.visibility === 'private' ? '나만 보기' : e.state === 'pending' ? '고객 확인 대기' : '고객 공유'}`,
            href: e.href,
          })) : []),
          ...(overlay && showProjects ? shared.filter((e) => filter === 'all' || e.href?.includes(filter)).map((e) => ({ ...e, subtitle: `작업 마감 · ${e.subtitle ?? ''}` })) : []),
          ...(overlay && showProjects && projectEntries === undefined
            ? (milestones.data ?? [])
                .filter((m) => filter === 'all' || m.project_id === filter)
                .map((m) => ({
                  id: `milestone:${m.project_id}:${m.kind}:${m.date}`,
                  title: m.label,
                  dueDate: m.date,
                  subtitle: `주요 일정 · ${m.project_name}`,
                  href: `/projects/${m.project_id}`,
                }))
            : []),
        ]}
        onOpen={(id) => {
          const found = personal.data?.find((e) => e.id === id)
          if (found) setEditing(found)
        }}
      />
      {editing && (
        <ScheduleEditor
          event={editing === 'new' ? null : editing}
          date={addingDate ?? defaultDate}
          projects={ownedProjectOptions}
          initialProjectId={ownedProjectOptions.some((p) => p.id === filter) ? filter : ''}
          onClose={() => { setEditing(null); setAddingDate(null) }}
          onSaved={(date, projectId) => {
            setMonth(date.slice(0, 7))
            selectDate(date)
            if (filter !== 'all' && filter !== (projectId || 'personal')) setFilter('all')
          }}
        />
      )}
    </>
  )
}

export function ScheduleEditor({
  event, date, projects, initialProjectId = '', onClose, onSaved,
}: {
  event: Event | null
  date: string
  projects: { id: string; name: string }[]
  initialProjectId?: string
  onClose: () => void
  onSaved: (date: string, projectId: string) => void
}) {
  const qc = useQueryClient()
  const [projectId, setProjectId] = useState(initialProjectId)
  const [isBusy, setIsBusy] = useState(false)
  const busy = useRef(false)
  const [deleteError, setDeleteError] = useState<unknown>(null)
  const refreshPersonal = () => qc.invalidateQueries({ queryKey: ['personal-calendar'] })

  const whileBusy = async (action: () => Promise<void>) => {
    if (busy.current) return
    busy.current = true
    setIsBusy(true)
    setDeleteError(null)
    try {
      await action()
    } finally {
      busy.current = false
      setIsBusy(false)
    }
  }

  const remove = async () => {
    if (!event || busy.current || !window.confirm('이 일정을 달력에서 삭제할까요?')) return
    try {
      await whileBusy(async () => {
        await api('DELETE', `/personal-calendar/${event.id}`)
        await refreshPersonal()
        onClose()
        showToast('일정을 달력에서 삭제했어요.', { tone: 'info' })
      })
    } catch (error) {
      setDeleteError(error)
    }
  }

  return (
    <Dialog open guardUnsaved busy={isBusy} variant="drawer" title={event ? '일정 수정' : '새 일정 추가'} onClose={onClose}>
      <ActionForm
        title={event ? '일정 수정' : '새 일정'}
        showTitle={false}
        label="일정 저장"
        submitDisabled={isBusy}
        onSubmit={(data) => whileBusy(async () => {
          const title = str(data, 'title')
          if (!title) throw new Error('일정 제목을 입력해 주세요.')
          const notes = str(data, 'notes')
          const scheduledOn = str(data, 'scheduled_on')
          if (!event && projectId) {
            const startsAt = new Date(`${scheduledOn}T${str(data, 'start_time')}:00+09:00`)
            const endsAt = new Date(`${scheduledOn}T${str(data, 'end_time')}:00+09:00`)
            await saveProjectEvent(projectId, {
              title,
              notes,
              starts_at: startsAt.toISOString(),
              ends_at: endsAt.toISOString(),
              ...calendarLinks(data),
            })
            await qc.invalidateQueries({ queryKey: projectCalendarKey })
          } else {
            const body = {
              title,
              notes,
              scheduled_on: scheduledOn,
              scheduled_time: str(data, 'scheduled_time') || null,
              is_done: data.has('is_done'),
            }
            await api(
              event ? 'PUT' : 'POST',
              event ? `/personal-calendar/${event.id}` : '/personal-calendar',
              event ? { ...body, version: event.updated_at } : body,
            )
            await refreshPersonal()
          }
          onSaved(scheduledOn, projectId)
          onClose()
          showToast(projectId ? '프로젝트 일정을 달력에 등록했어요.' : event ? '일정을 수정했어요.' : '새 일정을 달력에 추가했어요.')
        })}
      >
        {!event && (
          <label className="cs-field">
            <span>일정 종류</span>
            <CustomSelect name="project_id" value={projectId} onChange={(e) => setProjectId(e.target.value)}>
              <option value="">개인 · 나만 보기</option>
              {projects.map((p) => <option key={p.id} value={p.id}>업무 · {p.name}</option>)}
            </CustomSelect>
          </label>
        )}
        <label className="cs-field">
          <span>일정 제목 *</span>
          <input className="input" name="title" defaultValue={event?.title} maxLength={200} required />
        </label>
        <Input label="날짜" name="scheduled_on" type="date" value={event?.scheduled_on ?? date} required />
        {(event || !projectId) && <Input label="시간 (선택)" name="scheduled_time" type="time" value={event?.scheduled_time?.slice(0, 5) ?? ''} />}
        {!event && projectId && (
          <>
            <Input label="시작" name="start_time" type="time" value="10:00" required />
            <Input label="종료" name="end_time" type="time" value="11:00" required />
            <ProjectCalendarFields key={projectId} projectId={projectId} />
          </>
        )}
        <Area label="메모" name="notes" value={event?.notes} />
        {event && <Check label="완료한 일정" name="is_done" checked={event.is_done} />}
      </ActionForm>
      {event && (
        <div className="cs-form">
          <ErrorNotice error={deleteError} />
          <div className="cs-actions">
            <button type="button" className="btn btn-danger" disabled={isBusy} onClick={() => void remove()}>달력에서 삭제</button>
          </div>
        </div>
      )}
    </Dialog>
  )
}
