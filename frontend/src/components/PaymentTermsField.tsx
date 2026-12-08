import { useState } from 'react'
import { TextField } from './Field'

const PRESETS = [
  '계약 체결 후 선금 50% · 검수 완료 후 잔금 50%',
  '계약 체결 후 선금 30% · 중간 검수 후 중도금 40% · 최종 검수 후 잔금 30%',
  '착수 전 전액 지급',
  '최종 검수 완료 후 전액 지급',
]

export function PaymentTermsField({ id, value, onChange, error, maxLength = 200 }: { id?: string; value: string; onChange: (value: string) => void; error?: string; maxLength?: number }) {
  const [mode, setMode] = useState('custom')
  return (
    <fieldset className="consent-group">
      <legend>지급 조건</legend>
      <div className="payment-presets">
        <label className="checkbox"><input type="radio" name="payment-mode" checked={mode === 'custom'} onChange={() => setMode('custom')} />직접 입력</label>
        {PRESETS.map((preset) => <label className="checkbox" key={preset}>
          <input type="radio" name="payment-mode" checked={mode === preset} onChange={() => { setMode(preset); onChange(preset) }} />{preset}
        </label>)}
      </div>
      <TextField id={id} label="실제 계약의 지급 조건" value={value} maxLength={maxLength} error={error} onChange={(e) => { setMode('custom'); onChange(e.target.value) }} hint="계약서 내용과 일치하는지 확인해 주세요." />
    </fieldset>
  )
}
