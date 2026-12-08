import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type Ref,
  type SelectHTMLAttributes,
} from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { cn } from '../../lib/utils'
import { CB_EXPO } from './corbel-charts'

export type CustomSelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'size'> & {
  size?: 'sm' | 'md' | 'pill' | number
  ref?: Ref<HTMLSelectElement>
  selectClassName?: string
  triggerClassName?: string
  menuClassName?: string
}

const triggerSizes = {
  sm: 'h-9 rounded-[14px] px-3 text-[12.5px] font-medium',
  md: 'min-h-12 rounded-[14px] px-3.5 text-base',
  pill: 'h-9 rounded-full px-3 text-[13px] font-medium',
}

const MENU_GAP = 4
const VIEWPORT_PADDING = 8
const MENU_MAX_HEIGHT = 256
const EMPTY_LABEL = '선택할 항목이 없어요'

function menuPlacement(button: HTMLButtonElement, menu?: HTMLDivElement | null) {
  const { left, top, bottom, width } = button.getBoundingClientRect()
  const viewport = button.ownerDocument.documentElement
  const below = viewport.clientHeight - bottom - MENU_GAP - VIEWPORT_PADDING
  const above = top - MENU_GAP - VIEWPORT_PADDING
  const desiredHeight = Math.min(menu ? menu.scrollHeight + 2 : MENU_MAX_HEIGHT, MENU_MAX_HEIGHT)
  const upward = below < desiredHeight && above > below
  const menuWidth = Math.max(width, Math.min(160, viewport.clientWidth - VIEWPORT_PADDING * 2))
  return {
    left: Math.max(VIEWPORT_PADDING, Math.min(left, viewport.clientWidth - menuWidth - VIEWPORT_PADDING)),
    top: upward ? undefined : bottom + MENU_GAP,
    bottom: upward ? viewport.clientHeight - top + MENU_GAP : undefined,
    width: menuWidth,
    maxHeight: Math.max(0, Math.min(MENU_MAX_HEIGHT, upward ? above : below)),
    transformOrigin: upward ? 'bottom center' : 'top center',
  }
}

function optionDisabled(option: HTMLOptionElement) {
  return option.disabled || Boolean(option.closest('optgroup[disabled]'))
}

function optionVisible(option: HTMLOptionElement) {
  return !option.hidden && !option.closest('optgroup[hidden]')
}

function optionText(option: HTMLOptionElement) {
  return option.label || option.text
}

export function CustomSelect({
  ref,
  size = 'md',
  className,
  selectClassName,
  triggerClassName,
  menuClassName,
  children,
  onChange,
  onClick,
  onFocus,
  id,
  disabled,
  multiple,
  required,
  tabIndex,
  'aria-label': ariaLabel,
  'aria-labelledby': ariaLabelledBy,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
  ...selectProps
}: CustomSelectProps) {
  const uid = useId()
  const selectId = id ?? uid
  const menuId = `${uid}-listbox`
  const optionId = (index: number) => `${menuId}-${index}`
  const selectRef = useRef<HTMLSelectElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [placement, setPlacement] = useState<ReturnType<typeof menuPlacement>>()
  const [selection, setSelection] = useState({ text: '', label: '', version: '' })
  const reduceMotion = useReducedMotion()
  const select = selectRef.current
  const expanded = open && !disabled
  const portalRoot = triggerRef.current?.closest('dialog[open]') ?? select?.ownerDocument.body

  const assignRef = useCallback((element: HTMLSelectElement | null) => {
    selectRef.current = element
    if (typeof ref === 'function') return ref(element)
    if (ref) ref.current = element
  }, [ref])

  const syncSelection = useCallback(() => {
    const field = selectRef.current
    if (!field) return
    const selected = Array.from(field.options).filter((option) => option.selected)
    const text = selected.map(optionText).join(', ')
    const label = Array.from(field.labels ?? [], (element) => {
      if (!element.contains(field)) return element.textContent?.trim()
      const copy = element.cloneNode(true) as HTMLLabelElement
      copy.querySelectorAll('select, button').forEach((control) => control.remove())
      return copy.textContent?.trim()
    }).filter(Boolean).join(' ')
    // React updates option nodes during commit. Refresh an open menu after those changes.
    const version = expanded ? field.innerHTML + selected.map((option) => option.index).join(',') : ''
    setSelection((previous) =>
      previous.text === text && previous.label === label && previous.version === version
        ? previous : { text, label, version },
    )
  }, [expanded])

  useLayoutEffect(syncSelection)

  useEffect(() => {
    const field = selectRef.current
    if (!field) return
    const reset = (event: Event) => {
      if (event.target === field.form) queueMicrotask(syncSelection)
    }
    field.ownerDocument.addEventListener('reset', reset, true)
    return () => field.ownerDocument.removeEventListener('reset', reset, true)
  }, [syncSelection])

  useLayoutEffect(() => {
    const trigger = triggerRef.current
    if (!expanded || !trigger) return
    const view = trigger.ownerDocument.defaultView
    const update = () => setPlacement(menuPlacement(trigger, menuRef.current))
    update()
    view?.addEventListener('resize', update)
    view?.addEventListener('scroll', update, true)
    const observer = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(update)
    observer?.observe(trigger)
    if (menuRef.current) observer?.observe(menuRef.current)
    return () => {
      observer?.disconnect()
      view?.removeEventListener('resize', update)
      view?.removeEventListener('scroll', update, true)
    }
  }, [expanded])

  useEffect(() => {
    const trigger = triggerRef.current
    if (!expanded || !trigger) return
    const dismiss = (event: PointerEvent) => {
      const target = event.target as Node
      if (trigger.contains(target) || menuRef.current?.contains(target)) return
      setOpen(false)
      trigger.focus({ preventScroll: true })
    }
    trigger.ownerDocument.addEventListener('pointerdown', dismiss, true)
    return () => trigger.ownerDocument.removeEventListener('pointerdown', dismiss, true)
  }, [expanded])

  useLayoutEffect(() => {
    const menu = menuRef.current
    const option = menu?.querySelector<HTMLElement>('[data-active="true"]')
    if (!expanded || !menu || !option) return
    const menuRect = menu.getBoundingClientRect()
    const optionRect = option.getBoundingClientRect()
    if (optionRect.top < menuRect.top) menu.scrollTop += optionRect.top - menuRect.top
    if (optionRect.bottom > menuRect.bottom) menu.scrollTop += optionRect.bottom - menuRect.bottom
  }, [active, expanded])

  function enabledOptions() {
    return Array.from(selectRef.current?.options ?? []).filter((option) => optionVisible(option) && !optionDisabled(option))
  }

  function openMenu(fromEnd = false) {
    const field = selectRef.current
    const trigger = triggerRef.current
    if (!field || !trigger || field.matches(':disabled')) return
    const options = enabledOptions()
    const startingOption = options.find((option) => option.selected) ?? (fromEnd ? options.at(-1) : options[0])
    setActive(startingOption?.index ?? -1)
    setPlacement(menuPlacement(trigger))
    setOpen(true)
  }

  function choose(index: number) {
    const field = selectRef.current
    const option = field?.options[index]
    if (!field || !option || optionDisabled(option) || field.matches(':disabled')) return

    if (multiple) {
      option.selected = !option.selected
    } else {
      setOpen(false)
      if (option.selected && !option.hasAttribute('data-select-action')) return
      const valueSetter = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set
      valueSetter?.call(field, option.value)
      // The value setter selects the first match when options have the same value.
      if (field.selectedIndex !== index) field.selectedIndex = index
    }
    field.dispatchEvent(new Event('change', { bubbles: true }))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event
    if (key === 'Tab') {
      setOpen(false)
      return
    }
    if (key === 'Escape' && !expanded) return
    if (!['Escape', 'ArrowDown', 'ArrowUp', 'Home', 'End', 'Enter', ' '].includes(key)) return
    if (!expanded && (key === 'Home' || key === 'End')) return

    event.preventDefault()
    if (key === 'Escape') {
      event.stopPropagation()
      setOpen(false)
      triggerRef.current?.focus({ preventScroll: true })
    } else if (!expanded) {
      openMenu(key === 'ArrowUp')
    } else if (key === 'Enter' || key === ' ') {
      choose(active)
    } else {
      const options = enabledOptions()
      const current = options.findIndex((option) => option.index === active)
      const next = key === 'Home' ? 0 : key === 'End' ? options.length - 1
        : key === 'ArrowDown' ? Math.min(current + 1, options.length - 1)
          : current < 0 ? options.length - 1 : Math.max(current - 1, 0)
      setActive(options[next]?.index ?? -1)
    }
  }

  const renderOption = (option: HTMLOptionElement) => {
    if (option.hidden) return null
    const unavailable = optionDisabled(option)
    return (
      <div
        key={option.index}
        id={optionId(option.index)}
        role="option"
        aria-selected={option.selected}
        aria-disabled={unavailable || undefined}
        data-active={active === option.index}
        className={cn(
          'flex min-h-8 cursor-pointer items-center justify-between gap-3 rounded-xl px-3 py-1.5 text-[13px] leading-snug break-words',
          option.selected && 'bg-[var(--cb-surface-2)] font-semibold',
          !unavailable && 'hover:bg-[var(--cb-well)] data-[active=true]:bg-[var(--cb-well)]',
          unavailable && 'cursor-not-allowed opacity-45',
          option.hasAttribute('data-select-action') &&
            option.index > 0 &&
            'mt-1 border-0 border-t border-solid border-[var(--cb-line-2)] pt-2 font-medium',
        )}
        onMouseDown={(event) => event.preventDefault()}
        onPointerMove={() => { if (!unavailable) setActive(option.index) }}
        onClick={() => choose(option.index)}
      >
        <span className="min-w-0">{optionText(option)}</span>
        {option.selected && <Check size={14} className="shrink-0" aria-hidden="true" />}
      </div>
    )
  }

  return (
    <span data-shadcn="" className={cn('relative block min-w-0', className)}>
      <select
        {...selectProps}
        ref={assignRef}
        id={selectId}
        className={cn('sr-only pointer-events-none', selectClassName)}
        tabIndex={-1}
        aria-hidden="true"
        aria-label={ariaLabel}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        disabled={disabled}
        multiple={multiple}
        required={required}
        size={typeof size === 'number' ? size : undefined}
        onFocus={(event) => {
          onFocus?.(event)
          triggerRef.current?.focus({ preventScroll: true })
        }}
        onClick={(event) => {
          onClick?.(event)
          event.preventDefault()
          triggerRef.current?.focus({ preventScroll: true })
        }}
        onChange={(event) => {
          syncSelection()
          onChange?.(event)
        }}
      >
        {children}
      </select>
      <button
        ref={triggerRef}
        type="button"
        role="combobox"
        aria-label={ariaLabel ?? (selection.label || undefined)}
        aria-labelledby={ariaLabelledBy}
        aria-describedby={ariaDescribedBy}
        aria-invalid={ariaInvalid}
        aria-required={required || undefined}
        aria-expanded={expanded}
        aria-haspopup="listbox"
        aria-controls={expanded ? menuId : undefined}
        aria-activedescendant={expanded && active >= 0 ? optionId(active) : undefined}
        disabled={disabled}
        tabIndex={tabIndex}
        className={cn(
          'flex w-full min-w-0 cursor-pointer items-center justify-between gap-2 border border-[var(--cb-line-2)] bg-[var(--cb-glass-3)] text-left text-[var(--cb-text)] transition-colors hover:border-[var(--cb-text)] focus-visible:border-[var(--cb-text)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cb-text)] disabled:cursor-not-allowed disabled:opacity-50',
          triggerSizes[typeof size === 'number' ? 'md' : size],
          triggerClassName,
        )}
        onClick={() => expanded ? setOpen(false) : openMenu()}
        onKeyDown={handleKeyDown}
        onBlur={(event) => { if (event.relatedTarget) setOpen(false) }}
      >
        <span className="min-w-0 truncate">{selection.text || (select?.options.length ? '' : EMPTY_LABEL)}</span>
        <motion.span
          aria-hidden="true"
          className="shrink-0 text-[var(--cb-muted)]"
          initial={false}
          animate={{ rotate: expanded ? 180 : 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.2, ease: CB_EXPO }}
        >
          <ChevronDown size={16} />
        </motion.span>
      </button>
      {portalRoot && createPortal(
        <AnimatePresence>
          {expanded && select && placement && (
            <motion.div
              key={menuId}
              ref={menuRef}
              id={menuId}
              role="listbox"
              aria-label={ariaLabel ?? (selection.label || selection.text || EMPTY_LABEL)}
              aria-labelledby={ariaLabelledBy}
              aria-multiselectable={multiple || undefined}
              style={placement}
              className={cn(
                'fixed z-[120] max-h-64 overflow-y-auto overscroll-contain rounded-2xl border border-solid border-[var(--cb-line-2)] bg-[var(--cb-glass-3,var(--color-surface,#fff))] p-1 text-[var(--cb-text)] shadow-[0_12px_32px_rgba(0,0,0,0.14)] backdrop-blur-md',
                menuClassName,
              )}
              initial={reduceMotion ? false : { opacity: 0, scale: 0.97, y: -4 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={reduceMotion ? undefined : { opacity: 0, scale: 0.97, y: -4, pointerEvents: 'none' }}
              transition={{ duration: reduceMotion ? 0 : 0.2, ease: CB_EXPO }}
            >
              {Array.from(select.children, (item, index) => {
                if (item instanceof HTMLOptGroupElement && !item.hidden) {
                  return (
                    <div key={index} role="group" aria-label={item.label}>
                      <div aria-hidden="true" className="px-3 pt-2 pb-1 text-xs font-medium text-[var(--cb-muted)]">{item.label}</div>
                      {Array.from(item.children, (option) => option instanceof HTMLOptionElement && renderOption(option))}
                    </div>
                  )
                }
                return item instanceof HTMLOptionElement && renderOption(item)
              })}
              {!select.options.length && <div className="px-3 py-2 text-[13px] text-[var(--cb-muted)]">{EMPTY_LABEL}</div>}
            </motion.div>
          )}
        </AnimatePresence>,
        portalRoot,
      )}
    </span>
  )
}
