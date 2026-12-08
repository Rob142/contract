import { useRef, useState, type FormEvent, type FormEventHandler, type ReactNode } from 'react'
import { Paperclip } from 'lucide-react'
import { NativeSelect } from './ui/native-select'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError } from '../api/client'
import { actionQueueKey } from '../api/clientService'

const DOMAIN_ERROR_TEXT: Record<string, string> = {
  provider_job_type_required:
    '전문가의 기본 업무 종류가 설정되지 않아 프로젝트를 만들지 못했습니다. 견적은 아직 수락되지 않았습니다.',
  quote_superseded: '새 견적 버전이 있습니다. 최신 견적을 다시 확인해 주세요.',
  quote_recheck_required: '견적 준비 상태가 변경되었습니다. 최신 조건을 다시 확인한 뒤 수락해 주세요.',
  provider_job_type_changed: '현재 기본 업무 종류가 달라졌습니다. 페이지를 새로 불러와 현재 값을 확인해 주세요.',
}

export function ErrorNotice({ error }: { error: unknown }) {
  if (!error) return null
  const text =
    error instanceof ApiError
      ? error.code in DOMAIN_ERROR_TEXT
        ? DOMAIN_ERROR_TEXT[error.code]
        : error.status === 404
          ? '찾을 수 없거나 접근 권한이 없습니다.'
          : error.status === 422
            ? '입력 내용을 확인하세요. 필수 항목·금액·날짜·공개 동의를 확인해 주세요.'
            : error.message
      : error instanceof Error
        ? error.message
        : '요청을 처리하지 못했습니다. 다시 시도해 주세요.'
  return (
    <p className="alert alert-error" role="alert">
      {text}
    </p>
  )
}
export function ActionForm({
  title,
  children,
  onSubmit,
  onChange,
  label = '저장',
  className = '',
  showTitle = true,
  submitDisabled = false,
  successLabel = '처리되었습니다.',
}: {
  title: string
  children: ReactNode
  onSubmit: (data: FormData) => Promise<unknown>
  onChange?: FormEventHandler<HTMLFormElement>
  label?: string
  className?: string
  showTitle?: boolean
  submitDisabled?: boolean
  successLabel?: string
}) {
  const submitting = useRef(false)
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const qc = useQueryClient()
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (submitting.current || submitDisabled) return
    const data = new FormData(e.currentTarget)
    submitting.current = true
    setPending(true)
    setError(null)
    setSaved(false)
    try {
      await onSubmit(data)
      await Promise.all([
        qc.invalidateQueries({ queryKey: actionQueueKey }),
        qc.invalidateQueries({ queryKey: ['client-service'] }),
        qc.invalidateQueries({ queryKey: ['projects'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['sharing'] }),
      ])
      setSaved(true)
    } catch (err) {
      setError(err)
    } finally {
      submitting.current = false
      setPending(false)
    }
  }
  return (
    <form className={`cs-form ${className}`} aria-label={title} aria-busy={pending} onChange={onChange} onSubmit={(e) => void submit(e)}>
      {showTitle && <h3>{title}</h3>}
      {children}
      <ErrorNotice error={error} />
      <div className="cs-actions">
        <button className="btn btn-primary" disabled={pending || submitDisabled} type="submit">
          {pending ? '처리 중…' : label}
        </button>
        {saved && successLabel && <span role="status">{successLabel}</span>}
      </div>
    </form>
  )
}

export function ReferenceFilesInput({ selection }: { selection?: { files: File[]; onChange: (files: File[]) => void } }) {
  const input = useRef<HTMLInputElement>(null)
  const [localFiles, setLocalFiles] = useState<File[]>([])
  const files = selection?.files ?? localFiles
  const setFiles = selection?.onChange ?? setLocalFiles
  return (
    <div className="grid gap-1.5">
      <label className="fh-btn-motion inline-flex w-fit cursor-pointer items-center gap-2 rounded-full border border-[var(--cb-line)] px-3 py-2 text-sm font-medium focus-within:outline-2 focus-within:outline-offset-2">
        <Paperclip size={16} aria-hidden="true" /> 파일 첨부
        <input
          ref={input}
          type="file"
          name="reference_files"
          multiple
          className="sr-only"
          aria-label="참고 파일 첨부"
          onChange={(event) => {
            const chosen = Array.from(event.currentTarget.files ?? [])
            if (selection) event.currentTarget.value = ''
            setFiles(chosen)
          }}
        />
      </label>
      <span className="text-xs text-[var(--cb-muted)]">사진·PDF·문서 등 최대 10개</span>
      {files.length > 0 && (
        <>
          <ul className="grid gap-1 text-sm">{files.map((file, index) => <li key={`${file.name}-${index}`}>{file.name}</li>)}</ul>
          <button type="button" className="btn btn-secondary btn-sm justify-self-start" onClick={() => {
            if (input.current) input.current.value = ''
            setFiles([])
          }}>
            선택 비우기
          </button>
        </>
      )}
    </div>
  )
}
export function Input({
  label,
  name,
  value = '',
  type = 'text',
  required = false,
  hint = '',
  placeholder,
  min,
  max,
}: {
  label: string
  name: string
  value?: string | number
  type?: string
  required?: boolean
  hint?: string
  placeholder?: string
  min?: string
  max?: string
}) {
  return (
    <label className="cs-field">
      <span>
        {label}
        {required && ' *'}
      </span>
      <input
        name={name}
        type={type}
        defaultValue={value}
        placeholder={placeholder}
        required={required}
        min={min}
        max={max}
        maxLength={type === 'text' ? 300 : undefined}
        className="input"
      />
      {hint && <small>{hint}</small>}
    </label>
  )
}
export function Area({
  label,
  name,
  value = '',
  required = false,
}: {
  label: string
  name: string
  value?: string
  required?: boolean
}) {
  return (
    <label className="cs-field">
      <span>
        {label}
        {required && ' *'}
      </span>
      <textarea className="input" name={name} defaultValue={value} required={required} maxLength={5000} rows={3} />
    </label>
  )
}
export function Select({
  label,
  name,
  options,
  value,
  required = false,
}: {
  label: string
  name: string
  options: [string, string][]
  value?: string
  required?: boolean
}) {
  return (
    <label className="cs-field">
      <span>
        {label}
        {required && ' *'}
      </span>
      <NativeSelect name={name} defaultValue={value} required={required}>
        {options.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </NativeSelect>
    </label>
  )
}
export function Check({
  label,
  name,
  checked = false,
  value,
}: {
  label: string
  name: string
  checked?: boolean
  value?: string
}) {
  return (
    <label className="checkbox">
      <input type="checkbox" name={name} value={value} defaultChecked={checked} />
      {label}
    </label>
  )
}
export const str = (data: FormData, key: string) => String(data.get(key) ?? '').trim()
export const roles: [string, string][] = [
  ['owner', '소유자'],
  ['admin', '관리자'],
  ['member', '멤버'],
  ['viewer', '열람자'],
]
export const money = (value: string | null | undefined) =>
  value == null ? '견적 협의' : `${Number(value).toLocaleString('ko-KR')}원`
export const STATES: Record<string, string> = {
  draft: '작성 중',
  sent: '의뢰 전송',
  negotiating: '협의 중',
  quoted: '견적 제안',
  contracted: '계약 확정',
  pending: '검수 대기',
  approved: '승인',
  changes: '수정 요청',
  comment: '의견',
  seen: '확인',
  todo: '할 일',
  doing: '진행 중',
  done: '완료',
  active: '진행 중',
  completed: '완료',
  archived: '보관',
}
export function State({ value }: { value: string }) {
  return <span className={`cs-state cs-state-${value}`}>{STATES[value] ?? value}</span>
}
