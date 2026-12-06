import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import {
  clearInviteReceipt,
  clearInviteResume,
  clearTabContext,
  getTabWorkspace,
  inviteDestination,
  loadInviteReceipt,
  loadInviteResume,
  saveInviteReceipt,
  saveInviteResume,
  setTabWorkspace,
} from './workspaceContext'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? store.get(key)! : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

describe('workspaceContext (D0-b)', () => {
  const originalWindow = globalThis.window
  const storage = createMemoryStorage()

  beforeAll(() => {
    Object.defineProperty(globalThis, 'window', {
      value: { sessionStorage: storage },
      configurable: true,
      writable: true,
    })
  })

  afterAll(() => {
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    })
  })

  beforeEach(() => {
    storage.clear()
  })

  it('scopes tab workspace to the signed-in user and clears on logout', () => {
    setTabWorkspace('user-a', 'ws-1')
    expect(getTabWorkspace('user-a')).toBe('ws-1')
    expect(getTabWorkspace('user-b')).toBeNull()

    clearTabContext()
    expect(getTabWorkspace('user-a')).toBeNull()
  })

  it('preserves invite resume intent per user and blocks cross-account reuse', () => {
    const key = saveInviteResume('user-a', 'tok-secret-123')
    expect(key).toBeTruthy()
    expect(loadInviteResume(key!, 'user-a')?.token).toBe('tok-secret-123')
    expect(loadInviteResume(key!, 'user-b')).toBeNull()

    // Mismatched user load wipes the stored key safely
    expect(loadInviteResume(key!, 'user-a')).toBeNull()
  })

  it('clears invite resume explicitly on cancel or completion', () => {
    const key = saveInviteResume('user-a', 'tok-secret-456')!
    clearInviteResume(key)
    expect(loadInviteResume(key, 'user-a')).toBeNull()
  })

  it('tracks post-accept invite receipt and computes accurate destinations', () => {
    saveInviteReceipt('user-a', 'ws-9', 'proj-42')
    const receipt = loadInviteReceipt('user-a')
    expect(receipt?.workspaceId).toBe('ws-9')
    expect(receipt?.projectId).toBe('proj-42')
    expect(inviteDestination('ws-9', 'proj-42')).toBe('/client/projects/proj-42?workspace=ws-9')
    expect(inviteDestination('ws-9', null)).toBe('/client/dashboard?workspace=ws-9')

    clearInviteReceipt()
    expect(loadInviteReceipt('user-a')).toBeNull()
  })
})
