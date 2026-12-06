import { describe, expect, it } from 'vitest'

import { syncDefaultLlmMode } from './settingsSync'

describe('syncDefaultLlmMode', () => {
  it('syncs both saved and untouched form default_llm_mode when user mode auto-transitions', () => {
    const saved = { name: '김지윤', default_llm_mode: 'ask' as 'ask' | 'commercial' | 'local' }
    const form = { ...saved }

    const synced = syncDefaultLlmMode('ask', 'commercial', saved, form)
    expect(synced.saved.default_llm_mode).toBe('commercial')
    expect(synced.form.default_llm_mode).toBe('commercial')

    // 사용자가 즉시 'ask'로 되돌리면 saved('commercial')와 달라져 dirty 상태가 된다
    const revertedForm = { ...synced.form, default_llm_mode: 'ask' as const }
    expect(revertedForm.default_llm_mode).not.toBe(synced.saved.default_llm_mode)
  })

  it('preserves user dirty form selection while updating saved default_llm_mode', () => {
    const saved = { name: '김지윤', default_llm_mode: 'ask' as 'ask' | 'commercial' | 'local' }
    const form = { name: '김지윤', default_llm_mode: 'local' as 'ask' | 'commercial' | 'local' }

    const synced = syncDefaultLlmMode('ask', 'commercial', saved, form)
    expect(synced.saved.default_llm_mode).toBe('commercial')
    expect(synced.form.default_llm_mode).toBe('local')
  })
})
