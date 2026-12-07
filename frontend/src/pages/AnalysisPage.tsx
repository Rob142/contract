import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router'
import { AnimatePresence, motion } from 'motion/react'
import {
  AlertTriangle,
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  ExternalLink,
  FolderPlus,
  HelpCircle,
  RotateCcw,
  Sparkles,
} from 'lucide-react'

import { useAnalysis, useRevisionPrompt, type AnalysisResult } from '../api/analysis'
import { useContract } from '../api/contracts'
import { messageOf } from '../api/messages'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { formatFullDate, JOB_TYPE_SHORT, localDateOf } from '../lib/format'
import { showToast } from '../lib/toast'

type Filter = 'all' | 'caution' | 'needs_check' | 'confirmed'
type DraftMode = 'client' | 'ai'

const STATUS_BADGE: Record<AnalysisResult['status'], { label: string; className: string }> = {
  not_found: { label: '미발견', className: 'badge badge-amber' },
  unclear: { label: '불명확', className: 'badge badge-amber' },
  found: { label: '발견', className: 'badge badge-green' },
}

/** 중요도 높은 미해결 항목은 "꼭 협의"로 따로 보인다 (UX 문서 3장 C) */
const isMustTalk = (r: AnalysisResult) => r.review_level !== 'confirmed' && r.importance === 'high'

const IMPORTANCE_ORDER: Record<AnalysisResult['importance'], number> = { high: 0, medium: 1, low: 2 }

function buildClauseClientMessage(contractTitle: string, result: AnalysisResult): string {
  const direction = result.suggestion?.trim() || result.user_action?.trim()
  if (direction) {
    return `안녕하세요, 보내주신 ${contractTitle} 검토 중 '${result.title}' 항목을 확인했습니다. ${direction} 원활한 진행을 위해 계약 확정 전 해당 부분을 조율할 수 있을까요?`
  }
  return `안녕하세요, 보내주신 ${contractTitle}의 '${result.title}' 조항을 확인했습니다. 진행 중 오해가 없도록 계약 확정 전 기준을 함께 명확히 하고 싶습니다.`
}

function buildCombinedClientDraft(contractTitle: string, results: AnalysisResult[]): string {
  if (results.length === 0) return ''
  const lines = [
    `안녕하세요, 보내주신 ${contractTitle} 잘 확인했습니다.`,
    '원활한 협업과 일정 관리를 위해 아래 항목을 계약 확정 전 함께 조율 부탁드립니다.',
    '',
  ]
  results.forEach((r, idx) => {
    const validEv = r.evidence.find((e) => e.valid)
    const loc = validEv ? ` (원문 ${validEv.page_no}쪽)` : ''
    const detail = r.suggestion?.trim() || r.user_action?.trim() || r.explanation
    lines.push(`${idx + 1}. ${r.title}${loc}`)
    if (detail) lines.push(`   - 요청 사항: ${detail}`)
  })
  lines.push('')
  lines.push('검토 후 편하신 방향으로 회신 주시면 확인하고 바로 진행하겠습니다. 감사합니다.')
  return lines.join('\n')
}

async function copyClipboard(text: string, fallbackTextareaId?: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    if (fallbackTextareaId) {
      const area = document.getElementById(fallbackTextareaId) as HTMLTextAreaElement | null
      area?.select()
    }
    return false
  }
}

function ResultCard({
  result,
  contractId,
  contractTitle,
  selected,
  onToggle,
}: {
  result: AnalysisResult
  contractId: string
  contractTitle: string
  selected: boolean
  onToggle: () => void
}) {
  const [clauseCopied, setClauseCopied] = useState(false)
  const badge = STATUS_BADGE[result.status]
  const canPrompt = result.review_level !== 'confirmed'

  const handleQuickCopy = async () => {
    const msg = buildClauseClientMessage(contractTitle, result)
    const ok = await copyClipboard(msg)
    if (ok) {
      setClauseCopied(true)
      showToast(`«${result.title}» 전달 문구를 복사했어요.`, { tone: 'info' })
      window.setTimeout(() => setClauseCopied(false), 1600)
    } else {
      showToast('클립보드 복사에 실패했어요.', { tone: 'warning' })
    }
  }

  return (
    <article className={`card result-card analysis-clause-card level-${result.review_level}`}>
      <div className="analysis-clause-head">
        <div className="analysis-clause-title-wrap">
          <span className={`analysis-level-icon is-${result.review_level}`} aria-hidden="true">
            {result.review_level === 'caution' ? (
              <AlertTriangle size={15} strokeWidth={2} />
            ) : result.review_level === 'needs_check' ? (
              <HelpCircle size={15} strokeWidth={2} />
            ) : (
              <CheckCircle2 size={15} strokeWidth={2} />
            )}
          </span>
          <h3 className="result-title">{result.title}</h3>
        </div>
        <span className="badge-group">
          {isMustTalk(result) && <span className="badge badge-red">꼭 협의</span>}
          <span className={badge.className}>{badge.label}</span>
        </span>
      </div>

      {result.explanation && <p className="result-text">{result.explanation}</p>}

      {result.status === 'not_found' ? (
        <blockquote className="evidence analysis-evidence">
          <span>검토 범위 · 계약서 전체</span>
          <span className="muted small">미발견은 제공된 문서에서 해당 내용을 확인하지 못했다는 뜻이에요.</span>
        </blockquote>
      ) : (
        result.evidence.map((ev) => (
          <blockquote
            key={ev.block_key}
            className={ev.valid ? 'evidence analysis-evidence' : 'evidence analysis-evidence is-invalid'}
          >
            <span>&ldquo;{ev.quote}&rdquo;</span>
            <span className="analysis-evidence-meta">
              <span className="analysis-page-mono">원문 {ev.page_no}쪽</span>
              {ev.valid ? (
                <Link
                  to={`/contracts/${contractId}?page=${ev.page_no}&block=${ev.block_key}`}
                  className="analysis-evidence-link"
                >
                  <span>원문 보기</span>
                  <ExternalLink size={12} strokeWidth={2} aria-hidden="true" />
                </Link>
              ) : (
                <span className="muted small">원문에서 이 문장을 찾지 못했어요. 직접 확인해 주세요.</span>
              )}
            </span>
          </blockquote>
        ))
      )}

      {result.validation_status === 'failed' && result.evidence.length === 0 && result.status !== 'not_found' && (
        <p className="field-error small">분석 결과의 근거가 확인되지 않아 확정하지 않았어요. 원문을 직접 확인해 주세요.</p>
      )}
      {result.user_action && <p className="analysis-action-hint">{result.user_action}</p>}
      {result.suggestion && result.review_level !== 'confirmed' && (
        <div className="analysis-suggestion-box">
          <span className="analysis-suggestion-label">추천 수정 방향</span>
          <p>{result.suggestion}</p>
        </div>
      )}

      <div className="result-foot analysis-clause-foot">
        <span className="muted small analysis-rule-tag">
          {result.rule_title} · {result.rule_id}
        </span>
        {canPrompt && (
          <div className="analysis-clause-actions">
            <button type="button" className="analysis-quick-copy" onClick={() => void handleQuickCopy()}>
              {clauseCopied ? (
                <>
                  <Check size={13} strokeWidth={2.2} aria-hidden="true" />
                  <span>복사됨</span>
                </>
              ) : (
                <>
                  <Copy size={13} strokeWidth={1.8} aria-hidden="true" />
                  <span>문구 복사</span>
                </>
              )}
            </button>
            <label className="checkbox include-check">
              <input type="checkbox" checked={selected} onChange={onToggle} />
              수정 요청에 포함
            </label>
          </div>
        )}
      </div>
    </article>
  )
}

/** 06 계약서 분석 결과 (Stitch ai_1 톤 · 클라이언트 전달용 + AI 재작성용 듀얼 패널) */
export function AnalysisPage() {
  const { contractId = '' } = useParams()
  const contract = useContract(contractId)
  const view = useAnalysis(contractId)
  const prompt = useRevisionPrompt(contractId)
  const [filter, setFilter] = useState<Filter>('all')
  const [draftMode, setDraftMode] = useState<DraftMode>('client')
  const [selected, setSelected] = useState<Set<string> | null>(null)
  const [copiedMode, setCopiedMode] = useState<DraftMode | null>(null)

  const analysis = view.data?.analysis ?? null

  const sorted = useMemo(() => {
    if (!analysis) return []
    return [...analysis.results].sort((a, b) => {
      const aMust = isMustTalk(a)
      const bMust = isMustTalk(b)
      if (aMust !== bMust) return aMust ? -1 : 1
      return (IMPORTANCE_ORDER[a.importance] ?? 1) - (IMPORTANCE_ORDER[b.importance] ?? 1)
    })
  }, [analysis])

  const reviewableIds = useMemo(
    () => sorted.filter((r) => r.review_level !== 'confirmed').map((r) => r.id),
    [sorted],
  )

  if (view.isPending || contract.isPending) return <Loading />
  if (view.isError) return <LoadError error={view.error} onRetry={() => void view.refetch()} />
  if (contract.isError) return <LoadError error={contract.error} onRetry={() => void contract.refetch()} />

  if (!analysis) {
    return (
      <div className="card">
        <EmptyState title="아직 분석 결과가 없어요.">
          <Link to={`/contracts/${contractId}`} className="btn btn-secondary">
            계약서에서 분석 시작하기
          </Link>
        </EmptyState>
      </div>
    )
  }

  // 처음에는 주의·확인 필요 항목을 모두 골라 둔다
  const defaultSelected = new Set(reviewableIds)
  const picked = selected ?? defaultSelected

  const toggle = (id: string) => {
    const next = new Set(picked)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setSelected(next)
    prompt.reset()
    setCopiedMode(null)
  }

  const toggleAllReviewable = () => {
    const allPicked = reviewableIds.length > 0 && reviewableIds.every((id) => picked.has(id))
    setSelected(allPicked ? new Set() : new Set(reviewableIds))
    prompt.reset()
    setCopiedMode(null)
  }

  const c = contract.data
  const counts = analysis.counts
  const items = sorted.filter((r) => filter === 'all' || r.review_level === filter)
  const pickedResults = sorted.filter((r) => picked.has(r.id))
  const mustTalk = analysis.results.filter(isMustTalk).length
  const needsCheck = counts.caution + counts.needs_check - mustTalk
  const allReviewablePicked = reviewableIds.length > 0 && reviewableIds.every((id) => picked.has(id))

  const clientDraftText = buildCombinedClientDraft(c.title, pickedResults)

  const handleCopyDraft = async () => {
    const text = draftMode === 'client' ? clientDraftText : prompt.data?.prompt ?? ''
    if (!text) return
    const ok = await copyClipboard(text, 'revision-prompt')
    if (ok) {
      setCopiedMode(draftMode)
      showToast(
        draftMode === 'client' ? '클라이언트 전달 문구를 복사했어요.' : 'AI 재작성용 요청 문구를 복사했어요.',
        { tone: 'info' },
      )
      window.setTimeout(() => setCopiedMode(null), 1800)
    }
  }

  const filterTabs: { value: Filter; label: string; count: number }[] = [
    { value: 'all', label: '전체', count: counts.total },
    { value: 'caution', label: '주의', count: counts.caution },
    { value: 'needs_check', label: '확인 필요', count: counts.needs_check },
    { value: 'confirmed', label: '확인됨', count: counts.confirmed },
  ]

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">
            <Link to={`/contracts/${contractId}`}>계약서</Link> / AI 검토 결과
          </p>
          <h1 className="page-title">{c.title}</h1>
          <div className="analysis-meta-strip">
            <span className="analysis-meta-chip">{JOB_TYPE_SHORT[analysis.job_type]} 기준</span>
            <span className="analysis-meta-chip">AI 모델 · {analysis.model_id}</span>
            <span className="analysis-meta-chip is-mono">v{c.version_no}</span>
            {analysis.analyzed_at && (
              <span className="analysis-meta-chip is-mono">{formatFullDate(localDateOf(analysis.analyzed_at))}</span>
            )}
          </div>
        </div>
        <div className="head-actions">
          <Link to={`/contracts/${contractId}`} className="btn btn-secondary">
            <RotateCcw size={15} strokeWidth={1.8} aria-hidden="true" />
            <span>다시 분석</span>
          </Link>
          {c.project_id ? (
            <Link to={`/projects/${c.project_id}`} className="btn btn-primary">
              <span>연결된 프로젝트</span>
              <ArrowRight size={15} strokeWidth={2} aria-hidden="true" />
            </Link>
          ) : (
            <Link to={`/contracts/${contractId}/project`} className="btn btn-primary">
              <FolderPlus size={15} strokeWidth={1.9} aria-hidden="true" />
              <span>프로젝트 초안 만들기</span>
            </Link>
          )}
        </div>
      </div>

      <section className="card analysis-summary-banner" aria-label="검토 요약">
        <div className="analysis-summary-copy">
          <span className="ai-briefing-badge">
            <Sparkles size={13} strokeWidth={2} aria-hidden="true" />
            <span>검토 요약</span>
          </span>
          <h2 className="analysis-summary-title">
            {mustTalk > 0
              ? `꼭 협의할 조건이 ${mustTalk}개 있어요${needsCheck > 0 ? ` · 확인해 볼 조건 ${needsCheck}개` : ''}`
              : needsCheck > 0
                ? `확인해 볼 조건이 ${needsCheck}개 있어요`
                : '확인이 필요한 조건이 없어요'}
          </h2>
          <p className="muted small" style={{ margin: 0 }}>
            &ldquo;꼭 협의&rdquo;는 금액·권리처럼 중요한 항목이에요. 원문 근거를 확인한 뒤 오른쪽에서 바로 보낼 문구를 복사하세요.
          </p>
        </div>

        <div className="analysis-stat-group" role="group" aria-label="위험도별 바로 필터">
          <button
            type="button"
            className={`analysis-stat-pill is-caution${filter === 'caution' ? ' is-selected' : ''}`}
            onClick={() => setFilter(filter === 'caution' ? 'all' : 'caution')}
          >
            <span className="analysis-stat-num">{counts.caution}</span>
            <span className="analysis-stat-label">주의</span>
          </button>
          <button
            type="button"
            className={`analysis-stat-pill is-check${filter === 'needs_check' ? ' is-selected' : ''}`}
            onClick={() => setFilter(filter === 'needs_check' ? 'all' : 'needs_check')}
          >
            <span className="analysis-stat-num">{counts.needs_check}</span>
            <span className="analysis-stat-label">확인 필요</span>
          </button>
          <button
            type="button"
            className={`analysis-stat-pill is-ok${filter === 'confirmed' ? ' is-selected' : ''}`}
            onClick={() => setFilter(filter === 'confirmed' ? 'all' : 'confirmed')}
          >
            <span className="analysis-stat-num">{counts.confirmed}</span>
            <span className="analysis-stat-label">확인됨</span>
          </button>
        </div>
      </section>

      <div className="contract-layout analysis-layout">
        <div>
          <div className="analysis-toolbar">
            <div className="focus-segmented" role="tablist" aria-label="검토 결과 필터">
              {filterTabs.map((tab) => {
                const active = filter === tab.value
                return (
                  <button
                    key={tab.value}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    className={`focus-seg-btn${active ? ' is-active' : ''}`}
                    onClick={() => setFilter(tab.value)}
                  >
                    {active && (
                      <motion.span
                        layoutId="analysis-filter-bg"
                        className="focus-seg-bg"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                      />
                    )}
                    <span className="focus-seg-label">
                      {tab.label} <span className="focus-seg-count">({tab.count})</span>
                    </span>
                  </button>
                )
              })}
            </div>

            {reviewableIds.length > 0 && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={toggleAllReviewable}>
                {allReviewablePicked ? '선택 해제' : `검토 항목 전체 선택 (${reviewableIds.length})`}
              </button>
            )}
          </div>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={filter}
              className="stack"
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={{ duration: 0.15, ease: 'easeOut' }}
            >
              {items.map((r) => (
                <ResultCard
                  key={r.id}
                  result={r}
                  contractId={contractId}
                  contractTitle={c.title}
                  selected={picked.has(r.id)}
                  onToggle={() => toggle(r.id)}
                />
              ))}
              {items.length === 0 && <EmptyState title="해당하는 항목이 없어요." />}
            </motion.div>
          </AnimatePresence>
        </div>

        <aside className="contract-side">
          <section className="card analysis-draft-panel" aria-labelledby="prompt-title">
            <div className="analysis-draft-head">
              <div>
                <h2 id="prompt-title" className="card-title">
                  수정 요청 문구
                </h2>
                <p className="muted small" style={{ margin: '4px 0 0' }}>
                  선택한 검토 항목 <strong className="mono-num">{picked.size}건</strong>을 반영합니다.
                </p>
              </div>
            </div>

            <div className="focus-segmented analysis-mode-tabs" role="tablist" aria-label="문구 형식 선택">
              <button
                type="button"
                role="tab"
                aria-selected={draftMode === 'client'}
                className={`focus-seg-btn${draftMode === 'client' ? ' is-active' : ''}`}
                onClick={() => {
                  setDraftMode('client')
                  setCopiedMode(null)
                }}
              >
                {draftMode === 'client' && (
                  <motion.span
                    layoutId="analysis-draft-mode-bg"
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
                onClick={() => {
                  setDraftMode('ai')
                  setCopiedMode(null)
                }}
              >
                {draftMode === 'ai' && (
                  <motion.span
                    layoutId="analysis-draft-mode-bg"
                    className="focus-seg-bg"
                    transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                  />
                )}
                <span className="focus-seg-label">AI 재작성용</span>
              </button>
            </div>

            {draftMode === 'client' ? (
              <>
                {picked.size > 0 ? (
                  <textarea
                    id="revision-prompt"
                    className="input prompt-box analysis-prompt-box"
                    readOnly
                    value={clientDraftText}
                    rows={13}
                  />
                ) : (
                  <div className="prompt-placeholder muted">
                    왼쪽에서 협의할 항목을 체크하면 바로 보낼 문구가 자동으로 완성돼요.
                  </div>
                )}
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  disabled={picked.size === 0}
                  onClick={() => void handleCopyDraft()}
                >
                  {copiedMode === 'client' ? (
                    <>
                      <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                      <span>복사했어요</span>
                    </>
                  ) : (
                    <>
                      <Copy size={15} strokeWidth={1.8} aria-hidden="true" />
                      <span>전달 문구 복사</span>
                    </>
                  )}
                </button>
              </>
            ) : (
              <>
                {prompt.data ? (
                  <textarea
                    id="revision-prompt"
                    className="input prompt-box analysis-prompt-box"
                    readOnly
                    value={prompt.data.prompt}
                    rows={13}
                  />
                ) : (
                  <div className="prompt-placeholder muted">
                    원문 인용과 수정 기준을 묶은 AI 재작성용 문구를 생성해 드려요.
                  </div>
                )}
                {prompt.isError && <p className="field-error">{messageOf(prompt.error)}</p>}
                {prompt.data ? (
                  <button type="button" className="btn btn-primary btn-block" onClick={() => void handleCopyDraft()}>
                    {copiedMode === 'ai' ? (
                      <>
                        <Check size={15} strokeWidth={2.2} aria-hidden="true" />
                        <span>복사했어요</span>
                      </>
                    ) : (
                      <>
                        <Copy size={15} strokeWidth={1.8} aria-hidden="true" />
                        <span>요청 문구 복사</span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="btn btn-primary btn-block"
                    disabled={picked.size === 0 || prompt.isPending}
                    onClick={() => prompt.mutate([...picked])}
                  >
                    <Sparkles size={15} strokeWidth={1.9} aria-hidden="true" />
                    <span>{prompt.isPending ? '문구 만드는 중…' : 'AI 재작성 문구 만들기'}</span>
                  </button>
                )}
              </>
            )}

            <p className="muted small" style={{ margin: 0 }}>
              원본 계약서는 변경되지 않아요. 최종 조건은 원문을 직접 확인해 주세요.
            </p>
          </section>
        </aside>
      </div>
    </>
  )
}
