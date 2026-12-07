import { useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import {
  CalendarCheck,
  Check,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  Eraser,
  FolderPlus,
  ListChecks,
  Paperclip,
  Sparkles,
  Square,
  X,
} from 'lucide-react'

import { useAnalysis, useRevisionPrompt, type AnalysisResult } from '../api/analysis'
import type { ContractDetail } from '../api/contracts'
import { useApplyAiDraft, useExtractBrief, type AiDraft } from '../api/dealEngine'
import { messageOf } from '../api/messages'
import { useProjects } from '../api/projects'
import { showToast } from '../lib/toast'
import { AnalysisCard } from './AnalysisCard'
import { Dialog } from './Dialog'

type ClauseFilter = 'all' | 'caution' | 'needs_check' | 'confirmed'
type WorkspaceTab = 'clauses' | 'brief'
type DraftMode = 'client' | 'ai'

const PAGE_SIZE = 2
const LEVEL_ORDER: Record<AnalysisResult['review_level'], number> = {
  caution: 0,
  needs_check: 1,
  confirmed: 2,
}
const IMPORTANCE_ORDER: Record<AnalysisResult['importance'], number> = { high: 0, medium: 1, low: 2 }

function shortTopicOf(r: AnalysisResult): string {
  const raw = (r.rule_title || '').trim()
  if (raw) return raw
  return r.title.slice(0, 12)
}

function buildClauseQuote(contractTitle: string, r: AnalysisResult): string {
  const dir = r.suggestion?.trim() || r.user_action?.trim()
  if (dir) {
    return `안녕하세요, ${contractTitle} 검토 중 '${shortTopicOf(r)}' 항목을 확인했습니다. ${dir} 원활한 진행을 위해 계약 확정 전 함께 조율 부탁드립니다.`
  }
  return `안녕하세요, ${contractTitle}의 '${shortTopicOf(r)}' 항목을 확인했습니다. 진행 중 오해가 없도록 기준을 명확히 맞추고 진행하면 좋겠습니다.`
}

function buildClientCombinedDraft(contractTitle: string, picked: AnalysisResult[]): string {
  if (picked.length === 0) return ''
  const lines = [
    `안녕하세요, 보내주신 ${contractTitle} 잘 확인했습니다.`,
    '원활한 일정 관리와 협업을 위해 아래 조항을 함께 조율 부탁드립니다.',
    '',
  ]
  picked.forEach((r, i) => {
    const validEv = r.evidence.find((e) => e.valid)
    const loc = validEv ? ` (원문 ${validEv.page_no}쪽)` : ''
    const detail = r.suggestion?.trim() || r.user_action?.trim() || r.explanation
    lines.push(`${i + 1}. [${shortTopicOf(r)}] ${r.title}${loc}`)
    if (detail) lines.push(`   - 요청 방향: ${detail}`)
  })
  lines.push('')
  lines.push('검토 후 편하신 방향으로 회신 주시면 확인하고 바로 진행하겠습니다.')
  return lines.join('\n')
}

async function copyTextSafe(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Tab 2: 요구서(PDF·DOCX·TXT 또는 카톡/메일 텍스트) → 할 일 추출 → 칸반·달력 일괄 등록 */
function BriefExtractorTab({ contract }: { contract: ContractDetail }) {
  const activeProjects = useProjects('active')
  const projectList = activeProjects.data?.items ?? []
  const [chosenProjectId, setChosenProjectId] = useState<string>(contract.project_id ?? '')
  const effectiveProjectId = chosenProjectId || contract.project_id || projectList[0]?.id || ''

  const extract = useExtractBrief(effectiveProjectId)
  const apply = useApplyAiDraft(effectiveProjectId)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const [dragOver, setDragOver] = useState(false)
  const [attachedFile, setAttachedFile] = useState<File | null>(null)
  const [sourceText, setSourceText] = useState('')
  const [draft, setDraft] = useState<AiDraft | null>(null)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set())
  const [briefPage, setBriefPage] = useState(1)

  const BRIEF_PAGE_SIZE = 5
  const items = draft?.items ?? []
  const briefTotalPages = Math.max(1, Math.ceil(items.length / BRIEF_PAGE_SIZE))
  const safeBriefPage = Math.min(briefPage, briefTotalPages)
  const pagedBriefItems = items.slice((safeBriefPage - 1) * BRIEF_PAGE_SIZE, safeBriefPage * BRIEF_PAGE_SIZE)
  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.id))

  const handleExtract = () => {
    if (!effectiveProjectId) return
    if (!attachedFile && !sourceText.trim()) {
      showToast('요구서 파일을 올리거나 내용을 입력해 주세요.', { tone: 'warning' })
      return
    }
    extract.mutate(
      { file: attachedFile, sourceText },
      {
        onSuccess: (res) => {
          setDraft(res)
          setBriefPage(1)
          setSelectedIds(new Set(res.items.map((it) => it.id)))
          showToast(`요구서에서 ${res.items.length}건의 할 일을 추렸어요.`)
        },
        onError: (err) => {
          showToast(messageOf(err), { tone: 'warning' })
        },
      },
    )
  }

  const toggleItem = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleAll = () => {
    if (allSelected) setSelectedIds(new Set())
    else setSelectedIds(new Set(items.map((it) => it.id)))
  }

  const handleApply = () => {
    if (!draft || !effectiveProjectId || selectedIds.size === 0) return
    const ids = [...selectedIds]
    apply.mutate(
      { draftId: draft.id, selected_item_ids: ids },
      {
        onSuccess: () => {
          showToast(`선택한 ${ids.length}건을 프로젝트 보드와 달력에 등록했어요.`, {
            link: `/projects/${effectiveProjectId}?tab=schedule`,
            linkLabel: '보드 보기',
          })
          setDraft(null)
          setAttachedFile(null)
          setSourceText('')
          setSelectedIds(new Set())
        },
        onError: (err) => {
          showToast(messageOf(err), { tone: 'warning' })
        },
      },
    )
  }

  if (!effectiveProjectId && !activeProjects.isPending) {
    return (
      <div className="ai-brief-empty-box">
        <p className="ai-brief-empty-title">먼저 연결할 프로젝트를 만들어 주세요</p>
        <p className="muted small" style={{ margin: 0 }}>
          요구서에서 추출한 할 일과 마감일을 바로 칸반 보드와 달력에 등록하려면 대상 프로젝트가 필요해요.
        </p>
        <Link to={`/contracts/${contract.id}/project`} className="btn btn-primary btn-sm">
          <FolderPlus size={14} strokeWidth={1.9} aria-hidden="true" />
          <span>이 계약서로 프로젝트 만들기</span>
        </Link>
      </div>
    )
  }

  return (
    <div className="ai-brief-tab">
      <div className="ai-brief-target-row">
        <label className="ai-brief-target-label" htmlFor="contract-brief-project">
          등록할 프로젝트
        </label>
        <select
          id="contract-brief-project"
          className="input ai-brief-select"
          value={effectiveProjectId}
          onChange={(e) => {
            setChosenProjectId(e.target.value)
            setDraft(null)
          }}
        >
          {contract.project_id && !projectList.some((p) => p.id === contract.project_id) && (
            <option value={contract.project_id}>연결된 프로젝트</option>
          )}
          {projectList.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.client.name})
            </option>
          ))}
        </select>
      </div>

      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md"
        className="visually-hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) setAttachedFile(f)
          e.target.value = ''
        }}
      />

      <div className="ai-brief-input-box">
        <div
          className={`ai-brief-dropzone${dragOver ? ' is-over' : ''}`}
          role="button"
          tabIndex={0}
          onClick={() => fileInputRef.current?.click()}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              fileInputRef.current?.click()
            }
          }}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            const f = e.dataTransfer.files?.[0]
            if (f) setAttachedFile(f)
          }}
        >
          <span className="ai-brief-drop-icon" aria-hidden="true">
            <Paperclip size={15} strokeWidth={1.9} />
          </span>
          <div className="ai-brief-drop-copy">
            <strong>{attachedFile ? attachedFile.name : '요구서 파일 끌어다 놓기 또는 선택'}</strong>
            <span className="muted small">PDF · DOCX · TXT · MD 지원</span>
          </div>
          {attachedFile ? (
            <button
              type="button"
              className="ai-brief-clear-file"
              aria-label="첨부 파일 제거"
              onClick={(e) => {
                e.stopPropagation()
                setAttachedFile(null)
              }}
            >
              <X size={14} strokeWidth={2} aria-hidden="true" />
            </button>
          ) : (
            <span className="ai-brief-pick-tag">파일 선택</span>
          )}
        </div>

        <div className="ai-brief-textarea-wrap">
          <div className="ai-brief-textarea-head">
            <label className="ai-brief-target-label" htmlFor="contract-brief-text">
              또는 카톡·메일 내용 붙여넣기
            </label>
            {sourceText && (
              <button
                type="button"
                className="ai-ws-icon-btn"
                title="입력 내용 지우기"
                aria-label="입력 내용 지우기"
                onClick={() => setSourceText('')}
              >
                <Eraser size={14} strokeWidth={1.9} aria-hidden="true" />
              </button>
            )}
          </div>
          <textarea
            id="contract-brief-text"
            className="input ai-brief-textarea"
            rows={5}
            placeholder="예: 12월 14일까지 메인 시안 2종 전달, 12월 18일 피드백 반영, 12월 22일 최종 납품"
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
          />
        </div>

        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={extract.isPending || (!attachedFile && !sourceText.trim())}
          onClick={handleExtract}
        >
          <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
          <span>{extract.isPending ? '요구서에서 할 일 추출 중…' : '할 일 · 마감일 추출하기'}</span>
        </button>
      </div>

      {draft && (
        <div className="ai-brief-result">
          <div className="ai-brief-result-head">
            <strong className="ai-brief-result-title">
              추출된 항목 <span className="mono-num">({items.length}건)</span>
            </strong>
            <div className="ai-brief-result-tools">
              {items.length > BRIEF_PAGE_SIZE && (
                <div className="ai-ws-pager" role="group" aria-label="추출 항목 페이지 이동">
                  <button
                    type="button"
                    className="ai-ws-pager-btn"
                    aria-label="이전 항목"
                    disabled={safeBriefPage <= 1}
                    onClick={() => setBriefPage((p) => Math.max(1, p - 1))}
                  >
                    <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                  <span className="ai-ws-pager-num mono-num">
                    {safeBriefPage} / {briefTotalPages}
                  </span>
                  <button
                    type="button"
                    className="ai-ws-pager-btn"
                    aria-label="다음 항목"
                    disabled={safeBriefPage >= briefTotalPages}
                    onClick={() => setBriefPage((p) => Math.min(briefTotalPages, p + 1))}
                  >
                    <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                  </button>
                </div>
              )}
              <button
                type="button"
                className={`ai-ws-icon-btn${allSelected ? ' is-active' : ''}`}
                title={allSelected ? '전체 해제' : '전체 선택'}
                aria-label={allSelected ? '전체 해제' : '전체 선택'}
                onClick={toggleAll}
              >
                {allSelected ? (
                  <CheckCheck size={15} strokeWidth={2} aria-hidden="true" />
                ) : (
                  <Square size={14} strokeWidth={2} aria-hidden="true" />
                )}
              </button>
            </div>
          </div>

          {draft.summary && <p className="muted small" style={{ margin: 0 }}>{draft.summary}</p>}

          <ul className="ai-brief-item-list">
            {pagedBriefItems.map((item) => {
              const checked = selectedIds.has(item.id)
              const dueDate = item.deadline ?? null
              const showRationale =
                Boolean(item.rationale?.trim()) && item.rationale.trim() !== item.title.trim()
              const kindLabel =
                item.classification === 'open_question'
                  ? '확인'
                  : item.classification === 'scope_change_candidate'
                    ? '협의'
                    : null
              return (
                <li key={item.id} className={`ai-brief-item${checked ? ' is-checked' : ''}`}>
                  <label className="ai-brief-item-label">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleItem(item.id)}
                    />
                    <div className="ai-brief-item-copy">
                      <strong className="ai-brief-item-title">{item.title}</strong>
                      {showRationale && <span className="muted small ai-brief-item-sub">{item.rationale}</span>}
                    </div>
                  </label>
                  <div className="ai-brief-item-badges">
                    {kindLabel && <span className="badge badge-amber">{kindLabel}</span>}
                    {dueDate && <span className="contract-page-pill">{dueDate}</span>}
                  </div>
                </li>
              )
            })}
          </ul>

          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={selectedIds.size === 0 || apply.isPending}
            onClick={handleApply}
          >
            <CalendarCheck size={15} strokeWidth={1.9} aria-hidden="true" />
            <span>
              {apply.isPending
                ? '보드와 달력에 등록 중…'
                : `선택한 ${selectedIds.size}건 보드·달력에 등록`}
            </span>
          </button>
        </div>
      )}
    </div>
  )
}

/** Stitch ai_1 다이어트 버전: 컴팩트 1줄 추천 방향 카드 + rule_title 짧은 태그 + 종합 문구 슬라이드 드로어 */
export function ContractAiWorkspace({
  contract,
  confirmed,
  renderSummaryGrid,
  onShowBlock,
}: {
  contract: ContractDetail
  confirmed: boolean
  renderSummaryGrid: (opts: { onToggleReanalyze?: () => void }) => React.ReactNode
  onShowBlock: (pageNo: number, blockKey: string) => void
}) {
  const view = useAnalysis(contract.id)
  const prompt = useRevisionPrompt(contract.id)

  const [wsTab, setWsTab] = useState<WorkspaceTab>('clauses')
  const [clauseFilter, setClauseFilter] = useState<ClauseFilter>('all')
  const [clausePage, setClausePage] = useState(1)
  const [passedOpen, setPassedOpen] = useState(false)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [draftMode, setDraftMode] = useState<DraftMode>('client')
  const [selectedIds, setSelectedIds] = useState<Set<string> | null>(null)
  const [showReanalyze, setShowReanalyze] = useState(false)
  const [copiedId, setCopiedId] = useState<string | null>(null)

  const analysis = view.data?.analysis ?? null
  const latestJob = view.data?.latest_job ?? null
  const isAnalyzing = latestJob?.status === 'queued' || latestJob?.status === 'running'

  const sortedResults = useMemo(() => {
    if (!analysis) return []
    return [...analysis.results].sort((a, b) => {
      const levelDiff = (LEVEL_ORDER[a.review_level] ?? 9) - (LEVEL_ORDER[b.review_level] ?? 9)
      if (levelDiff !== 0) return levelDiff
      return (IMPORTANCE_ORDER[a.importance] ?? 1) - (IMPORTANCE_ORDER[b.importance] ?? 1)
    })
  }, [analysis])

  const reviewable = useMemo(
    () => sortedResults.filter((r) => r.review_level !== 'confirmed'),
    [sortedResults],
  )
  const passedItems = useMemo(
    () => sortedResults.filter((r) => r.review_level === 'confirmed'),
    [sortedResults],
  )

  const defaultSelected = useMemo(() => new Set(reviewable.map((r) => r.id)), [reviewable])
  const picked = selectedIds ?? defaultSelected
  const pickedResults = sortedResults.filter((r) => picked.has(r.id))

  const activeList = useMemo(() => {
    if (clauseFilter === 'all') {
      return reviewable.length > 0 ? reviewable : passedItems
    }
    return sortedResults.filter((r) => r.review_level === clauseFilter)
  }, [clauseFilter, reviewable, passedItems, sortedResults])

  const totalPages = Math.max(1, Math.ceil(activeList.length / PAGE_SIZE))
  const safePage = Math.min(clausePage, totalPages)
  const pagedResults = activeList.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE)
  const showPassedAccordion = clauseFilter === 'all' && reviewable.length > 0 && passedItems.length > 0

  const changeFilter = (next: ClauseFilter) => {
    setClauseFilter(next)
    setClausePage(1)
  }

  const toggleClause = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelectedIds(next)
    prompt.reset()
  }

  const handleCopy = async (id: string, text: string, label: string) => {
    const ok = await copyTextSafe(text)
    if (ok) {
      setCopiedId(id)
      showToast(label, { tone: 'info' })
      window.setTimeout(() => setCopiedId((cur) => (cur === id ? null : cur)), 1700)
    } else {
      showToast('복사에 실패했어요. 직접 선택해 복사해 주세요.', { tone: 'warning' })
    }
  }

  const issueCount = analysis ? analysis.counts.caution + analysis.counts.needs_check : 0
  const clientCombined = buildClientCombinedDraft(contract.title, pickedResults)

  const openDraftDrawer = () => {
    if (picked.size === 0) {
      showToast('포함할 조항을 1개 이상 선택해 주세요.', { tone: 'warning' })
      return
    }
    setDrawerOpen(true)
  }

  return (
    <div className="ai-ws-shell">
      <div className="focus-segmented ai-ws-top-tabs" role="tablist" aria-label="계약서 검토 작업 전환">
        <button
          type="button"
          role="tab"
          aria-selected={wsTab === 'clauses'}
          className={`focus-seg-btn${wsTab === 'clauses' ? ' is-active' : ''}`}
          onClick={() => setWsTab('clauses')}
        >
          {wsTab === 'clauses' && (
            <motion.span
              layoutId="contract-ws-top-bg"
              className="focus-seg-bg"
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            />
          )}
          <span className="focus-seg-label">
            계약 조건 · 독소조항{analysis ? ` (${analysis.counts.total})` : ''}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={wsTab === 'brief'}
          className={`focus-seg-btn${wsTab === 'brief' ? ' is-active' : ''}`}
          onClick={() => setWsTab('brief')}
        >
          {wsTab === 'brief' && (
            <motion.span
              layoutId="contract-ws-top-bg"
              className="focus-seg-bg"
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
            />
          )}
          <span className="focus-seg-label contract-tab-icon-label">
            <ListChecks size={14} strokeWidth={1.9} aria-hidden="true" />
            <span>요구서 → 할 일 추출</span>
          </span>
        </button>
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {wsTab === 'clauses' ? (
          <motion.div
            key="clauses"
            className="ai-ws-stack"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
          >
            {/* 컴팩트 확정 계약 조건 스트립 */}
            {renderSummaryGrid({
              onToggleReanalyze: analysis && !isAnalyzing ? () => setShowReanalyze((v) => !v) : undefined,
            })}

            {/* 아직 분석 전이거나 분석 실행 중 / 다시 분석 토글 */}
            {confirmed && (!analysis || isAnalyzing || showReanalyze) && (
              <div className="ai-ws-analyzer-wrap">
                {showReanalyze && analysis && !isAnalyzing && (
                  <div className="ai-ws-reanalyze-head">
                    <span className="muted small">다른 모델이나 기준으로 다시 분석할 수 있어요.</span>
                    <button
                      type="button"
                      className="link-button small"
                      onClick={() => setShowReanalyze(false)}
                    >
                      닫기
                    </button>
                  </div>
                )}
                <AnalysisCard contract={contract} />
              </div>
            )}

            {/* 1줄 필터 + 우측 < 1 / N > 방향 버튼 */}
            {analysis && !isAnalyzing && (
              <>
                <div className="ai-ws-toolbar-line">
                  <div className="ai-ws-compact-pills" role="tablist" aria-label="조항 위험도 필터">
                    {(
                      [
                        { id: 'all', label: `전체 ${analysis.counts.total}` },
                        { id: 'caution', label: `주의 ${analysis.counts.caution}` },
                        { id: 'needs_check', label: `확인 ${analysis.counts.needs_check}` },
                        { id: 'confirmed', label: `통과 ${analysis.counts.confirmed}` },
                      ] as { id: ClauseFilter; label: string }[]
                    ).map((pill) => {
                      const active = clauseFilter === pill.id
                      return (
                        <button
                          key={pill.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          className={`ai-ws-pill${active ? ' is-active' : ''}`}
                          onClick={() => changeFilter(pill.id)}
                        >
                          {active && (
                            <motion.span
                              layoutId="ws-clause-filter-bg"
                              className="weekly-filter-bg"
                              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                            />
                          )}
                          <span className="weekly-filter-label">{pill.label}</span>
                        </button>
                      )
                    })}
                  </div>

                  {activeList.length > PAGE_SIZE && (
                    <div className="ai-ws-pager" role="group" aria-label="조항 페이지 이동">
                      <button
                        type="button"
                        className="ai-ws-pager-btn"
                        aria-label="이전 조항"
                        disabled={safePage <= 1}
                        onClick={() => setClausePage((p) => Math.max(1, p - 1))}
                      >
                        <ChevronLeft size={14} strokeWidth={2} aria-hidden="true" />
                      </button>
                      <span className="ai-ws-pager-num mono-num">
                        {safePage} / {totalPages}
                      </span>
                      <button
                        type="button"
                        className="ai-ws-pager-btn"
                        aria-label="다음 조항"
                        disabled={safePage >= totalPages}
                        onClick={() => setClausePage((p) => Math.min(totalPages, p + 1))}
                      >
                        <ChevronRight size={14} strokeWidth={2} aria-hidden="true" />
                      </button>
                    </div>
                  )}
                </div>

                {/* 다이어트된 조항 카드 (7줄 인사말 제거 -> 주제 태그 + 1줄 추천 방향 + 원형 체크) */}
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={`${clauseFilter}:${safePage}`}
                    className="ai-ws-clause-list"
                    initial={{ opacity: 0, x: 6 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: -6 }}
                    transition={{ duration: 0.14, ease: 'easeOut' }}
                  >
                    {pagedResults.map((r) => {
                      const validEv = r.evidence.find((e) => e.valid)
                      const quoteText = buildClauseQuote(contract.title, r)
                      const isRisk = r.review_level !== 'confirmed'
                      const isPicked = picked.has(r.id)
                      const topic = shortTopicOf(r)
                      const fixHint = r.suggestion?.trim() || r.user_action?.trim()
                      const badgeLabel =
                        r.review_level === 'caution'
                          ? '주의'
                          : r.status === 'not_found'
                            ? '누락'
                            : r.review_level === 'needs_check'
                              ? '확인'
                              : '통과'
                      const badgeClass =
                        r.review_level === 'caution'
                          ? 'badge badge-red'
                          : r.review_level === 'needs_check'
                            ? 'badge badge-amber'
                            : 'badge badge-green'
                      return (
                        <article
                          key={r.id}
                          className={`card ai-ws-clause-card is-${r.review_level}${isRisk && isPicked ? ' is-picked' : ''}`}
                        >
                          <div className="ai-ws-clause-head">
                            <div className="ai-ws-topic-left">
                              {isRisk && (
                                <button
                                  type="button"
                                  className={`ai-ws-card-check${isPicked ? ' is-checked' : ''}`}
                                  aria-pressed={isPicked}
                                  aria-label={`${topic} 종합 문구에 포함`}
                                  onClick={() => toggleClause(r.id)}
                                >
                                  {isPicked && <Check size={11} strokeWidth={2.6} aria-hidden="true" />}
                                </button>
                              )}
                              <span className="ai-ws-topic-tag">{topic}</span>
                            </div>
                            <span className={`${badgeClass} ai-ws-clause-badge`}>{badgeLabel}</span>
                          </div>

                          <h3 className="ai-ws-clause-title">{r.title}</h3>
                          {r.explanation && <p className="ai-ws-clause-desc">{r.explanation}</p>}

                          {isRisk && fixHint && (
                            <p className="ai-ws-fix-line">
                              <strong>추천 방향</strong>
                              <span>{fixHint}</span>
                            </p>
                          )}

                          <div className="ai-ws-clause-foot">
                            {validEv ? (
                              <button
                                type="button"
                                className="ai-ws-jump-btn"
                                onClick={() => onShowBlock(validEv.page_no, validEv.block_key)}
                              >
                                원문 {validEv.page_no}쪽 보기
                              </button>
                            ) : (
                              <span className="muted small">
                                {r.status === 'not_found' ? '문서 전체 기준 미발견' : '원문 직접 확인'}
                              </span>
                            )}

                            {isRisk && (
                              <button
                                type="button"
                                className="btn btn-secondary btn-sm"
                                onClick={() =>
                                  void handleCopy(r.id, quoteText, `«${topic}» 전달 문구를 복사했어요.`)
                                }
                              >
                                {copiedId === r.id ? (
                                  <>
                                    <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                                    <span>복사됨</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
                                    <span>전달 문구 복사</span>
                                  </>
                                )}
                              </button>
                            )}
                          </div>
                        </article>
                      )
                    })}
                    {pagedResults.length === 0 && (
                      <p className="muted small" style={{ margin: '8px 0' }}>
                        선택한 필터에 해당하는 조항이 없어요.
                      </p>
                    )}
                  </motion.div>
                </AnimatePresence>

                {/* 전체 탭에서 통과(확인됨) 조항을 1줄 접이식으로 묶어 시선 방해를 줄인다 */}
                {showPassedAccordion && (
                  <div className="ai-ws-passed-box">
                    <button
                      type="button"
                      className="ai-ws-passed-toggle"
                      aria-expanded={passedOpen}
                      onClick={() => setPassedOpen((v) => !v)}
                    >
                      <span className="ai-ws-passed-label">
                        <CheckCircle2 size={14} strokeWidth={2} aria-hidden="true" />
                        <span>문제 없는 조항 {passedItems.length}건</span>
                      </span>
                      <span className="ai-ws-passed-action">
                        <span>{passedOpen ? '접기' : '펼쳐보기'}</span>
                        {passedOpen ? (
                          <ChevronUp size={14} strokeWidth={2} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={14} strokeWidth={2} aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <AnimatePresence initial={false}>
                      {passedOpen && (
                        <motion.ul
                          className="ai-ws-passed-list"
                          initial={{ opacity: 0, height: 0 }}
                          animate={{ opacity: 1, height: 'auto' }}
                          exit={{ opacity: 0, height: 0 }}
                          transition={{ duration: 0.16, ease: 'easeOut' }}
                        >
                          {passedItems.map((item) => {
                            const ev = item.evidence.find((e) => e.valid)
                            return (
                              <li key={item.id} className="ai-ws-passed-row">
                                <span className="ai-ws-passed-title" title={item.title}>
                                  {shortTopicOf(item)} · {item.title}
                                </span>
                                {ev && (
                                  <button
                                    type="button"
                                    className="ai-ws-jump-btn"
                                    onClick={() => onShowBlock(ev.page_no, ev.block_key)}
                                  >
                                    원문 {ev.page_no}쪽
                                  </button>
                                )}
                              </li>
                            )
                          })}
                        </motion.ul>
                      )}
                    </AnimatePresence>
                  </div>
                )}

                {/* 하단 컴팩트 종합 문구 바 (잘리지 않는 짧은 rule_title 태그 + 슬라이드 드로어 열기) */}
                {issueCount > 0 && (
                  <section className="card ai-ws-draft-bar" aria-labelledby="ws-combined-title">
                    <div className="ai-ws-draft-bar-head">
                      <h3 id="ws-combined-title" className="ai-ws-combined-title">
                        <Sparkles size={14} strokeWidth={2} aria-hidden="true" />
                        <span>종합 수정 요청 문구 ({picked.size}개 선택됨)</span>
                      </h3>
                      <button
                        type="button"
                        className="btn btn-primary btn-sm"
                        disabled={picked.size === 0}
                        onClick={openDraftDrawer}
                      >
                        <span>문구 보기 · 복사</span>
                      </button>
                    </div>

                    <div className="ai-ws-short-tags" role="group" aria-label="포함할 조항 선택">
                      {reviewable.map((r) => {
                        const checked = picked.has(r.id)
                        const topic = shortTopicOf(r)
                        return (
                          <button
                            key={r.id}
                            type="button"
                            className={`ai-ws-short-tag${checked ? ' is-checked' : ''}`}
                            aria-pressed={checked}
                            title={r.title}
                            onClick={() => toggleClause(r.id)}
                          >
                            {checked ? '✓ ' : '+ '}
                            {topic}
                          </button>
                        )
                      })}
                    </div>
                  </section>
                )}
              </>
            )}
          </motion.div>
        ) : (
          <motion.div
            key="brief"
            className="card"
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.15 }}
          >
            <BriefExtractorTab contract={contract} />
          </motion.div>
        )}
      </AnimatePresence>

      {/* 종합 수정 요청 문구 슬라이드 드로어 */}
      {drawerOpen && (
        <Dialog
          open
          variant="drawer"
          title={`종합 수정 요청 문구 (${picked.size}개 조항)`}
          onClose={() => setDrawerOpen(false)}
        >
          <div className="ai-ws-drawer-body">
            <div className="focus-segmented analysis-mode-tabs" role="tablist" aria-label="종합 문구 형식">
              <button
                type="button"
                role="tab"
                aria-selected={draftMode === 'client'}
                className={`focus-seg-btn${draftMode === 'client' ? ' is-active' : ''}`}
                onClick={() => setDraftMode('client')}
              >
                {draftMode === 'client' && (
                  <motion.span
                    layoutId="ws-drawer-mode-bg"
                    className="focus-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <span className="focus-seg-label">클라이언트 전달용</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={draftMode === 'ai'}
                className={`focus-seg-btn${draftMode === 'ai' ? ' is-active' : ''}`}
                onClick={() => setDraftMode('ai')}
              >
                {draftMode === 'ai' && (
                  <motion.span
                    layoutId="ws-drawer-mode-bg"
                    className="focus-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <span className="focus-seg-label">AI 재작성용</span>
              </button>
            </div>

            <div className="ai-ws-short-tags">
              {reviewable.map((r) => {
                const checked = picked.has(r.id)
                const topic = shortTopicOf(r)
                return (
                  <button
                    key={r.id}
                    type="button"
                    className={`ai-ws-short-tag${checked ? ' is-checked' : ''}`}
                    aria-pressed={checked}
                    onClick={() => toggleClause(r.id)}
                  >
                    {checked ? '✓ ' : '+ '}
                    {topic}
                  </button>
                )
              })}
            </div>

            {draftMode === 'client' ? (
              <>
                <textarea
                  className="input analysis-prompt-box ai-ws-drawer-textarea"
                  rows={16}
                  readOnly
                  value={clientCombined}
                />
                <div className="ai-ws-combined-foot">
                  <span className="muted small">원본 계약서는 변경되지 않아요.</span>
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={picked.size === 0}
                    onClick={() =>
                      void handleCopy('drawer-client', clientCombined, '종합 전달 문구를 복사했어요.')
                    }
                  >
                    {copiedId === 'drawer-client' ? (
                      <>
                        <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                        <span>복사됨</span>
                      </>
                    ) : (
                      <>
                        <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                        <span>전체 복사</span>
                      </>
                    )}
                  </button>
                </div>
              </>
            ) : (
              <>
                {prompt.data ? (
                  <textarea
                    className="input analysis-prompt-box ai-ws-drawer-textarea"
                    rows={16}
                    readOnly
                    value={prompt.data.prompt}
                  />
                ) : (
                  <div className="ai-ws-ai-placeholder">
                    원문 인용과 수정 방향을 묶어 계약서 재작성에 바로 쓸 수 있는 AI용 종합 문구를 생성해요.
                  </div>
                )}
                {prompt.isError && <p className="field-error small">{messageOf(prompt.error)}</p>}
                <div className="ai-ws-combined-foot">
                  <span className="muted small">선택한 {picked.size}개 조항 기준</span>
                  {prompt.data ? (
                    <button
                      type="button"
                      className="btn btn-primary"
                      onClick={() =>
                        void handleCopy('drawer-ai', prompt.data.prompt, 'AI 재작성 문구를 복사했어요.')
                      }
                    >
                      {copiedId === 'drawer-ai' ? (
                        <>
                          <Check size={14} strokeWidth={2.2} aria-hidden="true" />
                          <span>복사됨</span>
                        </>
                      ) : (
                        <>
                          <Copy size={14} strokeWidth={1.8} aria-hidden="true" />
                          <span>전체 복사</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={picked.size === 0 || prompt.isPending}
                      onClick={() => prompt.mutate([...picked])}
                    >
                      <Sparkles size={14} strokeWidth={2} aria-hidden="true" />
                      <span>{prompt.isPending ? '생성 중…' : 'AI 재작성 문구 만들기'}</span>
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </Dialog>
      )}
    </div>
  )
}
