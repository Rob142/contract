import { Paperclip, Send, Upload, X } from 'lucide-react'
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type DragEvent, type FormEvent } from 'react'
import { Link, useLocation } from 'react-router'

import { CustomSelect } from '@/components/ui/custom-select'
import { getSessionRevision, useSessionRevision, type User } from '../api/auth'
import {
  useAiChat,
  useAiCredits,
  useAiDrafts,
  useApplyAiDraft,
  useApplyProjectDraft,
  useCreateProjectDraft,
  useExtractBrief,
  useGenerateAiDraft,
  useUpdateAiSettings,
  type AiChatExecutedAction,
  type AiChatLink,
  type AiDraft,
  type AiDraftItem,
  type AiEventKind,
  type AiProjectDraft,
  type AiProjectDraftApplyIn,
} from '../api/dealEngine'
import { messageOf, UNSUPPORTED_FILE_TYPE_MESSAGE } from '../api/messages'
import { useProject, useProjects } from '../api/projects'
import { copyTextToClipboard } from '../lib/clipboard'
import { showToast } from '../lib/toast'

export function openAiManager(detail?: { projectId?: string; focusBrief?: boolean }) {
  window.dispatchEvent(new CustomEvent('fh:open-ai-manager', { detail }))
}

function MascotAvatar({ size = 38 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <line x1="32" y1="9" x2="32" y2="16" stroke="#c8c8c3" strokeWidth="3" strokeLinecap="round" />
      <circle cx="32" cy="8" r="3" fill="#ededeb" />
      <rect x="13" y="16" width="38" height="33" rx="15" fill="#ffffff" />
      <rect x="18" y="25" width="12" height="10" rx="4" stroke="#121212" strokeWidth="2.3" fill="#efefed" />
      <rect x="34" y="25" width="12" height="10" rx="4" stroke="#121212" strokeWidth="2.3" fill="#efefed" />
      <line x1="30" y1="30" x2="34" y2="30" stroke="#121212" strokeWidth="2.3" />
      <circle cx="24" cy="30" r="2" fill="#121212" />
      <circle cx="40" cy="30" r="2" fill="#121212" />
      <path d="M27.5 39.5C29 41.8 35 41.8 36.5 39.5" stroke="#121212" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  )
}

type ComposerState = { text: string; file: File | null; preferBrief: boolean }
const emptyComposer: ComposerState = { text: '', file: null, preferBrief: false }
const CHAT_MAX_LENGTH = 2000
const MAX_BRIEF_BYTES = 10 * 1024 * 1024
const AMOUNT_ERROR = '숫자만 원 단위로 입력해 주세요 (예: 2,500,000)'

type ChatEntry =
  | { id: string; role: 'user'; text: string; inHistory?: true }
  | {
      id: string
      role: 'assistant'
      text: string
      links?: AiChatLink[]
      actions?: AiChatExecutedAction[]
      meta?: string
      inHistory?: true
    }
  | { id: string; role: 'draft'; projectId: string; projectName: string; draft: AiDraft; applied?: boolean }
  | {
      id: string
      role: 'project_draft'
      draft: AiProjectDraft
      applied?: { projectId: string; projectName: string; href: string }
    }

// Keep these patterns in sync with backend/app/services/ai_assist.py.
const PROJECT_CREATION_REQUEST = new RegExp([
  '(?:^|(?<=[.!?？:：]))',
  String.raw`(?![^.!?？\n]*(?<!\S)(?:어떻게|왜|(?:어떤|무슨)\s*방법으로)(?=\s|$))`,
  String.raw`(?:(?!\.\s)[^:：!?？\n]){0,150}?\s*프로젝트(?:를)?\s*(?:새로\s*)?`,
  String.raw`(?:(?:만들어|(?:생성|추가|등록)\s*해)(?:\s*(?:줘요?|주세요|주십시오|줄래요?|주실래요))?`,
  String.raw`|만들자|(?:생성|추가|등록)\s*(?:하자|하세요))`,
  String.raw`(?=[^\S\n]*(?:[.!]+(?![.!?？])|$))`,
].join(''), 'm')

const BRIEF_SUBJECT = /할\s*일|작업|요구서|카톡|기획서|초안/
const BRIEF_EXTRACTION_REQUEST = /(?:정리|추출|분류)(?=\s*(?:해|하|좀|부탁|[.!]|$))|뽑아|리스트(?=\s*(?:로|만들|[.!]|$))|만들어\s*(?:줘|주)/
const BRIEF_QUESTION = /[?？]$|(?:^|\s)(?:어떻게|왜|(?:어떤|무슨)\s*방법으로|가능(?:해요?|할까요?|한가요))(?=\s|[.!?,？]|$)/

function looksLikeBriefInput(text: string, activeProjectId: string) {
  const trimmed = text.trim()
  const nonEmptyLines = trimmed.split(/\r?\n/).filter((line) => line.trim().length > 0)
  return nonEmptyLines.length >= 3 ||
    (!activeProjectId && PROJECT_CREATION_REQUEST.test(trimmed)) ||
    (!BRIEF_QUESTION.test(trimmed) && BRIEF_SUBJECT.test(trimmed) && BRIEF_EXTRACTION_REQUEST.test(trimmed))
}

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

function projectIdFromPath(pathname: string): string {
  const m = pathname.match(/^\/projects\/([^/]+)/)
  return m?.[1] ?? ''
}

const CHAT_PROMPTS = [
  '이번 달 미수금 얼마야?',
  '내일 오후 3시 미팅 일정 추가해 줘',
  '이번 주 마감 일정 알려줘',
]

function draftRegistrationCounts(draft: AiDraft, items: AiDraftItem[]) {
  const tasks = items.filter((item) =>
    ['in_scope_task', 'action_task', 'quote_clause', 'scope_change_candidate'].includes(item.classification),
  )
  const dates = tasks.filter((item) =>
    Boolean(item.deadline && item.deadline !== '미정') &&
    (item.classification === 'in_scope_task' ||
      (item.classification === 'action_task' && draft.event_kind !== 'meeting_notes_summary')),
  )
  const messageCount = items.filter((item) =>
    ['status_report', 'question', 'open_question', 'material_followup'].includes(item.classification),
  ).length
  const postsToConversation = draft.event_kind === 'schedule_status_report' ||
    (tasks.length === 0 && messageCount > 0)
  return { taskCount: tasks.length, datedCount: dates.length, messageCount, postsToConversation }
}

function ProjectDraftCard({ entry, isPending, onApply, onNavigate }: {
  entry: Extract<ChatEntry, { role: 'project_draft' }>
  isPending: boolean
  onApply: (body: AiProjectDraftApplyIn) => Promise<void>
  onNavigate: () => void
}) {
  const { draft, applied } = entry
  const [name, setName] = useState(draft.project_name)
  const [clientName, setClientName] = useState(draft.client_name)
  const [dueDate, setDueDate] = useState(draft.due_date ?? '')
  const [amount, setAmount] = useState(draft.contract_amount && draft.contract_amount !== '0' ? draft.contract_amount : '')
  const [selectedIds, setSelectedIds] = useState(() => new Set(draft.tasks.filter((task) => task.selected).map((task) => task.id)))
  const [error, setError] = useState('')
  const amountErrorId = useId()
  const trimmedAmount = amount.trim()
  const amountDigits = trimmedAmount.replace(/원$/, '').replace(/[,\s]/g, '')
  const amountInvalid = trimmedAmount !== '' && !/^\d{1,14}$/.test(amountDigits)
  const selected = draft.tasks.filter((task) => selectedIds.has(task.id))
  const datedCount = selected.filter((task) => task.deadline).length

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!name.trim() || amountInvalid || isPending) return
    setError('')
    try {
      await onApply({
        name: name.trim(),
        client_name: clientName.trim() || null,
        job_type: draft.job_type,
        due_date: dueDate || null,
        contract_amount: amountDigits || '0',
        tasks: selected.map((task) => ({ title: task.title, due_date: task.deadline ?? null, memo: task.rationale || null })),
      })
    } catch (err) {
      setError(messageOf(err))
    }
  }

  return (
    <div className="ai-msg ai-msg-ai ai-project-draft" data-draft-entry={entry.id}>
      <strong>새 프로젝트 초안</strong>
      <p>{draft.summary}</p>
      {applied ? (
        <span className="ai-extract-done">
          생성 완료 · <Link to={applied.href} onClick={onNavigate}>작업 보드 보기</Link>
        </span>
      ) : (
        <form className="ai-project-draft-form" onSubmit={(event) => void submit(event)}>
          <label className="ai-project-draft-row">
            <span>프로젝트명</span>
            <input className="input" aria-label="프로젝트명" value={name} onChange={(e) => setName(e.target.value)} required maxLength={100} disabled={isPending} />
          </label>
          <label className="ai-project-draft-row">
            <span>거래처</span>
            <input className="input" aria-label="거래처" value={clientName} onChange={(e) => setClientName(e.target.value)}
              placeholder={`비워두면 '${name.trim() || '프로젝트명'} 클라이언트'`} maxLength={100} disabled={isPending} />
          </label>
          <label className="ai-project-draft-row">
            <span>최종 마감</span>
            <input className="input" aria-label="최종 마감" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={isPending} />
          </label>
          <label className="ai-project-draft-row">
            <span>계약 금액</span>
            <input className="input" aria-label="계약 금액" inputMode="numeric" placeholder="원" value={amount}
              aria-invalid={amountInvalid} aria-describedby={amountInvalid ? amountErrorId : undefined}
              onChange={(e) => setAmount(e.target.value)} disabled={isPending} />
          </label>
          {amountInvalid && <p id={amountErrorId} className="field-error" role="alert">{AMOUNT_ERROR}</p>}
          {draft.tasks.length > 0 && (
            <div className="ai-project-draft-tasks">
              {draft.tasks.map((task) => (
                <label key={task.id} className="ai-extract-row">
                  <span className="ai-extract-left">
                    <input
                      type="checkbox"
                      checked={selectedIds.has(task.id)}
                      disabled={isPending}
                      onChange={(event) => {
                        const { checked } = event.target
                        setSelectedIds((current) => {
                          const next = new Set(current)
                          if (checked) next.add(task.id)
                          else next.delete(task.id)
                          return next
                        })
                      }}
                    />
                    <span className="ai-extract-kind">{CLASS_LABELS[task.classification]}</span>
                    <span className="ai-extract-title">{task.title}</span>
                  </span>
                  {task.deadline && <time className="ai-extract-date" dateTime={task.deadline}>{task.deadline}</time>}
                </label>
              ))}
            </div>
          )}
          <div className="muted small" aria-live="polite">
            작업 보드 {selected.length}건 · 달력 마감일 {datedCount}건
          </div>
          {error && <p className="ai-project-draft-error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary btn-sm" disabled={!name.trim() || amountInvalid || isPending}>
            {isPending ? '만드는 중…' : selected.length ? `프로젝트 만들고 작업 ${selected.length}건 등록` : '프로젝트 만들기'}
          </button>
        </form>
      )}
      {draft.credits_used > 0 && <div className="ai-msg-meta">{draft.credits_used}크레딧 사용</div>}
    </div>
  )
}

/** 어느 프리랜서 화면에서나 우측 하단에 조용히 대기하는 AI 매니저 캐릭터 및 플로팅 채팅 팝업 */
export function AiManagerWidget(props: { user: User; defaultOpen?: boolean }) {
  const revision = useSessionRevision()
  return <SessionAiManagerWidget key={`${props.user.id}:${revision}`} {...props} />
}

function SessionAiManagerWidget({ user, defaultOpen = false }: { user: User; defaultOpen?: boolean }) {
  const location = useLocation()
  const isClientMode = location.pathname === '/client' || location.pathname.startsWith('/client/')
    || (location.pathname === '/plans' && Boolean(new URLSearchParams(location.search).get('workspace')))
  const routeProjectId = projectIdFromPath(location.pathname)

  const [open, setOpen] = useState(defaultOpen)
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(null)
  const [composer, setComposer] = useState(emptyComposer)
  const [copiedId, setCopiedId] = useState<string | null>(null)
  const [itemSelections, setItemSelections] = useState<Record<string, Record<string, boolean>>>({})
  const [entries, setEntries] = useState<{ scope: string; entry: ChatEntry }[]>([])
  const [pendingMessage, setPendingMessage] = useState<string | null>(null)
  const [isDraggingFile, setIsDraggingFile] = useState(false)

  const bodyRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const inputRef = useRef<HTMLTextAreaElement>(null)
  const headerRef = useRef<HTMLElement>(null)
  const launcherRef = useRef<HTMLButtonElement>(null)
  const dragDepthRef = useRef(0)
  const entryIdRef = useRef(1)
  const applyingDraftRef = useRef(false)
  const applyingProjectRef = useRef(false)
  const nextEntryId = () => String(entryIdRef.current++)

  const projects = useProjects('active')
  const credits = useAiCredits(!isClientMode)
  const projectList = projects.data?.items ?? []
  const normalizedSelectedId = selectedProjectId && projects.data !== undefined && !projects.isFetching
    && !projectList.some((p) => p.id === selectedProjectId)
    ? null
    : selectedProjectId
  const activeProjectId = routeProjectId || (normalizedSelectedId ?? projectList[0]?.id ?? '')
  const resolvedIntent = composer.file !== null || composer.preferBrief || looksLikeBriefInput(composer.text, activeProjectId)
    ? 'brief'
    : 'chat'
  const questionTooLong = resolvedIntent === 'chat' && Array.from(composer.text.trim()).length > CHAT_MAX_LENGTH
  const listedProjectName = projectList.find((p) => p.id === activeProjectId)?.name
  const activeProject = useProject(activeProjectId, Boolean(activeProjectId && open && !isClientMode))
  const activeProjectName = listedProjectName ?? activeProject.data?.name

  const aiDrafts = useAiDrafts(activeProjectId, Boolean(activeProjectId && open && !isClientMode))
  const updateAiSettings = useUpdateAiSettings(activeProjectId)
  const aiChat = useAiChat()
  const extractBrief = useExtractBrief(activeProjectId)
  const genDraft = useGenerateAiDraft(activeProjectId)
  const applyDraft = useApplyAiDraft(activeProjectId)
  const createProjectDraft = useCreateProjectDraft()
  const applyProjectDraft = useApplyProjectDraft()
  const busy = aiChat.isPending || extractBrief.isPending || genDraft.isPending ||
    applyDraft.isPending || createProjectDraft.isPending || applyProjectDraft.isPending
  const visibleEntries = entries.filter(({ scope, entry }) =>
    scope === activeProjectId || entry.role === 'draft' || entry.role === 'project_draft',
  )
  const lastEntry = visibleEntries.at(-1)?.entry

  const creditBalance = credits.data?.balance
  const hasServerAi = Boolean(credits.data?.has_server_ai)
  const canUsePaidAi = hasServerAi && (creditBalance ?? 0) > 0
  // 프로젝트 AI 분석 동의가 꺼져 있으면 서버가 기본 정리(무료)로만 답한다
  const projectAiBlocked = Boolean(activeProjectId) && aiDrafts.data?.ai_external_enabled === false
  const willUsePaidAi = canUsePaidAi && !projectAiBlocked
  const costs = credits.data?.costs
  const expectedCost = resolvedIntent === 'chat' ? costs?.ai_chat ?? 1
    : activeProjectId ? costs?.extract_brief ?? 2 : costs?.project_draft ?? 2
  const showAiConsent = canUsePaidAi && projectAiBlocked
  const briefCreditNote = willUsePaidAi ? ' · 2크레딧' : ''
  const isRuleOnly = credits.data !== undefined && (!hasServerAi || (creditBalance ?? 0) <= 0)
  const isLowCredit = creditBalance !== undefined && creditBalance <= 5

  useLayoutEffect(() => {
    const body = bodyRef.current
    if (!open || !body) return
    const card = lastEntry?.role === 'project_draft' || lastEntry?.role === 'draft'
      ? body.querySelector(`[data-draft-entry="${lastEntry.id}"]`)
      : null
    body.scrollTop = card
      ? Math.max(0, body.scrollTop + card.getBoundingClientRect().top - body.getBoundingClientRect().top - 10)
      : body.scrollHeight
  }, [open, lastEntry, activeProjectId, busy, pendingMessage, isClientMode])

  useEffect(() => {
    const onOpenRequest = (ev: Event) => {
      const detail = (ev as CustomEvent<{ projectId?: string; focusBrief?: boolean } | undefined>).detail
      if (detail?.projectId) setSelectedProjectId(detail.projectId)
      if (detail?.focusBrief) setComposer((prev) => ({ ...prev, preferBrief: true }))
      setOpen(true)
    }
    window.addEventListener('fh:open-ai-manager', onOpenRequest)
    return () => window.removeEventListener('fh:open-ai-manager', onOpenRequest)
  }, [])

  const resetFileDrag = useCallback(() => {
    dragDepthRef.current = 0
    setIsDraggingFile(false)
  }, [])

  const closeWidget = useCallback(() => {
    setOpen(false)
    setComposer((prev) => prev.preferBrief ? { ...prev, preferBrief: false } : prev)
    resetFileDrag()
    launcherRef.current?.focus()
  }, [resetFileDrag])

  useEffect(() => {
    if (!open || isClientMode) return
    headerRef.current?.focus()
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented && !e.isComposing && e.keyCode !== 229) closeWidget()
    }
    document.addEventListener('keydown', onKey)
    window.addEventListener('dragend', resetFileDrag)
    window.addEventListener('drop', resetFileDrag)
    return () => {
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('dragend', resetFileDrag)
      window.removeEventListener('drop', resetFileDrag)
      resetFileDrag()
    }
  }, [open, isClientMode, closeWidget, resetFileDrag])

  if (isClientMode) return null

  const pushEntries = (...next: ChatEntry[]) =>
    setEntries((prev) => [...prev, ...next.map((entry) => ({ scope: activeProjectId, entry }))])

  const handleDragEnter = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    dragDepthRef.current += 1
    setIsDraggingFile(true)
  }

  const handleDragOver = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    event.dataTransfer.dropEffect = busy ? 'none' : 'copy'
  }

  const handleDragLeave = (event: DragEvent<HTMLElement>) => {
    if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
      resetFileDrag()
      return
    }
    if (dragDepthRef.current === 0) return
    dragDepthRef.current -= 1
    if (dragDepthRef.current === 0) setIsDraggingFile(false)
  }

  const attachBriefFile = (file: File | undefined) => {
    if (fileRef.current) fileRef.current.value = ''
    if (!file || busy) return
    if (!/\.(pdf|docx|txt|md)$/i.test(file.name)) {
      showToast(UNSUPPORTED_FILE_TYPE_MESSAGE, { tone: 'warning' })
      return
    }
    if (file.size > MAX_BRIEF_BYTES) {
      showToast('요구서 파일은 10MB 이하로 올려 주세요.', { tone: 'warning' })
      return
    }
    if (!activeProjectId && projects.data !== undefined) setSelectedProjectId('')
    setComposer((prev) => ({ ...prev, file }))
    inputRef.current?.focus()
  }

  const handleFileDrop = (event: DragEvent<HTMLElement>) => {
    if (!event.dataTransfer?.types.includes('Files')) return
    event.preventDefault()
    resetFileDrag()
    attachBriefFile(event.dataTransfer?.files[0])
  }

  const initSelection = (draft: AiDraft) => {
    const map: Record<string, boolean> = {}
    for (const item of draft.items) {
      map[item.id] = Boolean(item.selected)
    }
    setItemSelections((prev) => ({ ...prev, [draft.id]: map }))
  }

  const sendChatQuestion = async (question: string, fromInput = false) => {
    const trimmed = question.trim()
    if (!trimmed || Array.from(trimmed).length > CHAT_MAX_LENGTH || busy) return
    const revision = getSessionRevision()
    const history = entries
      .filter(({ scope }) => scope === activeProjectId)
      .map(({ entry }) => entry)
      .filter((entry): entry is Extract<ChatEntry, { role: 'user' | 'assistant' }> =>
        (entry.role === 'user' || entry.role === 'assistant') && entry.inHistory === true)
      .slice(-6)
      .map((entry) => ({ role: entry.role, content: Array.from(entry.text).slice(0, CHAT_MAX_LENGTH).join('') }))

    setPendingMessage(trimmed)
    try {
      const res = await aiChat.mutateAsync({
        message: trimmed,
        project_id: activeProjectId || null,
        history,
      })
      if (revision !== getSessionRevision()) return
      if (fromInput) setComposer(emptyComposer)
      const meta = res.credits_used > 0 ? `${res.credits_used}크레딧 사용` : undefined
      pushEntries({ id: nextEntryId(), role: 'user', text: trimmed, inHistory: true }, {
        id: nextEntryId(),
        role: 'assistant',
        text: res.reply,
        links: res.links,
        actions: res.executed_actions,
        meta,
        inHistory: res.reply.trim() ? true : undefined,
      })
      const firstAction = res.executed_actions?.find((action) => action.created === true)
      if (firstAction) {
        const verb =
          firstAction.type === 'create_calendar_event' ? '달력에 일정을 등록했어요' : '작업 보드에 할 일을 등록했어요'
        showToast(`${verb}: ${firstAction.title}`, {
          link: firstAction.href,
          linkLabel: firstAction.type === 'create_calendar_event' ? '달력 보기' : '작업 보드 보기',
        })
      }
    } catch (err) {
      if (revision === getSessionRevision()) {
        pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
      }
    } finally {
      if (revision === getSessionRevision()) {
        setPendingMessage(null)
      }
    }
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    const trimmed = composer.text.trim()
    const draftFile = composer.file
    if ((!trimmed && !draftFile) || busy || questionTooLong) return

    if (resolvedIntent === 'chat') {
      await sendChatQuestion(trimmed, true)
      return
    }

    const userLabel = [draftFile ? `파일: ${draftFile.name}` : '', trimmed].filter(Boolean).join('\n')
    const fileInput = fileRef.current
    const revision = getSessionRevision()
    if (!activeProjectId) {
      try {
        const draft = await createProjectDraft.mutateAsync({ file: draftFile, sourceText: trimmed })
        if (revision !== getSessionRevision()) return
        setComposer(emptyComposer)
        if (fileInput) fileInput.value = ''
        pushEntries(
          { id: nextEntryId(), role: 'user', text: userLabel },
          { id: nextEntryId(), role: 'project_draft', draft },
        )
      } catch (err) {
        if (revision === getSessionRevision()) {
          pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
        }
      }
      return
    }
    if (!activeProjectName) {
      pushEntries({ id: nextEntryId(), role: 'assistant', text: '프로젝트 이름을 확인하지 못했어요. 잠시 후 다시 보내 주세요.' })
      void activeProject.refetch()
      return
    }

    try {
      const draft = await extractBrief.mutateAsync({ projectId: activeProjectId, file: draftFile, sourceText: trimmed })
      if (revision !== getSessionRevision()) return
      setComposer(emptyComposer)
      if (fileInput) fileInput.value = ''
      initSelection(draft)
      pushEntries(
        { id: nextEntryId(), role: 'user', text: userLabel },
        { id: nextEntryId(), role: 'draft', projectId: activeProjectId, projectName: activeProjectName, draft },
      )
    } catch (err) {
      if (revision === getSessionRevision()) {
        pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
      }
    }
  }

  const handleQuickEvent = async (kind: AiEventKind, label: string) => {
    if (busy) return
    if (!activeProjectId) {
      pushEntries({
        id: nextEntryId(),
        role: 'assistant',
        text: '먼저 진행 중인 프로젝트를 만들어 주세요.',
        links: [{ label: '새 프로젝트 만들기', href: '/projects' }],
      })
      return
    }
    if (!activeProjectName) {
      pushEntries({ id: nextEntryId(), role: 'assistant', text: '프로젝트 이름을 확인하지 못했어요. 잠시 후 다시 보내 주세요.' })
      void activeProject.refetch()
      return
    }
    pushEntries({ id: nextEntryId(), role: 'user', text: label })
    try {
      const draft = await genDraft.mutateAsync({ projectId: activeProjectId, event_kind: kind })
      initSelection(draft)
      pushEntries({ id: nextEntryId(), role: 'draft', projectId: activeProjectId, projectName: activeProjectName, draft })
    } catch (err) {
      pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
    }
  }

  const extractLinkedContract = async () => {
    if (busy || !activeProject.data?.contract_id || !activeProjectName) return
    pushEntries({ id: nextEntryId(), role: 'user', text: '연결된 계약서에서 작업 가져오기' })
    try {
      const draft = await extractBrief.mutateAsync({ projectId: activeProjectId, fromContract: true })
      initSelection(draft)
      pushEntries({ id: nextEntryId(), role: 'draft', projectId: activeProjectId, projectName: activeProjectName, draft })
    } catch (err) {
      pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
    }
  }

  const handleApplyDraft = async (entry: Extract<ChatEntry, { role: 'draft' }>, selected: AiDraftItem[]) => {
    if (selected.length === 0 || applyingDraftRef.current) return
    const { draft, projectId } = entry
    const revision = getSessionRevision()

    applyingDraftRef.current = true
    try {
      const result = await applyDraft.mutateAsync({
        projectId, draftId: draft.id, selected_item_ids: selected.map((item) => item.id),
      })
      if (revision !== getSessionRevision()) return
      const { taskCount, datedCount, messageCount, postsToConversation } = draftRegistrationCounts(draft, selected)
      setEntries((prev) =>
        prev.map((row) => (row.entry === entry ? { ...row, entry: { ...entry, applied: true } } : row)),
      )
      const summaryMsg = postsToConversation
        ? `프로젝트 대화에 ${messageCount}건을 올렸어요.`
        : draft.citations?.some((source) => source.source_type === 'contract_text_version')
          ? result.created_task_ids.length > 0
            ? `계약서 작업 ${result.created_task_ids.length}건을 작업 보드에 등록했어요.`
            : '선택한 작업은 이미 보드에 있어요.'
          : datedCount > 0
            ? `작업 보드에 ${taskCount}건을 등록하고, 마감일 ${datedCount}건을 달력에도 반영했어요.`
            : `선택한 ${selected.length}건을 프로젝트에 반영했어요.`
      pushEntries({ id: nextEntryId(), role: 'assistant', text: summaryMsg })
      showToast(summaryMsg, {
        link: `/projects/${projectId}${postsToConversation ? '?tab=conversation' : ''}`,
        linkLabel: postsToConversation ? '프로젝트 대화 보기' : '작업 보드 보기',
      })
    } catch (err) {
      pushEntries({ id: nextEntryId(), role: 'assistant', text: messageOf(err) })
    } finally {
      applyingDraftRef.current = false
    }
  }

  const handleApplyProjectDraft = async (
    entry: Extract<ChatEntry, { role: 'project_draft' }>,
    body: AiProjectDraftApplyIn,
  ) => {
    if (applyingProjectRef.current) return
    const revision = getSessionRevision()
    applyingProjectRef.current = true
    try {
      const result = await applyProjectDraft.mutateAsync(body)
      if (revision !== getSessionRevision()) return
      const applied = { projectId: result.project_id, projectName: result.project_name, href: result.href }
      const taskCount = result.created_task_ids.length
      const text = taskCount > 0
        ? `${applied.projectName} 프로젝트를 만들고 작업 ${taskCount}건을 등록했어요.`
        : `${applied.projectName} 프로젝트를 만들었어요.`
      const completion: ChatEntry = { id: nextEntryId(), role: 'assistant', text }
      setEntries((prev) => [
        ...prev.map((row) => row.entry.id === entry.id ? { ...row, entry: { ...entry, applied } } : row),
        { scope: routeProjectId || applied.projectId, entry: completion },
      ])
      if (!routeProjectId) setSelectedProjectId(applied.projectId)
      showToast(text, { link: applied.href, linkLabel: '작업 보드 보기' })
    } finally {
      applyingProjectRef.current = false
    }
  }

  const handleEnableAi = async () => {
    if (!showAiConsent || updateAiSettings.isPending) return
    const revision = getSessionRevision()
    try {
      await updateAiSettings.mutateAsync({
        ai_external_enabled: true,
        ai_call_budget: aiDrafts.data?.ai_call_budget ?? 20,
      })
      if (revision === getSessionRevision()) {
        showToast('AI 분석을 켰어요. 이제 문서와 질문을 AI로 정리해요.')
      }
    } catch (error) {
      if (revision === getSessionRevision()) showToast(messageOf(error), { tone: 'warning' })
    }
  }

  const handleCopyDraft = async (draft: AiDraft) => {
    const reportOnly = draft.event_kind === 'schedule_status_report' ||
      (draft.items.length > 0 && draft.items.every((it) => it.classification === 'status_report'))
    const text = reportOnly
      ? draft.items.map((it) => it.rationale || it.title).join('\n\n')
      : [draft.summary, ...draft.items.map((it) =>
          `- ${it.title}${it.deadline ? ` (${it.deadline})` : ''}: ${it.rationale}`,
        )].join('\n')

    if (await copyTextToClipboard(text)) {
      setCopiedId(draft.id)
      showToast('초안을 클립보드에 복사했어요.', { tone: 'info' })
      window.setTimeout(() => setCopiedId((cur) => (cur === draft.id ? null : cur)), 1800)
    } else {
      showToast('초안을 복사하지 못했어요.', { tone: 'warning' })
    }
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
        <section
          className="ai-chat-popup"
          role="dialog"
          aria-label="공자 AI 매니저"
          onDragEnter={handleDragEnter}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleFileDrop}
        >
          {isDraggingFile && (
            <div className="ai-drop-bucket" role="region" aria-label="파일 드롭 버킷">
              <Upload size={24} strokeWidth={1.75} aria-hidden="true" />
              <strong>여기에 파일을 놓으면 바로 담겨요</strong>
              <span>PDF · DOCX · TXT · MD (최대 10MB)</span>
              <span>{activeProjectName ? `${activeProjectName} 요구서로 첨부돼요` : '새 프로젝트 초안으로 바로 분석할 수 있어요'}</span>
            </div>
          )}
          <header className="ai-chat-head" ref={headerRef} tabIndex={-1}>
            <div className="ai-chat-head-id">
              <span className="ai-chat-avatar">
                <MascotAvatar size={26} />
              </span>
              <div>
                <strong>공자</strong>
                <span className="ai-chat-sub">AI 매니저</span>
              </div>
            </div>
            <div className="ai-chat-head-right">
              {isRuleOnly && <span className="ai-mode-note">기본 모드 (무료)</span>}
              <Link
                to="/settings#ai"
                className={`ai-credit-pill${isLowCredit ? ' is-low' : ''}`}
                title="AI 크레딧 및 사용 내역 보기"
                onClick={closeWidget}
              >
                <span>
                  {creditBalance !== undefined ? `크레딧 ${creditBalance}` : '크레딧 —'}
                </span>
              </Link>
              <button
                type="button"
                className="icon-button"
                aria-label="공자 닫기"
                onClick={closeWidget}
              >
                <X size={16} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
          </header>

          <div className="ai-chat-body" ref={bodyRef}>
            <div className="ai-msg ai-msg-ai">
              안녕하세요 {user.name}님. 미수금·일정 질문이나 요구서 파일 정리를 도와드릴게요.
            </div>
            {visibleEntries.map(({ entry }) => {
              if (entry.role === 'project_draft') {
                return (
                  <ProjectDraftCard
                    key={entry.id}
                    entry={entry}
                    isPending={applyProjectDraft.isPending}
                    onApply={(body) => handleApplyProjectDraft(entry, body)}
                    onNavigate={closeWidget}
                  />
                )
              }
              if (entry.role === 'draft') {
                const { draft } = entry
                const map = itemSelections[draft.id]
                const selectedItems = draft.items.filter((it) =>
                  map ? Boolean(map[it.id]) : Boolean(it.selected),
                )
                const { taskCount, datedCount, messageCount, postsToConversation } = draftRegistrationCounts(draft, selectedItems)
                const isApplied = entry.applied || draft.status === 'applied'
                return (
                  <div key={entry.id} className="ai-msg ai-msg-ai" data-draft-entry={entry.id}>
                    <strong>{entry.projectName} 초안</strong>
                    <p style={{ margin: '0 0 8px' }}>{draft.summary}</p>
                    {draft.items.length > 0 && (
                      <div className="ai-extract-box">
                        {draft.items.map((it) => {
                          const checked = map ? Boolean(map[it.id]) : Boolean(it.selected)
                          const rationale = it.rationale?.trim()
                          return (
                            <div key={it.id} className="ai-extract-row ai-extract-draft-row">
                              <label className="ai-extract-item">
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
                              {rationale && rationale !== it.title.trim() && (
                                <p className="ai-extract-rationale">{it.rationale}</p>
                              )}
                            </div>
                          )
                        })}
                        {!isApplied && (
                          <div className="muted small" aria-live="polite">
                            {postsToConversation
                              ? `프로젝트 대화 등록 ${messageCount}건 · 복사해서 바로 보낼 수 있어요`
                              : `작업 보드 ${taskCount}건 · 달력 마감일 ${datedCount}건`}
                          </div>
                        )}
                        <div className="ai-extract-actions">
                          {isApplied ? (
                            <span className="ai-extract-done">
                              반영 완료 ·{' '}
                              <Link
                                to={`/projects/${entry.projectId}${postsToConversation ? '?tab=conversation' : ''}`}
                                onClick={closeWidget}
                              >
                                {postsToConversation ? '프로젝트 대화 보기' : '작업 보드 보기'}
                              </Link>
                            </span>
                          ) : (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={applyDraft.isPending || selectedItems.length === 0}
                              onClick={() => void handleApplyDraft(entry, selectedItems)}
                            >
                              {applyDraft.isPending ? '등록 중…' : postsToConversation ? '프로젝트 대화에 올리기' : '선택한 항목 등록'}
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-secondary btn-sm"
                            onClick={() => void handleCopyDraft(draft)}
                          >
                            {copiedId === draft.id ? '복사됨' : '복사'}
                          </button>
                        </div>
                      </div>
                    )}
                    {draft.mode === 'rule_fallback' && entry.projectId === activeProjectId && showAiConsent && (
                      <div className="ai-msg-meta">기본 규칙 정리 · AI 분석을 켜면 더 정확해요</div>
                    )}
                    {draft.mode === 'llm' && Number(draft.estimated_cost_krw) > 0 && (
                      <div className="ai-msg-meta">2크레딧 사용</div>
                    )}
                  </div>
                )
              }
              if (entry.role === 'user') {
                return (
                  <div key={entry.id} className="ai-msg ai-msg-me">
                    {entry.text}
                  </div>
                )
              }
              return (
                <div key={entry.id} className="ai-msg ai-msg-ai">
                  <div>{entry.text}</div>
                  {entry.actions && entry.actions.length > 0 && (
                    <div className="ai-chat-actions-done">
                      {entry.actions.map((act) => (
                        <div key={act.id} className="ai-action-done-pill">
                          <span>
                            {act.type === 'create_calendar_event'
                              ? act.created ? '일정 등록됨' : '기존 일정'
                              : act.created ? '할 일 등록됨' : '기존 할 일'} · {act.title}
                            {act.date ? ` (${act.date}${act.time ? ` ${act.time}` : ''})` : ''}
                            {act.type === 'create_calendar_event' && act.memo ? ` · ${act.memo}` : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {entry.links && entry.links.length > 0 && (
                    <div className="ai-chat-links">
                      {entry.links.map((lk) => (
                        <Link
                          key={`${lk.href}-${lk.label}`}
                          to={lk.href}
                          className="ai-chat-link-chip"
                          onClick={closeWidget}
                        >
                          <span>{lk.label}</span>
                        </Link>
                      ))}
                    </div>
                  )}
                  {entry.meta && <div className="ai-msg-meta">{entry.meta}</div>}
                </div>
              )
            })}

            {pendingMessage && (
              <div className="ai-msg ai-msg-me">
                {pendingMessage}
              </div>
            )}

            {busy && !applyDraft.isPending && !applyProjectDraft.isPending && (
              <div className="ai-msg ai-msg-ai muted small" role="status">
                {aiChat.isPending ? '기록을 확인하고 있어요…' : '내용을 정리하고 있어요…'}
              </div>
            )}

            <div className="ai-quick-chips">
              {activeProjectId && (
                <>
                  {activeProject.data?.contract_id && (
                    <button
                      type="button"
                      className="ai-chip"
                      disabled={busy}
                      onClick={() => void extractLinkedContract()}
                    >
                      연결된 계약서에서 가져오기
                    </button>
                  )}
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
                </>
              )}
              {(activeProjectId ? CHAT_PROMPTS.slice(0, 2) : CHAT_PROMPTS).map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="ai-chip"
                  disabled={busy}
                  onClick={() => void sendChatQuestion(prompt)}
                >
                  {prompt}
                </button>
              ))}
            </div>
          </div>

          <form className="ai-chat-foot" onSubmit={(e) => void handleSubmit(e)}>
            {willUsePaidAi && creditBalance !== undefined && (
              <div className="small muted">
                {creditBalance < expectedCost
                  ? <Link to="/plans?view=credits" onClick={closeWidget}>크레딧 부족 · 충전과 요금제 비교</Link>
                  : `AI 사용 시 ${expectedCost}개 차감 · 예상 잔액 ${creditBalance - expectedCost}개`}
              </div>
            )}
            {showAiConsent && (
              <div className="ai-consent-bar">
                <span>이 프로젝트는 AI 분석이 꺼져 있어 기본 정리만 실행돼요</span>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={updateAiSettings.isPending}
                  onClick={() => void handleEnableAi()}
                >
                  {updateAiSettings.isPending ? '켜는 중…' : 'AI 분석 켜기'}
                </button>
              </div>
            )}
            <div className="ai-composer-bar">
              {!routeProjectId && projectList.length > 0 && (
                <div className="ai-composer-project">
                  <label htmlFor="ai-widget-project">보낼 곳</label>
                  <CustomSelect
                    id="ai-widget-project"
                    aria-label="대상 프로젝트"
                    size="sm"
                    className="flex-1"
                    triggerClassName="h-8"
                    value={activeProjectId}
                    onChange={(e) => setSelectedProjectId(e.target.value)}
                  >
                    <option value="">선택 안 함 · 새 프로젝트</option>
                    {projectList.map((p) => (
                      <option key={p.id} value={p.id}>{p.name}</option>
                    ))}
                  </CustomSelect>
                </div>
              )}
              {routeProjectId && activeProjectName && (
                <span className="ai-composer-project" title={activeProjectName}>
                  연결된 프로젝트 · {activeProjectName}
                </span>
              )}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept=".pdf,.docx,.txt,.md"
              className="sr-only"
              tabIndex={-1}
              aria-label="요구서 파일 선택"
              onChange={(e) => attachBriefFile(e.currentTarget.files?.[0])}
            />
            {composer.file && (
              <div className="ai-attached-file">
                <div className="ai-attached-details">
                  <span title={composer.file.name}>{composer.file.name}</span>
                  <span className="muted" title={activeProjectName}>
                    {activeProjectName ? `${activeProjectName} 초안` : '새 프로젝트 초안'}{briefCreditNote}
                  </span>
                </div>
                <button
                  type="button"
                  className="icon-button fh-btn-danger-trace"
                  aria-label="첨부 파일 제거"
                  disabled={busy}
                  onClick={() => {
                    setComposer((prev) => ({
                      ...prev,
                      file: null,
                      preferBrief: prev.text.trim() !== '' && prev.preferBrief,
                    }))
                    if (fileRef.current) fileRef.current.value = ''
                  }}
                >
                  <X size={14} strokeWidth={2} aria-hidden="true" />
                </button>
              </div>
            )}
            <div className="ai-chat-input-row">
              <button
                type="button"
                className="btn btn-secondary btn-sm ai-icon-btn"
                title="요구서 파일 첨부 (PDF·DOCX·TXT)"
                aria-label="요구서 파일 첨부"
                disabled={busy}
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip size={15} strokeWidth={2} aria-hidden="true" />
              </button>
              <textarea
                ref={inputRef}
                rows={1}
                className="input ai-chat-input"
                aria-label="공자에게 보낼 메시지"
                placeholder="질문하거나 요구서를 붙여 넣으세요…"
                value={composer.text}
                disabled={busy}
                onChange={(e) => {
                  const text = e.currentTarget.value
                  if (!activeProjectId && projects.data !== undefined) setSelectedProjectId('')
                  setComposer((prev) => ({
                    ...prev,
                    text,
                    preferBrief: text.trim() !== '' && prev.preferBrief,
                  }))
                }}
                onKeyDown={(e) => {
                  if (e.key !== 'Enter' || e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return
                  e.preventDefault()
                  e.currentTarget.form?.requestSubmit()
                }}
              />
              <button
                type="submit"
                className="btn btn-primary btn-sm ai-icon-btn"
                aria-label="전송"
                disabled={busy || questionTooLong || (!composer.text.trim() && !composer.file)}
              >
                <Send size={14} strokeWidth={2} aria-hidden="true" />
              </button>
            </div>
            {questionTooLong && <p className="field-error" role="alert">질문은 2,000자까지 보낼 수 있어요.</p>}
          </form>
        </section>
      )}

      <button
        type="button"
        className="ai-mascot-fab"
        ref={launcherRef}
        aria-label={open ? '공자 닫기' : '공자 열기'}
        aria-expanded={open}
        onClick={() => (open ? closeWidget() : setOpen(true))}
      >
        <span className="ai-mascot-tooltip" aria-hidden="true">
          공자
        </span>
        <MascotAvatar size={40} />
      </button>
    </div>
  )
}
