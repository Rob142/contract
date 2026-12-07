import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router'

import type { User } from '../api/auth'
import {
  useApplyAiDraft,
  useExtractBrief,
  useGenerateAiDraft,
  type AiDraft,
  type AiDraftItem,
  type AiEventKind,
} from '../api/dealEngine'
import { messageOf } from '../api/messages'
import { useProjects } from '../api/projects'
import { showToast } from '../lib/toast'

export function openAiManager(detail?: { projectId?: string; focusBrief?: boolean }) {
  window.dispatchEvent(new CustomEvent('fh:open-ai-manager', { detail }))
}

function MascotAvatar({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <line x1="32" y1="9" x2="32" y2="16" stroke="#99f6e4" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="8" r="3" fill="#fde047" />
      <rect x="13" y="16" width="38" height="33" rx="15" fill="#ffffff" />
      <rect x="18" y="25" width="12" height="10" rx="4" stroke="#0f766e" strokeWidth="2.3" fill="#f0fdfa" />
      <rect x="34" y="25" width="12" height="10" rx="4" stroke="#0f766e" strokeWidth="2.3" fill="#f0fdfa" />
      <line x1="30" y1="30" x2="34" y2="30" stroke="#0f766e" strokeWidth="2.3" />
      <circle cx="24" cy="30" r="2" fill="#181a19" />
      <circle cx="40" cy="30" r="2" fill="#181a19" />
      <path d="M27.5 39.5C29 41.8 35 41.8 36.5 39.5" stroke="#181a19" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

type ChatEntry =
  | { id: string; role: 'user' | 'assistant'; text: string }
  | { id: string; role: 'draft'; projectId: string; draft: AiDraft; appliedCount?: number }

const CLASS_LABELS: Record<string, string> = {
  action_task: '작업',
  in_scope_task: '수정 작업',
  scope_change_candidate: '추가 협의',
  out_of_scope_change: '추가 협의',
  open_question: '확인 질문',
  question: '확인 질문',
  status_report: '진행 보고',
  billing_note: '청구 안내',
  material_followup: '자료 요청',
  quote_clause: '견적 조건',
}

function pageContextLabel(pathname: string): string {
  if (pathname.startsWith('/projects/')) return '프로젝트 상세'
  if (pathname.startsWith('/projects')) return '프로젝트'
  if (pathname.startsWith('/contracts')) return '계약서'
  if (pathname.startsWith('/invoices') || pathname.startsWith('/settlement')) return '청구·정산'
  if (pathname.startsWith('/portfolio') || pathname.startsWith('/client-profile')) return '포트폴리오·프로필'
  if (pathname.startsWith('/client-requests')) return '받은 의뢰'
  return '대시보드'
}

function projectIdFromPath(pathname: string): string {
  const m = pathname.match(/^\/projects\/([^/]+)/)
  return m?.[1] ?? ''
}

/** 어느 프리랜서 화면에서나 우측 하단에 조용히 대기하는 AI 매니저 캐릭터 및 플로팅 채팅 팝업 */
export function AiManagerWidget({ user }: { user: User }) {
  const location = useLocation()
  const isClientMode = location.pathname === '/client' || location.pathname.startsWith('/client/')
  const routeProjectId = projectIdFromPath(location.pathname)

  const [open, setOpen] = useState(false)
  const [selectedProjectId, setSelectedProjectId] = useState('')
  const [inputText, setInputText] = useState('')
  const [attachedFile, setAttachedFile] = useState<File | null>(null)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [itemSelections, setItemSelections] = useState<Record<string, Record<string, boolean>>>({})
  const [entries, setEntries] = useState<ChatEntry[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: `안녕하세요 ${user.name}님. 요구서 파일(PDF·DOCX·TXT)이나 카톡·메일 내용을 올려주시면 할 일과 마감일을 뽑아 칸반과 달력에 정리해 드릴게요.`,
    },
  ])

  const bodyRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const projects = useProjects('active')
  const projectList = projects.data?.items ?? []
  const activeProjectId = routeProjectId || selectedProjectId || projectList[0]?.id || ''
  const activeProjectName = projectList.find((p) => p.id === activeProjectId)?.name

  const extractBrief = useExtractBrief(activeProjectId)
  const genDraft = useGenerateAiDraft(activeProjectId)
  const applyDraft = useApplyAiDraft(activeProjectId)
  const busy = extractBrief.isPending || genDraft.isPending

  useEffect(() => {
    if (open && bodyRef.current) {
      bodyRef.current.scrollTop = bodyRef.current.scrollHeight
    }
  }, [open, entries])

  useEffect(() => {
    const onOpenRequest = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string; focusBrief?: boolean } | undefined>).detail
      if (detail?.projectId) setSelectedProjectId(detail.projectId)
      setOpen(true)
      if (detail?.focusBrief) {
        window.setTimeout(() => fileRef.current?.click(), 120)
      }
    }
    window.addEventListener('fh:open-ai-manager', onOpenRequest)
    return () => window.removeEventListener('fh:open-ai-manager', onOpenRequest)
  }, [])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open])

  if (isClientMode) return null

  const pushEntry = (entry: ChatEntry) => setEntries((prev) => [...prev, entry])

  const initSelection = (draft: AiDraft) => {
    const map: Record<string, boolean> = {}
    for (const item of draft.items) {
      map[item.id] = Boolean(item.selected)
    }
    setItemSelections((prev) => ({ ...prev, [draft.id]: map }))
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmed = inputText.trim()
    if ((!trimmed && !attachedFile) || busy) return

    if (!activeProjectId) {
      pushEntry({ id: `u-${Date.now()}`, role: 'user', text: attachedFile ? `📎 ${attachedFile.name}` : trimmed })
      pushEntry({
        id: `a-${Date.now() + 1}`,
        role: 'assistant',
        text: '작업을 등록할 진행 중 프로젝트가 아직 없어요. 먼저 새 프로젝트를 하나 만든 뒤 다시 올려주세요.',
      })
      setInputText('')
      setAttachedFile(null)
      return
    }

    const userLabel = [attachedFile ? `📎 ${attachedFile.name}` : '', trimmed].filter(Boolean).join('\n')
    pushEntry({ id: `u-${Date.now()}`, role: 'user', text: userLabel })
    const fileToSend = attachedFile
    setInputText('')
    setAttachedFile(null)
    if (fileRef.current) fileRef.current.value = ''

    try {
      const draft = await extractBrief.mutateAsync({ file: fileToSend, sourceText: trimmed })
      initSelection(draft)
      pushEntry({ id: `d-${draft.id}`, role: 'draft', projectId: activeProjectId, draft })
    } catch (err) {
      pushEntry({ id: `e-${Date.now()}`, role: 'assistant', text: messageOf(err) })
    }
  }

  const handleQuickEvent = async (kind: AiEventKind, label: string) => {
    if (busy) return
    if (!activeProjectId) {
      pushEntry({ id: `a-${Date.now()}`, role: 'assistant', text: '먼저 진행 중인 프로젝트를 선택해 주세요.' })
      return
    }
    pushEntry({ id: `u-${Date.now()}`, role: 'user', text: label })
    try {
      const draft = await genDraft.mutateAsync({ event_kind: kind })
      initSelection(draft)
      pushEntry({ id: `d-${draft.id}`, role: 'draft', projectId: activeProjectId, draft })
    } catch (err) {
      pushEntry({ id: `e-${Date.now()}`, role: 'assistant', text: messageOf(err) })
    }
  }

  const handleApplyDraft = async (entryId: string, draft: AiDraft) => {
    const map = itemSelections[draft.id]
    const selectedIds = draft.items
      .filter((it) => (map ? Boolean(map[it.id]) : Boolean(it.selected)))
      .map((it) => it.id)
    if (draft.items.length > 0 && selectedIds.length === 0) return

    try {
      await applyDraft.mutateAsync({ draftId: draft.id, selected_item_ids: selectedIds })
      const datedCount = draft.items.filter((it) => selectedIds.includes(it.id) && Boolean(it.deadline)).length
      setEntries((prev) =>
        prev.map((ent) => (ent.id === entryId && ent.role === 'draft' ? { ...ent, appliedCount: selectedIds.length } : ent)),
      )
      const summaryMsg =
        datedCount > 0
          ? `선택한 ${selectedIds.length}건을 칸반에 등록하고, 마감일 ${datedCount}건을 달력에도 반영했어요.`
          : `선택한 ${selectedIds.length}건을 프로젝트에 반영했어요.`
      pushEntry({ id: `ok-${Date.now()}`, role: 'assistant', text: summaryMsg })
      showToast(summaryMsg, { link: `/projects/${activeProjectId}`, linkLabel: '칸반 보기 →' })
    } catch (err) {
      pushEntry({ id: `e-${Date.now()}`, role: 'assistant', text: messageOf(err) })
    }
  }

  const handleCopyDraft = (draft: AiDraft) => {
    const lines = [draft.summary, ...draft.items.map((it) => `- ${it.title}${it.deadline ? ` (${it.deadline})` : ''}: ${it.rationale}`)]
    void navigator.clipboard?.writeText(lines.join('\n')).then(() => {
      setCopiedId(draft.id)
      showToast('초안을 클립보드에 복사했어요.', { tone: 'info' })
      window.setTimeout(() => setCopiedId((cur) => (cur === draft.id ? null : cur)), 1800)
    })
  }

  const toggleItem = (draftId: string, item: AiDraftItem) => {
    setItemSelections((prev) => {
      const cur = prev[draftId] ?? {}
      const currentVal = item.id in cur ? cur[item.id] : Boolean(item.selected)
      return { ...prev, [draftId]: { ...cur, [item.id]: !currentVal } }
    })
  }

  return (
    <div className="ai-widget-wrap">
      {open && (
        <section className="ai-chat-popup" role="dialog" aria-label="AI 매니저">
          <header className="ai-chat-head">
            <div className="ai-chat-head-id">
              <span className="ai-chat-avatar">
                <MascotAvatar size={26} />
              </span>
              <div>
                <strong>AI 매니저</strong>
                <span className="ai-chat-sub">{pageContextLabel(location.pathname)}</span>
              </div>
            </div>
            <button type="button" className="icon-button" aria-label="AI 매니저 닫기" onClick={() => setOpen(false)}>
              ×
            </button>
          </header>

          {!routeProjectId && projectList.length > 0 && (
            <div className="ai-chat-context">
              <label htmlFor="ai-widget-project">대상 프로젝트</label>
              <select
                id="ai-widget-project"
                className="input"
                value={activeProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
              >
                {projectList.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {routeProjectId && activeProjectName && (
            <div className="ai-chat-context">
              <span className="muted small">연결된 프로젝트</span>
              <strong className="small">{activeProjectName}</strong>
            </div>
          )}

          <div className="ai-chat-body" ref={bodyRef}>
            {entries.map((entry) => {
              if (entry.role === 'draft') {
                const { draft } = entry
                const map = itemSelections[draft.id]
                const selectedCount = draft.items.filter((it) =>
                  map ? Boolean(map[it.id]) : Boolean(it.selected),
                ).length
                const isApplied = entry.appliedCount !== undefined || draft.status === 'applied'
                return (
                  <div key={entry.id} className="ai-msg ai-msg-ai">
                    <p style={{ margin: '0 0 8px' }}>{draft.summary}</p>
                    {draft.items.length > 0 && (
                      <div className="ai-extract-box">
                        {draft.items.map((it) => {
                          const checked = map ? Boolean(map[it.id]) : Boolean(it.selected)
                          return (
                            <label key={it.id} className="ai-extract-row">
                              <span className="ai-extract-left">
                                {!isApplied && (
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={() => toggleItem(draft.id, it)}
                                  />
                                )}
                                <span className="ai-extract-kind">{CLASS_LABELS[it.classification] ?? '항목'}</span>
                                <span className="ai-extract-title">{it.title}</span>
                              </span>
                              {it.deadline && it.deadline !== '미정' && (
                                <span className="ai-extract-date">{it.deadline}</span>
                              )}
                            </label>
                          )
                        })}
                        <div className="ai-extract-actions">
                          {isApplied ? (
                            <span className="ai-extract-done">
                              ✓ 반영 완료 ·{' '}
                              <Link to={`/projects/${entry.projectId}`} onClick={() => setOpen(false)}>
                                칸반 보기 →
                              </Link>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={applyDraft.isPending || selectedCount === 0}
                              onClick={() => void handleApplyDraft(entry.id, draft)}
                            >
                              {applyDraft.isPending ? '등록 중…' : `칸반·달력에 ${selectedCount}건 등록`}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => handleCopyDraft(draft)}
                          >
                            {copiedId === draft.id ? '복사됨' : '복사'}
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )
              }
              return (
                <div key={entry.id} className={entry.role === 'user' ? 'ai-msg ai-msg-me' : 'ai-msg ai-msg-ai'}>
                  {entry.text}
                </div>
              )
            })}

            {busy && (
              <div className="ai-msg ai-msg-ai muted small" role="status">
                내용을 정리하고 있어요…
              </div>
            )}

            <div className="ai-quick-chips">
              <button
                type="button"
                className="ai-chip"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                요구서 파일 올리기
              </button>
              <button
                type="button"
                className="ai-chip"
                disabled={busy}
                onClick={() => void handleQuickEvent('feedback_scope_triage', '피드백이 추가 요청인지 분류해 줘')}
              >
                피드백 범위 분류
              </button>
              <button
                type="button"
                className="ai-chip"
                disabled={busy}
                onClick={() => void handleQuickEvent('schedule_status_report', '진행 보고 초안 써 줘')}
              >
                진행 보고 초안
              </button>
            </div>
          </div>

          <form className="ai-chat-foot" onSubmit={(e) => void handleSubmit(e)}>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="sr-only"
              aria-label="요구서 파일 선택"
              onChange={(e) => setAttachedFile(e.target.files?.[0] ?? null)}
            />
            {attachedFile && (
              <div className="ai-attached-file">
                <span>{attachedFile.name}</span>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="첨부 파일 제거"
                  onClick={() => {
                    setAttachedFile(null)
                    if (fileRef.current) fileRef.current.value = ''
                  }}
                >
                  ×
                </button>
              </div>
            )}
            <div className="ai-chat-input-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                title="요구서 파일 첨부 (PDF·DOCX·TXT)"
                aria-label="요구서 파일 첨부"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                📎
              </button>
              <input
                className="input ai-chat-input"
                placeholder="요구서·카톡 내용을 붙여 넣거나 파일 첨부…"
                value={inputText}
                disabled={busy}
                onChange={(e) => setInputText(e.target.value)}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={busy || (!inputText.trim() && !attachedFile)}
              >
                전송
              </button>
            </div>
          </form>
        </section>
      )}

      <button
        type="button"
        className="ai-mascot-fab"
        aria-label={open ? 'AI 매니저 닫기' : 'AI 매니저 열기'}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="ai-mascot-tooltip" aria-hidden="true">
          AI 매니저
        </span>
        <MascotAvatar size={40} />
      </button>
    </div>
  )
}
