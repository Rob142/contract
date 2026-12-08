// @vitest-environment jsdom
import { act, createRef, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { CustomSelect } from './custom-select'

let root: Root
let host: HTMLDivElement

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const choices = (
  <>
    <option value="">선택</option>
    <optgroup label="직군">
      <option value="design">디자인</option>
      <option value="unavailable" disabled>선택 불가</option>
      <option value="dev">개발</option>
    </optgroup>
    <optgroup label="준비 중" disabled>
      <option value="other">기타</option>
    </optgroup>
  </>
)

const render = async (children: ReactNode) => act(async () => root.render(children))
const trigger = () => host.querySelector<HTMLButtonElement>('[role="combobox"]')!
const click = (element: HTMLElement) => act(async () => element.click())
const press = (key: string) => act(async () => {
  trigger().dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
})
const listbox = () => document.getElementById(trigger().getAttribute('aria-controls') ?? '')
const option = (label: string) => [...listbox()!.querySelectorAll<HTMLElement>('[role="option"]')]
  .find((item) => item.textContent === label)!

it('opens a body-portaled listbox with groups and selects an option by click', async () => {
  await render(<CustomSelect aria-label="직군" defaultValue="design">{choices}</CustomSelect>)
  await click(trigger())
  expect(listbox()?.parentElement).toBe(document.body)
  expect(listbox()?.querySelector('[role="group"][aria-label="직군"]')).not.toBeNull()
  expect(option('디자인').getAttribute('aria-selected')).toBe('true')
  expect(option('기타').getAttribute('aria-disabled')).toBe('true')
  await click(option('기타'))
  expect(trigger().getAttribute('aria-expanded')).toBe('true')
  await click(option('개발'))
  expect(trigger().textContent).toBe('개발')
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
})

it('uses ArrowDown and Enter to select, skipping disabled options', async () => {
  await render(<CustomSelect defaultValue="design">{choices}</CustomSelect>)
  trigger().focus()
  await click(trigger())
  await press('ArrowDown')
  expect(trigger().getAttribute('aria-activedescendant')).toBe(option('개발').id)
  await press('Enter')
  expect(trigger().textContent).toBe('개발')
  expect(document.activeElement).toBe(trigger())
})

it('closes on Escape and Tab, without changing the value', async () => {
  await render(<CustomSelect defaultValue="design">{choices}</CustomSelect>)
  trigger().focus()
  await press(' ')
  await press('End')
  expect(trigger().getAttribute('aria-activedescendant')).toBe(option('개발').id)
  await press('Home')
  expect(trigger().getAttribute('aria-activedescendant')).toBe(option('선택').id)
  await press('Escape')
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  expect(trigger().textContent).toBe('디자인')
  expect(document.activeElement).toBe(trigger())
  await press('ArrowUp')
  await press('Tab')
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
})

it('portals inside the closest open dialog and keeps that dialog open on Escape', async () => {
  await render(<dialog open><CustomSelect aria-label="직군">{choices}</CustomSelect></dialog>)
  const dialog = host.querySelector('dialog')!
  await click(trigger())
  expect(listbox()?.parentElement).toBe(dialog)
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  await act(async () => { trigger().dispatchEvent(event) })
  expect(event.defaultPrevented).toBe(true)
  expect(dialog.open).toBe(true)
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
})

it('dispatches a change on the native form control and reflects external changes and reset', async () => {
  const onChange = vi.fn((event) => event.target.value)
  await render(
    <form>
      <CustomSelect name="job" defaultValue="design" onChange={onChange}>{choices}</CustomSelect>
    </form>,
  )
  const form = host.querySelector('form')!
  const field = form.querySelector('select')!
  const nativeChange = vi.fn()
  field.addEventListener('change', nativeChange)
  await click(trigger())
  await click(option('개발'))
  expect(onChange).toHaveReturnedWith('dev')
  expect(nativeChange).toHaveBeenCalledTimes(1)
  expect(new FormData(form).get('job')).toBe('dev')
  await act(async () => {
    field.value = ''
    field.dispatchEvent(new Event('change', { bubbles: true }))
  })
  expect(trigger().textContent).toBe('선택')
  expect(new FormData(form).get('job')).toBe('')
  await act(async () => form.reset())
  expect(trigger().textContent).toBe('디자인')
  expect(new FormData(form).get('job')).toBe('design')
})

it('keeps a controlled value in sync when the parent accepts or rejects a change', async () => {
  const change = vi.fn((event) => event.target.value)
  await render(<CustomSelect value="design" onChange={change}>{choices}</CustomSelect>)
  await click(trigger())
  await click(option('개발'))
  expect(change).toHaveReturnedWith('dev')
  expect(host.querySelector('select')?.value).toBe('design')
  expect(trigger().textContent).toBe('디자인')
  await render(<CustomSelect value="dev" onChange={change}>{choices}</CustomSelect>)
  expect(trigger().textContent).toBe('개발')
})

it('redirects label and ref focus and preserves required and disabled form semantics', async () => {
  const ref = createRef<HTMLSelectElement>()
  const field = (disabled = false) => (
    <form>
      <label htmlFor="job">직군</label>
      <CustomSelect id="job" ref={ref} name="job" required disabled={disabled}>{choices}</CustomSelect>
    </form>
  )
  await render(field())
  expect(trigger().getAttribute('aria-label')).toBe('직군')
  await click(host.querySelector('label')!)
  expect(document.activeElement).toBe(trigger())
  trigger().blur()
  await act(async () => ref.current!.focus())
  expect(document.activeElement).toBe(trigger())
  expect(ref.current?.validity.valueMissing).toBe(true)

  await render(field(true))
  await click(trigger())
  expect(trigger().disabled).toBe(true)
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  expect(new FormData(host.querySelector('form')!).has('job')).toBe(false)
  expect(ref.current?.willValidate).toBe(false)
})

it('dismisses on an outside pointer without opening the native control', async () => {
  await render(<CustomSelect>{choices}</CustomSelect>)
  await click(trigger())
  await act(async () => {
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
  })
  expect(trigger().getAttribute('aria-expanded')).toBe('false')
  expect(document.activeElement).toBe(trigger())
})
