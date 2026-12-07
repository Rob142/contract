import { useState } from 'react'
import { useQueries, useQuery, useQueryClient } from '@tanstack/react-query'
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

type Event = components['schemas']['app__api__routes__personal_calendar__EventOut']

/** Personal entries never acquire a project_id or a client-visible flag. */
export function PersonalCalendar({ today, projectEntries, clientProjects = [] }: { today: string; projectEntries?: CalendarEntry[]; clientProjects?: { id: string; name: string }[] }) {
  const [month, setMonth] = useState(today.slice(0, 7))
  const [overlay, setOverlay] = useState(true)
  const [filter, setFilter] = useState('all')
  const [addingDate, setAddingDate] = useState<string | null>(null)
  const [addingProjectId, setAddingProjectId] = useState('')
  const [editing, setEditing] = useState<Event | 'new' | null>(null)
  const qc = useQueryClient()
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
  const event = editing && editing !== 'new' ? editing : null
  const refresh = () => qc.invalidateQueries({ queryKey: ['personal-calendar'] })
  const allOwnedProjects = projects.data?.items ?? []
  const ownedProjectOptions = allOwnedProjects.filter((p) => p.status !== 'archived')
  const projectOptions = [...allOwnedProjects, ...clientProjects.filter((p) => !allOwnedProjects.some((owned) => owned.id === p.id))]
  const visibleProjectEvents = [
    ...(projectEvents.data ?? []).map((e) => ({ ...e, href: `/projects/${e.project_id}?tab=schedule` })),
    ...clientCalendars.flatMap((query) => query.data ?? []).filter((e) => e.visibility === 'shared' && e.state === 'accepted').map((e) => ({ ...e, href: `/client/projects/${e.project_id}?tab=schedule` })),
  ]
  const showPersonal = filter === 'all' || filter === 'personal'
  const showProjects = filter !== 'personal'
  const openAdd = (date: string) => { setAddingDate(date); setAddingProjectId(ownedProjectOptions.some((p) => p.id === filter) ? filter : ''); setEditing('new') }
  return (
    <>
      <div className="calendar-filter-bar">
        <label className="calendar-filter-select">
          <span className="visually-hidden">일정 보기</span>
          <select className="input" aria-label="일정 보기" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">전체 일정</option>
            <option value="personal">개인 일정</option>
            {projectOptions.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </label>
        <label className="checkbox">
          <input type="checkbox" checked={overlay} onChange={(e) => setOverlay(e.target.checked)} />
          작업 마감·주요 일정 표시
        </label>
      </div>
      <ErrorNotice error={personal.error} />
      <ErrorNotice error={projectEvents.error} />
      {clientCalendars.map((query, index) => <ErrorNotice key={clientProjects[index]?.id} error={query.error} />)}
      {overlay && <ErrorNotice error={deadlines.error} />}
      {overlay && <ErrorNotice error={milestones.error} />}
      <TaskCalendar
        month={month}
        onMonthChange={setMonth}
        today={today}
        loading={personal.isPending || projectEvents.isPending || clientCalendars.some((query) => query.isPending) || (overlay && projectEntries === undefined && (deadlines.isPending || milestones.isPending))}
        entryLabel="일정"
        onAdd={() => openAdd(today.startsWith(month) ? today : `${month}-01`)}
        onDateSelect={openAdd}
        entries={[
          ...(showPersonal ? personal.data ?? [] : []).map((e) => ({
            id: e.id,
            title: e.title,
            dueDate: e.scheduled_on,
            status: e.is_done ? ('done' as const) : ('todo' as const),
            subtitle: '나만 보기 · 개인 일정',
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
      {!personal.isPending && !personal.error && !personal.data?.length && !visibleProjectEvents.length && (
        <p className="field-hint">이 달에 등록한 일정이 없습니다. 달력의 + 일정으로 시작하세요.</p>
      )}
      {editing && (
        <Dialog open guardUnsaved variant="drawer" title={event ? '일정 수정' : '새 일정 추가'} onClose={() => { setEditing(null); setAddingDate(null) }}>
          <ActionForm
            title={event ? '일정 수정' : '새 일정'}
            label="일정 저장"
            onSubmit={async (d) => {
              const projectId = str(d, 'project_id')
              if (!event && projectId) {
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
                await qc.invalidateQueries({ queryKey: projectCalendarKey })
                setMonth(date.slice(0, 7))
                if (filter !== 'all') setFilter(projectId)
                setEditing(null)
                setAddingDate(null)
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
                event ? 'PUT' : 'POST',
                event ? `/personal-calendar/${event.id}` : '/personal-calendar',
                event ? { ...body, version: event.updated_at } : body,
              )
              await refresh()
              setMonth(body.scheduled_on.slice(0, 7))
              if (filter !== 'all') setFilter('personal')
              setEditing(null)
              setAddingDate(null)
              showToast(event ? '일정을 수정했어요.' : '새 일정을 달력에 추가했어요.')
            }}
          >
            {!event && <label className="cs-field"><span>일정 종류</span><select className="input" name="project_id" value={addingProjectId} onChange={(e) => setAddingProjectId(e.target.value)}><option value="">개인 · 나만 보기</option>{ownedProjectOptions.map((p) => <option key={p.id} value={p.id}>업무 · {p.name}</option>)}</select></label>}
            <Input label="일정 제목" name="title" value={event?.title} required />
            <Input
              label="날짜"
              name="scheduled_on"
              type="date"
              value={event?.scheduled_on ?? addingDate ?? (today.startsWith(month) ? today : `${month}-01`)}
              required
            />
            {!event && addingProjectId && <><Input label="시작" name="start_time" type="time" value="10:00" required /><Input label="종료" name="end_time" type="time" value="11:00" required /><ProjectCalendarFields key={addingProjectId} projectId={addingProjectId} /></>}
            <Area label="메모" name="notes" value={event?.notes} />
            {event && <Check label="완료한 일정" name="is_done" checked={event?.is_done} />}
            <p className="field-hint">업무 일정은 고객 공유를 켜면 상대방 확인 후 함께 확정됩니다.</p>
          </ActionForm>
          {event && (
            <ActionForm
              title="일정 숨기기"
              label="달력에서 삭제"
              onSubmit={async () => {
                await api('DELETE', `/personal-calendar/${event.id}`)
                await refresh()
                setEditing(null)
                showToast('일정을 달력에서 삭제했어요.', { tone: 'info' })
              }}
            >
              <p className="field-hint">달력에서 이 일정을 숨깁니다.</p>
            </ActionForm>
          )}
        </Dialog>
      )}
    </>
  )
}
