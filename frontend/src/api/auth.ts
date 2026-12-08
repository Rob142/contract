import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { useSyncExternalStore } from 'react'

import { clearTabContext } from '../lib/workspaceContext'
import { api, ApiError } from './client'
import { invalidateActionQueues } from './clientService'
import type { components } from './schema'

export type User = components['schemas']['UserOut']
export type RegisterInput = components['schemas']['RegisterIn']
export type LoginInput = components['schemas']['LoginIn']
export type UserUpdate = components['schemas']['UserUpdate']
export type LlmModelCreateInput = components['schemas']['LlmModelCreate']
export type LlmModelItem = components['schemas']['LlmModelOut']
export type JobType = NonNullable<User['job_type']>
export type LlmMode = User['default_llm_mode']

export const meKey = ['me'] as const

export const sessionStorageKey = 'fh-auth-change'
const publicQueryRoots = new Set(['public', 'public-photo-sources', 'public-portfolio'])
const sessionListeners = new Set<() => void>()
let sessionRevision = 0

function subscribeToSession(listener: () => void) {
  sessionListeners.add(listener)
  return () => { sessionListeners.delete(listener) }
}

export function getSessionRevision() {
  return sessionRevision
}

export function useSessionRevision() {
  return useSyncExternalStore(subscribeToSession, getSessionRevision, getSessionRevision)
}

function hasSessionState(qc: QueryClient) {
  if (qc.getQueryData<User | null>(meKey)) return true
  const hasProtectedQueries = qc.getQueryCache().getAll().some(({ queryKey: [root], state }) =>
    typeof root === 'string' && root !== meKey[0] && !publicQueryRoots.has(root) &&
    (state.data !== undefined || state.fetchStatus !== 'idle'),
  )
  if (hasProtectedQueries) return true

  try {
    // Check the workspace key owned by workspaceContext even when /users/me has no cached user.
    return window.sessionStorage.getItem('fh-tab-workspace-v1') !== null
  } catch {
    return false
  }
}

function replaceSession(qc: QueryClient, user: User | null | undefined, broadcast = true) {
  // React Query cancels pending fetches synchronously. Keep the clear and seed in the same turn.
  void qc.cancelQueries()
  qc.clear()
  if (user !== undefined) qc.setQueryData(meKey, user)
  clearTabContext()
  sessionRevision += 1
  sessionListeners.forEach((listener) => listener())
  if (broadcast) {
    try {
      localStorage.setItem(sessionStorageKey, `${Date.now()}:${Math.random()}:${user ? 'signed-in' : 'signed-out'}`)
    } catch {
      // The local session still changes when browser storage is unavailable.
    }
  }
}

export function clearSessionOn401(qc: QueryClient, error: unknown) {
  if (error instanceof ApiError && error.status === 401 && error.code !== 'invalid_credentials') {
    replaceSession(qc, null)
  }
}

export function syncSessionAcrossTabs(qc: QueryClient) {
  const onStorage = (event: StorageEvent) => {
    if (event.key !== sessionStorageKey || !event.newValue) return
    const kind = event.newValue.split(':').at(-1)
    if (kind === 'signed-in') {
      // The updated cookie is shared. Read /users/me afresh without sharing user data in storage.
      replaceSession(qc, undefined, false)
    } else if (kind === 'signed-out') {
      const me = qc.getQueryState(meKey)
      const checkingSession = me?.data === undefined && me?.fetchStatus === 'fetching'
      if (checkingSession || hasSessionState(qc)) replaceSession(qc, null, false)
    }
  }
  window.addEventListener('storage', onStorage)
  return () => window.removeEventListener('storage', onStorage)
}

async function fetchMe(qc: QueryClient, signal: AbortSignal): Promise<User | null> {
  try {
    return await api<User>('GET', '/users/me', undefined, { signal })
  } catch (err) {
    if (err instanceof ApiError && err.status === 401 && !signal.aborted) {
      if (hasSessionState(qc)) replaceSession(qc, null)
      return null
    }
    throw err
  }
}

/** 로그인한 사용자. 로그인 전이면 null. */
export function useMe() {
  const qc = useQueryClient()
  // A cleared cache contains a new me query. Mounted consumers need to observe it.
  useSessionRevision()
  return useQuery({ queryKey: meKey, queryFn: ({ signal }) => fetchMe(qc, signal), staleTime: 5 * 60_000, retry: false })
}

export function useLogin() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: LoginInput) => api<User>('POST', '/auth/login', input),
    onSuccess: (user) => replaceSession(qc, user),
  })
}

export function useRegister() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (input: RegisterInput) => api<User>('POST', '/auth/register', input),
    onSuccess: (user) => replaceSession(qc, user),
  })
}

export function useLogout() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<void>('POST', '/auth/logout'),
    meta: { preserveSessionOnError: true },
    onSuccess: () => replaceSession(qc, null),
  })
}

export function useUpdateMe() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (changes: UserUpdate) => api<User>('PATCH', '/users/me', changes),
    onMutate: getSessionRevision,
    onSuccess: (user, changes, revision) => {
      if (revision !== getSessionRevision()) return
      qc.setQueryData(meKey, user)
      void qc.invalidateQueries({ queryKey: ['llm-status'] })
      if (changes.job_type !== undefined) void invalidateActionQueues(qc)
    },
  })
}

export function useAddLlmModel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (body: LlmModelCreateInput) => api<User>('POST', '/users/me/llm-models', body),
    onMutate: getSessionRevision,
    onSuccess: (user, _body, revision) => {
      if (revision !== getSessionRevision()) return
      qc.setQueryData(meKey, user)
      void qc.invalidateQueries({ queryKey: ['llm-status'] })
    },
  })
}

export function useActivateLlmModel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (modelId: string) => api<User>('PATCH', `/users/me/llm-models/${modelId}/activate`),
    onMutate: getSessionRevision,
    onSuccess: (user, _modelId, revision) => {
      if (revision !== getSessionRevision()) return
      qc.setQueryData(meKey, user)
      void qc.invalidateQueries({ queryKey: ['llm-status'] })
    },
  })
}

export function useDeleteLlmModel() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (modelId: string) => api<User>('DELETE', `/users/me/llm-models/${modelId}`),
    onMutate: getSessionRevision,
    onSuccess: (user, _modelId, revision) => {
      if (revision !== getSessionRevision()) return
      qc.setQueryData(meKey, user)
      void qc.invalidateQueries({ queryKey: ['llm-status'] })
    },
  })
}

export function useChangePassword() {
  return useMutation({
    mutationFn: (body: { current_password: string; new_password: string }) =>
      api<void>('PATCH', '/users/me/password', body),
  })
}

export function useReadResidentNumber() {
  return useMutation({
    mutationFn: () => api<components['schemas']['ResidentNumberOut']>('GET', '/users/me/resident-number'),
  })
}

export function useDeleteResidentNumber() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api<void>('DELETE', '/users/me/resident-number'),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: meKey })
    },
  })
}
