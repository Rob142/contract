/** Tab-scoped workspace context, invite resume intent, and post-accept receipt (D0-b). */

import type { InviteKind } from '../api/clientService'

const TAB_WS_KEY = 'fh-tab-workspace-v1'
const INVITE_RESUME_PREFIX = 'fh-invite-resume-v1:'
const INVITE_RECEIPT_KEY = 'fh-invite-receipt-v1'
const TTL_MS = 30 * 60 * 1000

export type InviteResume = {
  userId: string
  token: string
  createdAt: number
}

export type InviteReceipt = {
  userId: string
  workspaceId: string
  projectId: string | null
  createdAt: number
}

function safeGet(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string): boolean {
  try {
    window.sessionStorage.setItem(key, value)
    return true
  } catch {
    return false
  }
}

function safeRemove(key: string): void {
  try {
    window.sessionStorage.removeItem(key)
  } catch {
    /* ignore */
  }
}

export function getTabWorkspace(userId: string): string | null {
  if (!userId) return null
  const raw = safeGet(TAB_WS_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as { userId?: string; workspaceId?: string }
    if (parsed.userId !== userId || typeof parsed.workspaceId !== 'string' || !parsed.workspaceId) {
      return null
    }
    return parsed.workspaceId
  } catch {
    return null
  }
}

export function setTabWorkspace(userId: string, workspaceId: string): void {
  if (!userId || !workspaceId) return
  safeSet(TAB_WS_KEY, JSON.stringify({ userId, workspaceId }))
}

export function clearTabContext(): void {
  safeRemove(TAB_WS_KEY)
  safeRemove(INVITE_RECEIPT_KEY)
  try {
    const keys: string[] = []
    for (let i = 0; i < window.sessionStorage.length; i += 1) {
      const k = window.sessionStorage.key(i)
      if (k && k.startsWith(INVITE_RESUME_PREFIX)) keys.push(k)
    }
    for (const k of keys) window.sessionStorage.removeItem(k)
  } catch {
    /* ignore */
  }
}

export function saveInviteResume(userId: string, token: string): string | null {
  if (!userId || !token) return null
  const opaqueKey = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`
  const payload: InviteResume = { userId, token, createdAt: Date.now() }
  const ok = safeSet(`${INVITE_RESUME_PREFIX}${opaqueKey}`, JSON.stringify(payload))
  return ok ? opaqueKey : null
}

export function loadInviteResume(opaqueKey: string, userId: string): InviteResume | null {
  if (!opaqueKey || !userId) return null
  const raw = safeGet(`${INVITE_RESUME_PREFIX}${opaqueKey}`)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<InviteResume>
    if (
      parsed.userId !== userId ||
      typeof parsed.token !== 'string' ||
      !parsed.token ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > TTL_MS
    ) {
      safeRemove(`${INVITE_RESUME_PREFIX}${opaqueKey}`)
      return null
    }
    return { userId: parsed.userId, token: parsed.token, createdAt: parsed.createdAt }
  } catch {
    safeRemove(`${INVITE_RESUME_PREFIX}${opaqueKey}`)
    return null
  }
}

export function clearInviteResume(opaqueKey: string): void {
  if (!opaqueKey) return
  safeRemove(`${INVITE_RESUME_PREFIX}${opaqueKey}`)
}

export function saveInviteReceipt(userId: string, workspaceId: string, projectId: string | null): void {
  if (!userId || !workspaceId) return
  const payload: InviteReceipt = { userId, workspaceId, projectId, createdAt: Date.now() }
  safeSet(INVITE_RECEIPT_KEY, JSON.stringify(payload))
}

export function loadInviteReceipt(userId: string): InviteReceipt | null {
  if (!userId) return null
  const raw = safeGet(INVITE_RECEIPT_KEY)
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw) as Partial<InviteReceipt>
    if (
      parsed.userId !== userId ||
      typeof parsed.workspaceId !== 'string' ||
      !parsed.workspaceId ||
      typeof parsed.createdAt !== 'number' ||
      Date.now() - parsed.createdAt > TTL_MS
    ) {
      safeRemove(INVITE_RECEIPT_KEY)
      return null
    }
    return {
      userId: parsed.userId,
      workspaceId: parsed.workspaceId,
      projectId: typeof parsed.projectId === 'string' ? parsed.projectId : null,
      createdAt: parsed.createdAt,
    }
  } catch {
    safeRemove(INVITE_RECEIPT_KEY)
    return null
  }
}

export function clearInviteReceipt(): void {
  safeRemove(INVITE_RECEIPT_KEY)
}

export function inviteDestination(workspaceId: string, projectId: string | null, inviteKind?: InviteKind): string {
  return projectId
    ? `/client/projects/${projectId}?workspace=${encodeURIComponent(workspaceId)}${inviteKind === 'project_review' ? '&tab=deliveries' : ''}`
    : `/client/dashboard?workspace=${encodeURIComponent(workspaceId)}`
}
