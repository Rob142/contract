import { useId, useState } from 'react'

import {
  useAiDrafts,
  useApplyAiDraft,
  useCreateChangeProposal,
  useDealEngine,
  useDecideChangeProposal,
  useGenerateAiDraft,
  useUpdateAiDraft,
  useUpdateAiSettings,
  type AiDraftItem,
  type AiEventKind,
} from '../api/dealEngine'
import { ApiError } from '../api/client'
import { messageOf } from '../api/messages'
import { formatWon } from '../lib/format'
import { Dialog } from './Dialog'

const AI_CLASS_LABEL: Record<string, string> = {
  question: '확인 질문',
  in_scope_task: '계약 범위 내 작업',
  out_of_scope_change: '추가 요청 후보',
  status_report: '진행 보고',
  billing_note: '청구 안내',
  quote_clause: '견적 조건',
  material_followup: '자료 요청',
  action_task: '후속 작업',
  open_question: '확인할 질문',
  scope_change_candidate: '추가 요청 후보',
}

const AI_EVENT_LABEL = {
  feedback_scope_triage: '피드백 범위 분류',
  inquiry_questions: '누락 자료 질문 만들기',
  schedule_status_report: '진행 보고 초안',
  billing_readiness_explain: '청구 안내 초안',
  quote_draft: '견적·조건 초안',
  material_gap_check: '빠진 자료 확인',
  meeting_notes_summary: '회의록 정리',
  requirements_to_tasks: '요구서 → 칸반·달력',
} satisfies Record<AiEventKind, string>

const AI_QUICK_EVENTS = [
  'feedback_scope_triage',
  'inquiry_questions',
  'schedule_status_report',
  'billing_readiness_explain',
  'quote_draft',
  'material_gap_check',
] as const satisfies readonly AiEventKind[]

/** 프로젝트 상세의 'AI 매니저' 모달: 협의·피드백·보고·회의록 초안을 생성하고 검토 후 반영한다. */
export function ProjectAiManagerDialog({
  projectId,
  open,
  onClose,
}: {
  projectId: string
  open: boolean
  onClose: () => void
}) {
  const aiDrafts = useAiDrafts(projectId, open)
  const updateAiSettings = useUpdateAiSettings(projectId)
  const genAiDraft = useGenerateAiDraft(projectId)
  const patchAiDraft = useUpdateAiDraft(projectId)
  const applyAiDraft = useApplyAiDraft(projectId)

  const [feedback, setFeedback] = useState('')
  const [errMsg, setErrMsg] = useState('')
  const [draftEdits, setDraftEdits] = useState<Record<string, AiDraftItem[]>>({})
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null)
  const [meetingInput, setMeetingInput] = useState({ projectId, text: '' })
  const meetingInputId = useId()
  const meetingText = meetingInput.projectId === projectId ? meetingInput.text : ''

  const runAction = async (fn: () => Promise<unknown>, okText: string) => {
    setErrMsg('')
    setFeedback('')
    try {
      const result = await fn()
      const draft = result as { items?: unknown[]; summary?: string } | undefined
      setFeedback(draft?.items?.length === 0 ? (draft.summary || '추가할 내용이 없어요.') : okText)
    } catch (e) {
      setErrMsg(messageOf(e))
    }
  }

  return (
    <Dialog open={open} onClose={onClose} title="AI 매니저" wide>
      <div className="de-section de-ai-section">
        <p className="muted small" style={{ marginTop: 0 }}>
          피드백 분류, 자료 요청, 진행 보고, 회의록 초안을 만들어 드려요. 확인 후 반영돼요.
        </p>

        {feedback && (
          <p className="de-banner de-banner-ok" role="status">
            {feedback}
          </p>
        )}
        {errMsg && (
          <p className="de-banner de-banner-err" role="alert">
            {errMsg}
          </p>
        )}

        <div className="row de-ai-actions">
          {AI_QUICK_EVENTS.map((kind) => (
            <button
              key={kind}
              type="button"
              className="btn btn-secondary"
              disabled={genAiDraft.isPending}
              onClick={() =>
                void runAction(
                  () => genAiDraft.mutateAsync({ event_kind: kind }),
                  `${AI_EVENT_LABEL[kind]} 초안을 만들었어요. 아래에서 확인해 주세요.`,
                )
              }
            >
              {AI_EVENT_LABEL[kind]}
            </button>
          ))}
        </div>

        <form
          className="de-inline-form de-ai-meeting"
          onSubmit={(e) => {
            e.preventDefault()
            if (!meetingText.trim() || genAiDraft.isPending) return
            void runAction(async () => {
              await genAiDraft.mutateAsync({ event_kind: 'meeting_notes_summary', source_text: meetingText })
              setMeetingInput((current) => (current.projectId === projectId ? { projectId, text: '' } : current))
            }, '회의록 정리 초안을 만들었어요. 아래에서 확인해 주세요.')
          }}
        >
          <label htmlFor={meetingInputId}>회의록 · 대화 내용 정리</label>
          <textarea
            id={meetingInputId}
            className="input"
            rows={3}
            maxLength={12_000}
            required
            aria-describedby={`${meetingInputId}-hint`}
            value={meetingText}
            disabled={genAiDraft.isPending}
            onChange={(e) => setMeetingInput({ projectId, text: e.target.value })}
          />
          <p id={`${meetingInputId}-hint`} className="muted small">
            입력한 내용만 사용하며, 외부 AI 전송 전 이메일·연락처·계좌번호는 자동으로 가려집니다.
          </p>
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={!meetingText.trim() || genAiDraft.isPending}>
              {AI_EVENT_LABEL.meeting_notes_summary}
            </button>
            {genAiDraft.isPending && (
              <span role="status" className="muted small">
                초안을 만드는 중…
              </span>
            )}
          </div>
        </form>

        <div className="de-ai-bar">
          <label className="row" style={{ cursor: 'pointer' }}>
            <input
              type="checkbox"
              checked={Boolean(aiDrafts.data?.ai_external_enabled)}
              disabled={!aiDrafts.data || updateAiSettings.isPending}
              onChange={(e) =>
                void runAction(
                  () =>
                    updateAiSettings.mutateAsync({
                      ai_external_enabled: e.target.checked,
                      ai_call_budget: aiDrafts.data?.ai_call_budget ?? 20,
                    }),
                  e.target.checked
                    ? '외부 AI 모델 사용을 켰어요.'
                    : '외부 AI 전송을 끄고 기본 규칙 초안으로 전환했어요.',
                )
              }
            />
            <span>피드백·보고 등 초안에 AI 사용</span>
          </label>
          <span className="muted small">
            사용 횟수 {aiDrafts.data?.ai_calls_used ?? 0} / {aiDrafts.data?.ai_call_budget ?? 20}
          </span>
        </div>
        <p className="muted small">요구서 파일·텍스트 분석은 전송할 때 별도로 실행되며, AI 분석 시 2크레딧이 사용돼요.</p>

        {aiDrafts.isPending && (
          <p role="status" className="muted small">
            만든 초안을 불러오는 중…
          </p>
        )}
        {aiDrafts.isError && (
          <div className="row">
            <p role="alert" className="muted small">
              초안 목록을 불러오지 못했어요.
            </p>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={aiDrafts.isFetching}
              onClick={() => void aiDrafts.refetch()}
            >
              다시 불러오기
            </button>
          </div>
        )}
        {aiDrafts.data?.drafts.length === 0 && (
          <p className="muted small">아직 만든 초안이 없어요.</p>
        )}
        {aiDrafts.data && aiDrafts.data.drafts.length > 0 && (
          <ul className="de-list">
            {aiDrafts.data.drafts.map((dr) => {
              const isActionable = ['suggested', 'edited'].includes(dr.status)
              const localItems = draftEdits[dr.id] ?? dr.items
              const selectedIds = localItems.filter((x) => x.selected).map((x) => x.id)
              const isEditing = editingDraftId === dr.id
              const setLocalItem = (itemId: string, patch: Partial<AiDraftItem>) => {
                setDraftEdits((prev) => ({
                  ...prev,
                  [dr.id]: (prev[dr.id] ?? dr.items).map((it) => (it.id === itemId ? { ...it, ...patch } : it)),
                }))
              }
              return (
                <li key={dr.id} className="de-item de-item-col">
                  <div className="de-item-top">
                    <span className="de-kind-tag">{AI_EVENT_LABEL[dr.event_kind] ?? dr.event_kind}</span>
                    <span
                      className={
                        dr.status === 'applied'
                          ? 'de-pill de-pill-ok'
                          : dr.status === 'stale'
                            ? 'de-pill de-pill-danger'
                            : 'de-pill de-pill-info'
                      }
                    >
                      {dr.status === 'stale'
                        ? '내용 변경됨 (재생성 권장)'
                        : dr.status === 'applied'
                          ? '반영됨'
                          : dr.status === 'dismissed'
                            ? '무시됨'
                            : dr.status === 'edited'
                              ? '수정됨 · 검토 대기'
                              : '검토 대기'}
                    </span>
                  </div>
                  <strong>{dr.summary}</strong>

                  {localItems.length > 0 && (
                    <ul className="de-ai-items">
                      {localItems.map((it) => (
                        <li key={it.id} style={{ display: 'grid', gap: 6 }}>
                          <label
                            className="row"
                            style={{ alignItems: 'center', gap: 8, cursor: isActionable ? 'pointer' : 'default' }}
                          >
                            {isActionable && (
                              <input
                                type="checkbox"
                                aria-label={`${it.title} 반영 선택`}
                                checked={Boolean(it.selected)}
                                onChange={(e) => setLocalItem(it.id, { selected: e.target.checked })}
                              />
                            )}
                            <span className="de-kind-tag">
                              {AI_CLASS_LABEL[it.classification] ?? it.classification}
                            </span>
                            {it.deadline && <span className="de-kind-tag">기한: {it.deadline}</span>}
                            {!isEditing && (
                              <>
                                <strong>{it.title}</strong>
                                <span className="muted small">: {it.rationale}</span>
                              </>
                            )}
                          </label>
                          {isActionable && isEditing && (
                            <div className="de-inline-form" style={{ margin: '2px 0 6px 24px' }}>
                              <input
                                className="input"
                                aria-label="초안 항목 제목"
                                value={it.title}
                                onChange={(e) => setLocalItem(it.id, { title: e.target.value })}
                              />
                              <input
                                className="input"
                                aria-label="초안 항목 내용"
                                value={it.rationale}
                                onChange={(e) => setLocalItem(it.id, { rationale: e.target.value })}
                              />
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}

                  {isActionable && (
                    <div className="row" style={{ marginTop: 8, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={
                          applyAiDraft.isPending ||
                          patchAiDraft.isPending ||
                          (localItems.length > 0 && selectedIds.length === 0)
                        }
                        onClick={() =>
                          void runAction(async () => {
                            if (draftEdits[dr.id]) {
                              await patchAiDraft.mutateAsync({
                                draftId: dr.id,
                                status: 'edited',
                                items: localItems,
                              })
                            }
                            await applyAiDraft.mutateAsync({
                              draftId: dr.id,
                              selected_item_ids: selectedIds,
                            })
                            setEditingDraftId(null)
                            setDraftEdits((prev) => {
                              const next = { ...prev }
                              delete next[dr.id]
                              return next
                            })
                          }, `선택한 항목 ${selectedIds.length}건을 반영했어요.`)
                        }
                      >
                        {localItems.length > 0 ? `선택한 ${selectedIds.length}건 반영` : '검토 후 반영'}
                      </button>
                      {localItems.length > 0 && (
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={patchAiDraft.isPending}
                          onClick={() => {
                            if (isEditing) {
                              void runAction(async () => {
                                await patchAiDraft.mutateAsync({
                                  draftId: dr.id,
                                  status: 'edited',
                                  items: localItems,
                                })
                                setEditingDraftId(null)
                              }, '수정한 초안을 저장했어요.')
                            } else {
                              setEditingDraftId(dr.id)
                            }
                          }}
                        >
                          {isEditing ? '수정 저장' : '문구 편집'}
                        </button>
                      )}
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={patchAiDraft.isPending}
                        onClick={() =>
                          void runAction(
                            () => patchAiDraft.mutateAsync({ draftId: dr.id, status: 'dismissed' }),
                            '초안을 숨겼어요.',
                          )
                        }
                      >
                        무시
                      </button>
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </div>
    </Dialog>
  )
}

/** 청구·계약 탭 안에 들어가는 '추가 요청 · 변경 협의' 카드 */
export function ChangeProposalsCard({ projectId }: { projectId: string }) {
  const engine = useDealEngine(projectId)
  const createChange = useCreateChangeProposal(projectId)
  const decideChange = useDecideChangeProposal(projectId)

  const [showAdd, setShowAdd] = useState(false)
  const [title, setTitle] = useState('')
  const [afterScope, setAfterScope] = useState('')
  const [reason, setReason] = useState('')
  const [delta, setDelta] = useState('0')
  const [days, setDays] = useState('0')
  const [feedback, setFeedback] = useState('')
  const [errMsg, setErrMsg] = useState('')

  const d = engine.data
  if (!d) return null

  const { is_owner: isOwner, can_terms: canTerms, can_finance: canFinance } = d.viewer_permissions
  const activeScope = d.scope_versions.find((sv) => sv.id === d.active_scope_version_id)

  const runAction = async (fn: () => Promise<unknown>, okText: string) => {
    setErrMsg('')
    setFeedback('')
    try {
      await fn()
      setFeedback(okText)
    } catch (e) {
      setErrMsg(e instanceof ApiError && e.status === 409
        ? e.code === 'scope_version_conflict'
          ? '합의한 작업 범위가 바뀌었어요. 최신 작업 범위를 다시 확인해 주세요.'
          : e.code === 'change_already_decided'
            ? '이미 처리된 제안이에요. 최신 결과를 확인해 주세요.'
            : '제안이 바뀌었어요. 최신 내용을 다시 확인해 주세요.'
        : messageOf(e))
    }
  }

  return (
    <section className="card" style={{ marginTop: 20 }} aria-label="추가 요청 및 변경 협의">
      <div className="card-head">
        <h2 className="card-title">추가 요청 · 변경 협의</h2>
        {isOwner && (
          <button type="button" className="btn btn-secondary" onClick={() => setShowAdd((v) => !v)}>
            {showAdd ? '닫기' : '+ 추가 요청 기록'}
          </button>
        )}
      </div>

      {feedback && (
        <p className="de-banner de-banner-ok" role="status">
          {feedback}
        </p>
      )}
      {errMsg && (
        <p className="de-banner de-banner-err" role="alert">
          {errMsg}
        </p>
      )}

      {showAdd && isOwner && (
        <form
          className="de-inline-form"
          onSubmit={(e) => {
            e.preventDefault()
            if (!title.trim() || !afterScope.trim()) return
            void runAction(async () => {
              await createChange.mutateAsync({
                title: title.trim(),
                reason: reason.trim(),
                before_scope: activeScope?.scope_summary ?? d.project_name,
                after_scope: afterScope.trim(),
                amount_delta: delta || '0',
                due_date_delta_days: Number(days || 0),
              })
              setTitle('')
              setAfterScope('')
              setReason('')
              setDelta('0')
              setDays('0')
              setShowAdd(false)
            }, '추가 요청 협의안을 등록했어요.')
          }}
        >
          <div className="de-form-row">
            <input
              className="input"
              placeholder="추가 요청 제목 (예: 상세페이지 2장 추가)"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
            />
            <input
              className="input"
              type="number"
              placeholder="추가 금액(원)"
              value={delta}
              onChange={(e) => setDelta(e.target.value)}
            />
            <input
              className="input"
              type="number"
              placeholder="납기 연장(일)"
              value={days}
              onChange={(e) => setDays(e.target.value)}
            />
          </div>
          <input
            className="input"
            placeholder="변경 후 작업 내용"
            value={afterScope}
            onChange={(e) => setAfterScope(e.target.value)}
            required
          />
          <input
            className="input"
            placeholder="사유 (선택)"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
          />
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={createChange.isPending}>
              협의안 보내기
            </button>
          </div>
        </form>
      )}

      {d.change_proposals.length === 0 ? (
        <p className="muted small" style={{ margin: 0 }}>
          아직 등록된 추가 요청이나 변경 협의가 없어요.
        </p>
      ) : (
        <ul className="de-list">
          {d.change_proposals.map((cp) => {
            const canSeeAmount = canFinance && cp.amount_delta != null
            const needsFinance = !('has_amount_change' in cp) || cp.has_amount_change !== false
            const canDecide = !needsFinance || canFinance
            const scopeChanged = Boolean(d.active_scope_version_id && cp.base_scope_version_id !== d.active_scope_version_id)
            return (
              <li key={cp.id} className="de-item">
                <div className="de-item-main">
                  <div className="de-item-top">
                    <span className="de-kind-tag">#{cp.seq}</span>
                    <strong>{cp.title}</strong>
                    <span
                      className={
                        cp.status === 'accepted'
                          ? 'de-pill de-pill-ok'
                          : cp.status === 'proposed'
                            ? 'de-pill de-pill-warn'
                            : 'de-pill de-pill-neutral'
                      }
                    >
                      {cp.status === 'accepted'
                        ? '합의 완료'
                        : cp.status === 'proposed'
                          ? '합의 대기'
                          : cp.status === 'rejected'
                            ? '거절됨'
                            : '철회됨'}
                    </span>
                  </div>
                  <p className="muted small">
                    {canSeeAmount ? `추가 금액 ${formatWon(cp.amount_delta)} · ` : ''}
                    납기 {cp.due_date_delta_days >= 0 ? `+${cp.due_date_delta_days}` : cp.due_date_delta_days}일
                    {cp.reason ? ` · ${cp.reason}` : ''}
                  </p>
                  <p className="de-diff">변경 내용: {cp.after_scope}</p>
                </div>
                {cp.status === 'proposed' && !isOwner && canTerms && (
                  <div className="de-item-actions">
                    <button
                      type="button"
                      className="btn btn-primary"
                      disabled={!canDecide || scopeChanged || decideChange.isPending}
                      onClick={() =>
                        void runAction(
                          () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'accepted' }),
                          '추가 요청 조건에 합의했어요.',
                        )
                      }
                    >
                      조건·비용 합의
                    </button>
                    {!canDecide && <p className="muted small">금액이 바뀌는 요청은 재무 권한이 있는 담당자만 합의하거나 거절할 수 있어요.</p>}
                    {canDecide && scopeChanged && <p className="muted small">작업 범위가 바뀌었어요. 새 제안을 확인해 주세요.</p>}
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!canDecide || decideChange.isPending}
                      onClick={() =>
                        void runAction(
                          () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'rejected' }),
                          '추가 요청을 거절했어요.',
                        )
                      }
                    >
                      거절
                    </button>
                  </div>
                )}
                {cp.status === 'proposed' && isOwner && (
                  <div className="de-item-actions">
                    <button
                      type="button"
                      className="btn btn-secondary"
                      disabled={!canDecide || decideChange.isPending}
                      onClick={() =>
                        void runAction(
                          () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'withdrawn' }),
                          '추가 요청을 철회했어요.',
                        )
                      }
                    >
                      철회
                    </button>
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
