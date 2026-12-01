import type { InputHTMLAttributes, ReactNode } from 'react'

import { groupDigits, normalizeAmountDigits } from '../lib/format'
import { FieldShell } from './Field'

type AmountFieldProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type' | 'className'> & {
  label: string
  /** 숫자만 담긴 문자열 ("1000000"). 서버에도 문자열 그대로 보낸다 */
  value: string
  onChange: (digits: string) => void
  error?: string
  hint?: ReactNode
  fieldClassName?: string
}

/** 원 단위 금액 입력. 화면에는 쉼표를 넣어 보여주고 값은 숫자 문자열로 다룬다. */
export function AmountField({ id, label, value, onChange, error, hint, fieldClassName, ...rest }: AmountFieldProps) {
  return (
    <FieldShell id={id} label={label} error={error} hint={hint} className={fieldClassName}>
      {({ inputId, describedBy }) => (
        <div className="input-with-suffix">
          <input
            id={inputId}
            className="input"
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            aria-invalid={error ? true : undefined}
            aria-describedby={describedBy}
            value={value ? groupDigits(value) : ''}
            onChange={(e) => onChange(normalizeAmountDigits(e.target.value))}
            {...rest}
          />
          <span className="input-suffix" aria-hidden="true">
            원
          </span>
        </div>
      )}
    </FieldShell>
  )
}
