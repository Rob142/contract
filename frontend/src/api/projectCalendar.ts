import { useMutation, useQueryClient } from '@tanstack/react-query'

import { api } from './client'
import { clientServiceKey, invalidateActionQueues } from './clientService'
import { keys } from './projects'
import type { components } from './schema'

export type EventIn = components['schemas']['app__api__routes__project_calendar__EventIn']
export type EventOut = components['schemas']['app__api__routes__project_calendar__EventOut']

export const projectCalendarKey = ['project-calendar'] as const

export function saveProjectEvent(projectId: string, body: EventIn, previousId?: string) {
  const path = `/projects/${projectId}/calendar-events`
  return api<EventOut>('POST', previousId ? `${path}/${previousId}/revision` : path, body)
}

export function useDecideProjectEvent(projectId: string) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: ({ eventId, decision }: { eventId: string; decision: 'accepted' | 'declined' }) =>
      api<EventOut>('POST', `/projects/${projectId}/calendar-events/${eventId}/decision`, { decision }),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: projectCalendarKey }),
      qc.invalidateQueries({ queryKey: ['deal-engine', projectId] }),
      qc.invalidateQueries({ queryKey: keys.tasks(projectId) }),
      qc.invalidateQueries({ queryKey: keys.project(projectId) }),
      qc.invalidateQueries({ queryKey: ['projects', 'calendar'] }),
      qc.invalidateQueries({ queryKey: keys.dashboard }),
      qc.invalidateQueries({ queryKey: clientServiceKey(`/projects/${projectId}`) }),
      invalidateActionQueues(qc),
    ]),
  })
}
