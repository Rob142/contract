import {
  useEffect,
  useId,
  useRef,
  useState,
  type ChangeEvent,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'
import { NativeSelect } from './ui/native-select'
import { normalizeDateInput } from '../lib/dateInput'

export interface FieldShellProps {
  id?: string
  label: string
  error?: string
  hint?: ReactNode
  className?: string
  children: (ids: { inputId: string; describedBy: string | undefined }) => ReactNode
}

export function FieldShell({ id, label, error, hint, className, children }: FieldShellProps) {
  const autoId = useId()
  const inputId = id ?? autoId
  const messageId = `${inputId}-message`
  return (
    <div className={['field', className].filter(Boolean).join(' ')}>
      <label className="field-label" htmlFor={inputId}>
        {label}
      </label>
      {children({ inputId, describedBy: error || hint ? messageId : undefined })}
      {error ? (
        <span id={messageId} className="field-error" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span id={messageId} className="field-hint">
          {hint}
        </span>
      ) : null}
    </div>
  )
}

type TextFieldProps = InputHTMLAttributes<HTMLInputElement> & {
  label: string
  error?: string
  hint?: ReactNode
  fieldClassName?: string
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/
const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토']

function todayIsoLocal() {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

function EditorialDateInput({
  inputId,
  describedBy,
  error,
  value,
  onChange,
  min,
  max,
  disabled,
  readOnly,
}: {
  inputId: string
  describedBy: string | undefined
  error?: string
  value: string
  onChange?: InputHTMLAttributes<HTMLInputElement>['onChange']
  min?: string | number
  max?: string | number
  disabled?: boolean
  readOnly?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [mode, setMode] = useState<'day' | 'month' | 'year'>('day')
  const wrapRef = useRef<HTMLDivElement>(null)
  const today = todayIsoLocal()
  const base = ISO_DATE.test(value) ? value : today
  const [viewYear, setViewYear] = useState(() => Number(base.slice(0, 4)))
  const [viewMonth, setViewMonth] = useState(() => Number(base.slice(5, 7)) - 1)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [open])

  const emit = (next: string) => {
    if (!onChange) return
    onChange({ target: { value: next }, currentTarget: { value: next } } as ChangeEvent<HTMLInputElement>)
  }

  const openPicker = () => {
    if (disabled || readOnly) return
    const ref = ISO_DATE.test(value) ? value : today
    setViewYear(Number(ref.slice(0, 4)))
    setViewMonth(Number(ref.slice(5, 7)) - 1)
    setMode('day')
    setOpen((v) => !v)
  }

  const firstDay = new Date(viewYear, viewMonth, 1).getDay()
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate()
  const cells: (number | null)[] = [
    ...Array.from({ length: firstDay }, () => null),
    ...Array.from({ length: daysInMonth }, (_, i) => i + 1),
  ]

  const minStr = typeof min === 'string' ? min : undefined
  const maxStr = typeof max === 'string' ? max : undefined

  const moveMonth = (delta: number) => {
    const d = new Date(viewYear, viewMonth + delta, 1)
    setViewYear(d.getFullYear())
    setViewMonth(d.getMonth())
  }

  return (
    <div className="dp-wrap" ref={wrapRef}>
      <div className="dp-input-row">
        <input
          id={inputId}
          type="text"
          inputMode="numeric"
          className="input dp-text"
          placeholder="YYYY-MM-DD"
          maxLength={10}
          value={value}
          disabled={disabled}
          readOnly={readOnly}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          onChange={(e) => {
            const raw = e.target.value.replace(/[^\d-]/g, '').slice(0, 10)
            emit(normalizeDateInput(raw))
          }}
        />
        <button
          type="button"
          className="dp-trigger"
          aria-label="달력 열기"
          disabled={disabled || readOnly}
          onClick={openPicker}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
            <rect x="3" y="4" width="18" height="18" rx="2" />
            <line x1="16" y1="2" x2="16" y2="6" />
            <line x1="8" y1="2" x2="8" y2="6" />
            <line x1="3" y1="10" x2="21" y2="10" />
          </svg>
        </button>
      </div>
      {open && (
        <div className="dp-popover" role="dialog" aria-label="날짜 선택">
          <div className="dp-head">
            <button
              type="button"
              className="dp-nav"
              onClick={() => {
                if (mode === 'day') moveMonth(-1)
                else if (mode === 'month') setViewYear((y) => y - 1)
                else setViewYear((y) => y - 12)
              }}
              aria-label="이전"
            >
              ‹
            </button>
            <button
              type="button"
              className="dp-title-btn"
              onClick={() => setMode((m) => (m === 'day' ? 'month' : m === 'month' ? 'year' : 'day'))}
              title={mode === 'day' ? '월 선택으로 전환' : mode === 'month' ? '연도 선택으로 전환' : '일 선택으로 돌아가기'}
            >
              {mode === 'day'
                ? `${viewYear}년 ${viewMonth + 1}월`
                : mode === 'month'
                  ? `${viewYear}년`
                  : `${Math.floor(viewYear / 12) * 12} – ${Math.floor(viewYear / 12) * 12 + 11}`}
            </button>
            <button
              type="button"
              className="dp-nav"
              onClick={() => {
                if (mode === 'day') moveMonth(1)
                else if (mode === 'month') setViewYear((y) => y + 1)
                else setViewYear((y) => y + 12)
              }}
              aria-label="다음"
            >
              ›
            </button>
          </div>

          {mode === 'day' && (
            <>
              <div className="dp-weekdays">
                {WEEKDAYS.map((w) => (
                  <span key={w}>{w}</span>
                ))}
              </div>
              <div className="dp-grid">
                {cells.map((day, idx) => {
                  if (day === null) return <span key={`e-${idx}`} />
                  const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`
                  const outOfRange = Boolean((minStr && iso < minStr) || (maxStr && iso > maxStr))
                  const selected = iso === value
                  const isToday = iso === today
                  return (
                    <button
                      key={iso}
                      type="button"
                      disabled={outOfRange}
                      className={`dp-day${selected ? ' is-selected' : ''}${isToday ? ' is-today' : ''}`}
                      onClick={() => {
                        emit(iso)
                        setOpen(false)
                      }}
                    >
                      {day}
                    </button>
                  )
                })}
              </div>
            </>
          )}

          {mode === 'month' && (
            <div className="dp-grid-3">
              {Array.from({ length: 12 }, (_, m) => (
                <button
                  key={m}
                  type="button"
                  className={`dp-cell${m === viewMonth ? ' is-selected' : ''}`}
                  onClick={() => {
                    setViewMonth(m)
                    setMode('day')
                  }}
                >
                  {m + 1}월
                </button>
              ))}
            </div>
          )}

          {mode === 'year' && (
            <div className="dp-grid-3">
              {Array.from({ length: 12 }, (_, i) => {
                const y = Math.floor(viewYear / 12) * 12 + i
                return (
                  <button
                    key={y}
                    type="button"
                    className={`dp-cell${y === viewYear ? ' is-selected' : ''}`}
                    onClick={() => {
                      setViewYear(y)
                      setMode('month')
                    }}
                  >
                    {y}년
                  </button>
                )
              })}
            </div>
          )}

          <div className="dp-foot">
            <button
              type="button"
              className="link-button small"
              onClick={() => {
                emit(today)
                setOpen(false)
              }}
            >
              오늘
            </button>
            <button
              type="button"
              className="link-button small"
              onClick={() => {
                emit('')
                setOpen(false)
              }}
            >
              지우기
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function TextField({ id, label, error, hint, fieldClassName, ...input }: TextFieldProps) {
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={fieldClassName}>
      {({ inputId, describedBy }) =>
        input.type === 'date' ? (
          <EditorialDateInput
            inputId={inputId}
            describedBy={describedBy}
            error={error}
            value={typeof input.value === 'string' ? input.value : ''}
            onChange={input.onChange}
            min={input.min}
            max={input.max}
            disabled={input.disabled}
            readOnly={input.readOnly}
          />
        ) : (
          <input
            id={inputId}
            className="input"
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            {...input}
          />
        )
      }
    </FieldShell>
  )
}

type SelectFieldProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  options: { value: string; label: string }[]
  error?: string
  hint?: ReactNode
  fieldClassName?: string
}

export function SelectField({ id, label, options, error, hint, fieldClassName, ...select }: SelectFieldProps) {
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={fieldClassName}>
      {({ inputId, describedBy }) => (
        <NativeSelect
          id={inputId}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...select}
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </NativeSelect>
      )}
    </FieldShell>
  )
}
