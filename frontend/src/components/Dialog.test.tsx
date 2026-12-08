// @vitest-environment jsdom
import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { Dialog } from './Dialog'

function NestedDialogs() {
  const [outer, setOuter] = useState(false)
  const [inner, setInner] = useState(false)
  return <>
    <button type="button" id="open-month" onClick={() => setOuter(true)}>전체 캘린더</button>
    {outer && <Dialog open title="전체 일정" onClose={() => setOuter(false)}>
      <button type="button" id="edit-event" onClick={() => setInner(true)}>일정 수정</button>
      {inner && <Dialog open guardUnsaved title="일정 수정" onClose={() => setInner(false)}>
        <input aria-label="일정 제목" />
      </Dialog>}
    </Dialog>}
  </>
}

it('취소한 Esc는 바깥 달력에 전달되지 않고 각 창을 닫으면 열었던 버튼에 포커스가 돌아온다', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
  const dialogPrototype = HTMLDialogElement.prototype
  Object.defineProperties(dialogPrototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) { this.open = true } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  const host = document.body.appendChild(document.createElement('div'))
  const root = createRoot(host)
  try {
    await act(async () => root.render(<NestedDialogs />))
    const click = async (selector: string) => {
      const button = host.querySelector<HTMLButtonElement>(selector)!
      button.focus()
      await act(async () => button.click())
      return button
    }
    const opener = await click('#open-month')
    const edit = await click('#edit-event')
    const input = host.querySelector('input')!
    input.focus()
    input.value = '저장 전 제목'
    await act(async () => input.dispatchEvent(new Event('input', { bubbles: true })))

    const escape = () => act(async () => {
      host.querySelector('dialog dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }))
    })
    await escape()
    expect(confirm).toHaveBeenCalledOnce()
    expect(host.querySelectorAll('dialog[open]')).toHaveLength(2)
    expect(input.value).toBe('저장 전 제목')
    expect(document.activeElement).toBe(input)

    await escape()
    expect(host.querySelectorAll('dialog[open]')).toHaveLength(1)
    expect(document.activeElement).toBe(edit)
    await click('dialog button[aria-label="닫기"]')
    expect(document.activeElement).toBe(opener)
  } finally {
    await act(async () => root.unmount())
    host.remove()
    Reflect.deleteProperty(dialogPrototype, 'showModal')
    Reflect.deleteProperty(dialogPrototype, 'close')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  }
})
