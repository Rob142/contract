import { useEffect, useRef, useState, type FormEvent, type SetStateAction } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '../api/client'
import { useMe } from '../api/auth'
import { cs, useCS } from '../api/clientService'
import { messageOf } from '../api/messages'
import type { Draft, DraftBoard, PinInput } from '../api/sharing'
import { PinnedImage, type PinMark } from './PinnedImage'
import { LoadError } from './ui'

type DraftPin = PinInput & { key: string }
const newKey = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`

function usePinDraft(key: string) {
  const [pins, setPins] = useState<DraftPin[]>(() => {
    try {
      const saved: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
      if (!Array.isArray(saved)) return []
      return saved.slice(0, 20).filter((pin): pin is DraftPin =>
        typeof pin === 'object' && pin !== null && typeof pin.key === 'string' &&
        typeof pin.body === 'string' && typeof pin.x === 'number' && pin.x >= 0 && pin.x <= 100 &&
        typeof pin.y === 'number' && pin.y >= 0 && pin.y <= 100,
      )
    } catch {
      return []
    }
  })
  useEffect(() => {
    try {
      if (pins.length) localStorage.setItem(key, JSON.stringify(pins))
      else localStorage.removeItem(key)
    } catch {
      // Browser storage is optional; submitting the request still works.
    }
  }, [key, pins])
  return [pins, setPins] as const
}

function DraftCard({ projectId, userId, draft, choiceId, canApprove, refresh }: {
  projectId: string
  userId: string
  draft: Draft
  choiceId: string | null
  canApprove: boolean
  refresh: () => Promise<unknown>
}) {
  const [pins, setPins] = usePinDraft(`fh-client-draft:${userId}:${projectId}:${draft.id}`)
  const keyStorage = `fh-client-draft:${userId}:${projectId}:${draft.id}:submit`
  const [submitKey, setSubmitKey] = useState(() => {
    try { return localStorage.getItem(keyStorage) ?? newKey() } catch { return newKey() }
  })
  const writing = useRef(false)
  const updatePins = (next: SetStateAction<DraftPin[]>) => {
    if (writing.current) return
    setPins(next)
    setSubmitKey(newKey())
  }
  useEffect(() => {
    try {
      if (pins.length) localStorage.setItem(keyStorage, submitKey)
      else localStorage.removeItem(keyStorage)
    } catch {
      // The request still works if browser storage is unavailable.
    }
  }, [keyStorage, pins.length, submitKey])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [notice, setNotice] = useState('')
  const [confirmChoice, setConfirmChoice] = useState(false)
  const [active, setActive] = useState<string | null>(null)
  const marks: PinMark[] = [
    ...draft.pins.map((pin) => ({ key: pin.id, number: pin.number, x: pin.x, y: pin.y, label: pin.body, resolved: Boolean(pin.resolved_at) })),
    ...pins.map((pin, index) => ({ key: pin.key, number: draft.pins.length + index + 1, x: pin.x, y: pin.y, label: pin.body, pending: true })),
  ]
  const addPin = (x: number, y: number) => {
    if (writing.current || !canApprove || pins.length >= 20) return
    const key = newKey()
    updatePins((current) => [...current, { key, x, y, body: '' }])
    setActive(key)
    setNotice('')
  }
  const send = async (event: FormEvent) => {
    event.preventDefault()
    if (!canApprove || !pins.length || pins.some((pin) => !pin.body.trim()) || writing.current) return
    writing.current = true
    setBusy(true)
    setError(null)
    try {
      await api('POST', `/client-service/projects/${projectId}/drafts/${draft.id}/pins`, {
        pins: pins.map(({ x, y, body }) => ({ x, y, body: body.trim() })),
      }, { headers: { 'Idempotency-Key': submitKey } })
      setPins([])
      setSubmitKey(newKey())
      await refresh()
      setNotice('핀 의견을 수정 요청 1회로 제출했습니다.')
    } catch (cause) {
      setError(cause)
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  const choose = async () => {
    if (!canApprove || writing.current) return
    if (!confirmChoice) return setConfirmChoice(true)
    writing.current = true
    setBusy(true)
    setError(null)
    try {
      await cs('POST', `/projects/${projectId}/drafts/${draft.id}/choose`, {})
      await refresh()
      setConfirmChoice(false)
      setNotice('시안을 선택했습니다.')
    } catch (cause) {
      setError(cause)
    } finally {
      writing.current = false
      setBusy(false)
    }
  }
  return <div className="draft-card">
    {draft.is_image ? <PinnedImage
      src={`/api/v1/client-service/projects/${projectId}/attachments/${draft.id}/file?preview=true`}
      alt={draft.title}
      pins={marks}
      onPick={canApprove && !busy ? addPin : undefined}
      activeKey={active}
      onSelect={setActive}
    /> : <p className="field-hint">이미지 파일에서 핀 의견을 사용할 수 있습니다.</p>}
    <div className="draft-meta"><strong>{draft.title}</strong>{choiceId === draft.id && <span className="badge badge-green">선택한 시안</span>}</div>
    {!!draft.pins.length && <ol className="pin-list">{draft.pins.map((pin) => <li key={pin.id}>
      <span><strong>{pin.number}.</strong> {pin.body}</span><span className="muted small">{pin.resolved_at ? '반영 완료' : '확인 중'}</span>
    </li>)}</ol>}
    {canApprove && choiceId !== draft.id && <div className="draft-actions">
      <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => void choose()}>{confirmChoice ? '이 시안으로 선택 확정' : '이 시안 선택'}</button>
    </div>}
    {canApprove && draft.is_image && !!pins.length && <form onSubmit={(event) => void send(event)} className="stack-sm">
      <p className="field-hint">최대 20개의 핀을 한 번에 수정 요청 1회로 보낼 수 있습니다.</p>
      <ol className="pin-list">{pins.map((pin, index) => <li key={pin.key}>
        <div className="inline-add">
          <strong>{draft.pins.length + index + 1}.</strong>
          <input className="input" aria-label={`${index + 1}번 핀 의견`} value={pin.body} disabled={busy} maxLength={300} onFocus={() => setActive(pin.key)} onChange={(event) => updatePins((current) => current.map((item) => item.key === pin.key ? { ...item, body: event.target.value } : item))} />
          <button type="button" className="btn btn-secondary btn-sm" disabled={busy} onClick={() => updatePins((current) => current.filter((item) => item.key !== pin.key))}>삭제</button>
        </div>
      </li>)}</ol>
      <button type="submit" className="btn btn-primary btn-sm" disabled={busy || pins.some((pin) => !pin.body.trim())}>{pins.length}개를 수정 요청 1회로 제출</button>
    </form>}
    {notice && <p role="status" className="field-hint">{notice}</p>}
    {error != null && <p role="alert" className="field-error">{messageOf(error)}</p>}
  </div>
}

export function ClientDraftBoard({ projectId, canApprove }: { projectId: string; canApprove: boolean }) {
  const me = useMe()
  const board = useCS<DraftBoard>(`/projects/${projectId}/drafts`)
  const qc = useQueryClient()
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['client-service', `/projects/${projectId}/drafts`] })
    await qc.invalidateQueries({ queryKey: ['client-service', `/projects/${projectId}`] })
    await qc.invalidateQueries({ queryKey: ['client-service', '/inbox'] })
  }
  if (board.isPending) return <p role="status">시안 보드를 불러오는 중…</p>
  if (board.error) return <LoadError error={board.error} onRetry={() => void board.refetch()} />
  if (me.error) return <LoadError error={me.error} onRetry={() => void me.refetch()} />
  if (!me.data) return <p role="status">시안 보드를 불러오는 중…</p>
  if (!board.data?.drafts.length) return null
  const userId = me.data.id
  return <section className="cs-card" aria-label="시안 선택과 핀 검수">
    <h3>시안 선택·핀 검수</h3>
    <p className="cs-note">승인자는 시안을 선택하거나 이미지에 핀을 꽂아 수정 요청을 보낼 수 있습니다.</p>
    <div className="cs-grid">{board.data.drafts.map((draft) => <DraftCard key={draft.id} projectId={projectId} userId={userId} draft={draft} choiceId={board.data?.choice?.attachment_id ?? null} canApprove={canApprove} refresh={refresh} />)}</div>
    {board.data.choice && <p className="field-hint">최근 선택: {board.data.choice.draft_title} · {board.data.choice.chooser_name}</p>}
  </section>
}
