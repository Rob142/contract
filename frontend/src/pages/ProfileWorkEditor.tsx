import { useEffect, useId, useRef, useState, type FormEvent, type ReactElement } from 'react'
import { Plus } from 'lucide-react'
import type { Work } from '../api/clientService'
import { ActionForm, Area, Check, Input, str } from '../components/ClientServiceUI'

export function publicWorkUrl(value: string | null | undefined) {
  if (!value || !/^https?:\/\//i.test(value) || value.length > 2083) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch {
    return null
  }
}

class WorkFieldError extends Error {
  constructor(readonly field: keyof Work, message: string) {
    super(message)
  }
}

export function validateExternalWork(work: Work) {
  const fields = [
    { field: 'title', label: '작업명', max: 100, required: true },
    { field: 'description', label: '작업 설명', max: 2000, required: true },
    { field: 'contribution', label: '맡은 범위', max: 1000, required: true },
    { field: 'client_name', label: '고객 이름', max: 100, required: false },
    { field: 'feedback', label: '고객 피드백', max: 1000, required: false },
  ] as const
  for (const { field, label, max, required } of fields) {
    const text = work[field]?.trim() ?? ''
    if (required && !text) throw new WorkFieldError(field, `${label} 항목을 입력해 주세요.`)
    if (Array.from(text).length > max) throw new WorkFieldError(field, `${label} 항목은 ${max}자까지 입력할 수 있어요.`)
  }
  for (const { field, label, required } of [
    { field: 'url', label: '작업 주소', required: true },
    { field: 'image_url', label: '이미지 주소', required: false },
  ] as const) {
    const value = work[field]
    if (!value && !required) continue
    if (!publicWorkUrl(value)) {
      throw new WorkFieldError(field, `${label}를 확인해 주세요. http 또는 https로 시작해야 해요.`)
    }
  }
  if (!work.assets_consent) throw new WorkFieldError('assets_consent', '작업물 공개 권한을 확인해 주세요.')
  if (work.client_name && !work.client_name_consent) throw new WorkFieldError('client_name_consent', '고객 이름 공개 동의를 확인해 주세요.')
  if (work.feedback && !work.feedback_consent) throw new WorkFieldError('feedback_consent', '피드백 공개 동의를 확인해 주세요.')
}

function readWork(data: FormData): Work {
  return {
    title: str(data, 'title'),
    description: str(data, 'description'),
    contribution: str(data, 'contribution'),
    url: str(data, 'url'),
    image_url: str(data, 'image_url') || null,
    client_name: str(data, 'client_name'),
    feedback: str(data, 'feedback'),
    assets_consent: data.has('assets_consent'),
    client_name_consent: data.has('client_name_consent'),
    feedback_consent: data.has('feedback_consent'),
  }
}

export function ProfileWorkEditor({
  portfolio,
  onChange,
  onDirtyChange,
  locked,
  addId,
}: {
  portfolio: Work[]
  onChange: (works: Work[]) => void
  onDirtyChange: (dirty: boolean) => void
  locked: boolean
  addId: string
}) {
  const [editor, setEditor] = useState<number | 'new' | null>(null)
  const [dirty, setDirty] = useState(false)
  const [fieldError, setFieldError] = useState<WorkFieldError | null>(null)
  const errorId = useId()
  const formRegion = useRef<HTMLDivElement>(null)
  const addButton = useRef<HTMLButtonElement>(null)
  const editTrigger = useRef<HTMLButtonElement | null>(null)
  const work = typeof editor === 'number' ? portfolio[editor] : undefined

  useEffect(() => {
    if (editor !== null) formRegion.current?.querySelector<HTMLInputElement>('input[name="title"]')?.focus()
  }, [editor])

  useEffect(() => {
    if (!fieldError) return
    const field = formRegion.current?.querySelector<HTMLInputElement | HTMLTextAreaElement>(`[name="${fieldError.field}"]`)
    if (!field) return
    field.setAttribute('aria-invalid', 'true')
    field.setAttribute('aria-describedby', errorId)
    field.focus()
    return () => {
      field.removeAttribute('aria-invalid')
      field.removeAttribute('aria-describedby')
    }
  }, [fieldError, errorId])

  function validateForm(event: FormEvent<HTMLDivElement>) {
    if (locked || !(event.target instanceof HTMLFormElement)) return
    try {
      validateExternalWork(readWork(new FormData(event.target)))
    } catch (error) {
      if (!(error instanceof WorkFieldError)) throw error
      event.preventDefault()
      event.stopPropagation()
      setFieldError(error)
    }
  }

  function showField(control: ReactElement<{ name: string }>) {
    return (
      <>
        {control}
        {fieldError?.field === control.props.name && <p className="field-error" id={errorId} role="alert">{fieldError.message}</p>}
      </>
    )
  }

  function openEditor(next: number | 'new', trigger: HTMLButtonElement) {
    editTrigger.current = trigger
    if (next !== editor) setFieldError(null)
    setEditor(next)
  }

  function closeEditor() {
    setEditor(null)
    setDirty(false)
    setFieldError(null)
    onDirtyChange(false)
    const trigger = editTrigger.current
    if (trigger?.isConnected) trigger.focus()
    else addButton.current?.focus()
  }

  return (
    <div className="profile-fields">
      {portfolio.length === 0 && <p className="profile-muted">추가한 외부 작업이 없어요.</p>}
      {portfolio.length > 0 && (
        <ul className="profile-list">
          {portfolio.map((item, index) => (
            <li key={index}>
              <div>
                <strong>{item.title}</strong>
                <small>{item.assets_consent ? '외부 작업' : '공개 권한 확인 필요'}</small>
              </div>
              <button type="button" className="profile-button" disabled={locked || (dirty && editor !== index)}
                aria-label={`${item.title} 작업 수정`}
                onClick={(event) => openEditor(index, event.currentTarget)}>
                작업 수정
              </button>
              <button type="button" className="profile-button" disabled={locked || (dirty && editor !== index)}
                aria-label={`${item.title} 프로필에서 제거`}
                onClick={() => {
                  if (editor === index) closeEditor()
                  else if (typeof editor === 'number' && editor > index) setEditor(editor - 1)
                  onChange(portfolio.filter((_, position) => position !== index))
                  addButton.current?.focus()
                }}>프로필에서 제거</button>
            </li>
          ))}
        </ul>
      )}
      <button ref={addButton} id={addId} type="button" className="profile-button profile-start"
        disabled={locked || (dirty && editor !== 'new') || (portfolio.length >= 20 && editor !== 'new')}
        onClick={(event) => openEditor('new', event.currentTarget)}>
        <Plus size={15} aria-hidden="true" /> 작업 추가
      </button>
      {portfolio.length >= 20 && <p className="profile-muted">외부 작업은 최대 20개까지 추가할 수 있어요.</p>}
      {editor !== null && (
        <div className="profile-item-editor" ref={formRegion} onSubmitCapture={validateForm}>
          <ActionForm
            key={editor}
            title={work ? '작업 수정' : '작업 추가'}
            label={work ? '목록에 수정 반영' : '목록에 추가'}
            className="profile-fields"
            successLabel=""
            submitDisabled={locked}
            onChange={() => { setFieldError(null); setDirty(true); onDirtyChange(true) }}
            onSubmit={async (data) => {
              const item = readWork(data)
              if (editor === 'new' && portfolio.length >= 20) throw new Error('외부 작업은 최대 20개까지 추가할 수 있어요.')
              onChange(editor === 'new' ? [...portfolio, item] : portfolio.map((existing, index) => index === editor ? item : existing))
              closeEditor()
            }}
          >
            <fieldset disabled={locked} className="profile-fields">
              {showField(<Input label="작업명" name="title" value={work?.title} required />)}
              {showField(<Area label="작업 목적·결과물 설명" name="description" value={work?.description} required />)}
              {showField(<Area label="본인이 맡은 범위" name="contribution" value={work?.contribution} required />)}
              {showField(<Input label="공개 작업 URL" name="url" value={work?.url} type="url" required />)}
              {showField(<Input label="공개 이미지 URL (선택)" name="image_url" value={work?.image_url ?? undefined} type="url" />)}
              {showField(<Input label="고객 이름 (선택)" name="client_name" value={work?.client_name} />)}
              {showField(<Area label="고객 피드백 (선택)" name="feedback" value={work?.feedback} />)}
              {showField(<Check label="작업물 공개 권한을 확인했습니다 (필수)" name="assets_consent" checked={work?.assets_consent} />)}
              {showField(<Check label="고객 이름 공개 허락을 받았습니다 (이름 입력 시 필수)" name="client_name_consent" checked={work?.client_name_consent} />)}
              {showField(<Check label="피드백 공개 허락을 받았습니다 (피드백 입력 시 필수)" name="feedback_consent" checked={work?.feedback_consent} />)}
              <button type="button" className="profile-button profile-start" onClick={closeEditor}>취소</button>
            </fieldset>
          </ActionForm>
        </div>
      )}
    </div>
  )
}
