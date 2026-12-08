import { useId, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router'

import { CustomSelect } from '@/components/ui/custom-select'
import {
  useAiDrafts,
  useApplyAiDraft,
  useCloseSettlement,
  useCloseWork,
  useConfirmMaterial,
  useCreateChangeProposal,
  useCreateObligation,
  useDealEngine,
  useDecideChangeProposal,
  useDecideManagerRecovery,
  useDraftEntitlementInvoice,
  useGenerateAiDraft,
  useProjectRecovery,
  useRecordExternalConflict,
  useResolveExternalConflict,
  useSubmitMaterial,
  useUpdateAiDraft,
  useUpdateAiSettings,
  useUpdateMemberPermissions,
  type AiDraftItem,
  type AiEventKind,
  type EntitlementItem,
  type ObligationItem,
} from '../api/dealEngine'
import { messageOf } from '../api/messages'
import { formatWon } from '../lib/format'

type SubTab = 'obligations' | 'changes' | 'billing' | 'closure' | 'ai'

const ENGINE_TABS = {
  obligations: 'obligations',
  changes: 'changes',
  entitlements: 'billing',
  governance: 'closure',
  ai: 'ai',
} as const satisfies Record<string, SubTab>

const OB_KIND_LABEL: Record<string, string> = {
  deliverable: '결과물',
  material: '사전 자료',
  session: '세션·강의',
  handover: '인수인계',
}

const OB_STATUS_META: Record<string, { label: string; cls: string }> = {
  pending: { label: '대기', cls: 'de-pill de-pill-neutral' },
  requested: { label: '자료 요청됨', cls: 'de-pill de-pill-warn' },
  submitted: { label: '확인 대기', cls: 'de-pill de-pill-info' },
  needs_more: { label: '보완 필요', cls: 'de-pill de-pill-danger' },
  sufficient: { label: '자료 충분', cls: 'de-pill de-pill-ok' },
  changes_requested: { label: '수정 요청', cls: 'de-pill de-pill-warn' },
  recheck_required: { label: '재검수 필요', cls: 'de-pill de-pill-warn' },
  approved: { label: '승인 완료', cls: 'de-pill de-pill-ok' },
  verified: { label: '사실 확인됨', cls: 'de-pill de-pill-ok' },
}

const ELIG_META: Record<EntitlementItem['eligibility_status'], { label: string; cls: string }> = {
  eligible: { label: '청구 가능', cls: 'de-pill de-pill-ok' },
  blocked: { label: '차단됨', cls: 'de-pill de-pill-danger' },
  partially_billed: { label: '일부 청구', cls: 'de-pill de-pill-info' },
  exhausted: { label: '청구 완료', cls: 'de-pill de-pill-neutral' },
}

const LIFECYCLE_LABEL: Record<string, string> = {
  preparing: '착수 준비 · 자료 대기',
  active: '작업 진행 중',
  work_closed: '작업 종결 (정산 진행)',
  closed: '작업·정산 전체 종결',
  suspended: '분쟁 보류',
  terminated: '중도 해지',
}

const AI_CLASS_LABEL: Record<string, string> = {
  question: '확인 질문',
  in_scope_task: '범위 내 작업',
  out_of_scope_change: '추가 변경 후보',
  status_report: '진행 보고',
  billing_note: '청구 근거',
  quote_clause: '견적 조건',
  material_followup: '자료 보완 요청',
  action_task: '후속 작업',
  open_question: '미결 질문',
  scope_change_candidate: '범위 변경 후보',
}

const AI_EVENT_LABEL = {
  feedback_scope_triage: '피드백 범위 분류',
  inquiry_questions: '누락 질문 생성',
  schedule_status_report: '진행 보고 초안',
  billing_readiness_explain: '청구 차단 근거 설명',
  quote_draft: 'A-02 견적·조건 초안',
  material_gap_check: 'A-03 자료 누락 확인',
  meeting_notes_summary: 'A-07 회의록·전사문 정리',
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

export function DealEnginePanel({
  projectId,
  initialSubTab = 'obligations',
}: {
  projectId: string
  initialSubTab?: SubTab
}) {
  const navigate = useNavigate()
  const engine = useDealEngine(projectId)
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTab = Object.entries(ENGINE_TABS).find(([key]) => key === searchParams.get('engine'))?.[1]
  const setSubTab = (key: keyof typeof ENGINE_TABS) => {
    const next = new URLSearchParams(searchParams)
    next.set('engine', key)
    setSearchParams(next)
  }
  const [feedback, setFeedback] = useState('')
  const [errMsg, setErrMsg] = useState('')

  // Inline creation states
  const [showAddOb, setShowAddOb] = useState(false)
  const [obKind, setObKind] = useState<'deliverable' | 'material' | 'session' | 'handover'>('deliverable')
  const [obTitle, setObTitle] = useState('')
  const [obCriteria, setObCriteria] = useState('')
  const [obAmount, setObAmount] = useState('')

  const [showAddChange, setShowAddChange] = useState(false)
  const [cpTitle, setCpTitle] = useState('')
  const [cpAfter, setCpAfter] = useState('')
  const [cpReason, setCpReason] = useState('')
  const [cpDelta, setCpDelta] = useState('0')
  const [cpDays, setCpDays] = useState('0')

  const [materialNotes, setMaterialNotes] = useState<Record<string, string>>({})

  // External PO conflict states
  const [showAddConflict, setShowAddConflict] = useState(false)
  const [conflictEntId, setConflictEntId] = useState('')
  const [conflictRef, setConflictRef] = useState('')
  const [conflictAmount, setConflictAmount] = useState('')
  const [conflictNote, setConflictNote] = useState('')

  // AI Draft per-item selection & inline editing states
  const [draftEdits, setDraftEdits] = useState<Record<string, AiDraftItem[]>>({})
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null)
  const [meetingInput, setMeetingInput] = useState({ projectId, text: '' })
  const meetingInputId = useId()
  const meetingText = meetingInput.projectId === projectId ? meetingInput.text : ''

  const createOb = useCreateObligation(projectId)
  const submitMat = useSubmitMaterial(projectId)
  const confirmMat = useConfirmMaterial(projectId)
  const createChange = useCreateChangeProposal(projectId)
  const decideChange = useDecideChangeProposal(projectId)
  const draftInv = useDraftEntitlementInvoice(projectId)
  const recordConflict = useRecordExternalConflict(projectId)
  const resolveConflict = useResolveExternalConflict(projectId)
  const closeWork = useCloseWork(projectId)
  const closeSettlement = useCloseSettlement(projectId)
  const updatePerms = useUpdateMemberPermissions(projectId)
  const decideRecovery = useDecideManagerRecovery(projectId)

  const isOwner = Boolean(engine.data?.viewer_permissions.is_owner)
  const canManage = Boolean(engine.data?.viewer_permissions.can_manage)
  const canTerms = Boolean(engine.data?.viewer_permissions.can_terms)
  const canFinance = Boolean(engine.data?.viewer_permissions.can_finance)

  const selectedTab = requestedTab ?? initialSubTab
  const subTab =
    (selectedTab === 'billing' && !canFinance) || (selectedTab === 'ai' && !isOwner)
      ? 'obligations'
      : selectedTab

  const projectRecovery = useProjectRecovery(projectId, isOwner)
  const pendingRecoveries = (projectRecovery.data ?? []).filter((r) => r.status === 'pending')

  const aiDrafts = useAiDrafts(projectId, subTab === 'ai' && isOwner)
  const aiUsage = aiDrafts.data?.usage_summary
  const updateAiSettings = useUpdateAiSettings(projectId)
  const genAiDraft = useGenerateAiDraft(projectId)
  const patchAiDraft = useUpdateAiDraft(projectId)
  const applyAiDraft = useApplyAiDraft(projectId)

  if (engine.isPending) {
    return (
      <section className="de-panel" aria-label="거래 엔진 불러오는 중">
        <p className="muted small">합의 범위와 정산 파이프라인을 불러오는 중…</p>
      </section>
    )
  }
  if (engine.error || !engine.data) {
    return null
  }

  const d = engine.data
  const activeScope = d.scope_versions[0] ?? null
  const flags = d.states.derived_flags
  const money = d.states.money_summary

  const pipelineSteps = [
    { key: 'scope', label: '1. 합의 범위', done: Boolean(activeScope) },
    { key: 'materials', label: '2. 사전 자료', done: !flags.materials_missing },
    {
      key: 'work',
      label: '3. 납품·검수',
      done:
        d.obligations.some((o) => o.kind !== 'material' && ['approved', 'verified'].includes(o.status)) ||
        Boolean(d.states.work_closed_at),
    },
    {
      key: 'billing',
      label: '4. 청구 가능',
      done:
        (money ? Number(money.eligible_to_bill_total) > 0 : false) ||
        Boolean(d.states.settlement_closed_at),
    },
    { key: 'close', label: '5. 종결·정산', done: Boolean(d.states.work_closed_at && d.states.settlement_closed_at) },
  ]

  const runAction = async (fn: () => Promise<unknown>, okText: string) => {
    setErrMsg('')
    setFeedback('')
    try {
      await fn()
      setFeedback(okText)
    } catch (e) {
      setErrMsg(messageOf(e))
    }
  }

  return (
    <section className="de-panel" aria-label="거래·합의·정산 엔진">
      <div className="de-head">
        <div>
          <p className="de-eyebrow">
            거래 엔진 · {activeScope ? `합의 범위 v${activeScope.seq}` : '초기 기준선'}
          </p>
          <h2 className="de-title">
            {LIFECYCLE_LABEL[d.states.lifecycle] ?? d.states.lifecycle}
          </h2>
        </div>
        <div className="de-flags">
          {flags.materials_missing && <span className="de-pill de-pill-warn">자료 대기</span>}
          {flags.awaiting_review && <span className="de-pill de-pill-info">검수 대기</span>}
          {flags.overdue_review && <span className="de-pill de-pill-danger">검수 기한 경과</span>}
          {flags.pending_changes && <span className="de-pill de-pill-warn">변경 합의 대기</span>}
          {flags.external_conflict && <span className="de-pill de-pill-danger">외부 금액 충돌</span>}
          {pendingRecoveries.length > 0 && (
            <span className="de-pill de-pill-warn">담당자 복구 요청 {pendingRecoveries.length}건</span>
          )}
          {money && Number(money.eligible_to_bill_total) > 0 && (
            <span className="de-pill de-pill-ok">청구 가능 항목 있음</span>
          )}
          {d.states.work_closed_at && <span className="de-pill de-pill-neutral">작업 종결</span>}
          {d.states.settlement_closed_at && <span className="de-pill de-pill-ok">정산 종결</span>}
        </div>
      </div>

      {/* Settlement Pipeline Strip */}
      <ol className="de-pipeline" aria-label="프로젝트 정산 단계">
        {pipelineSteps.map((step) => (
          <li key={step.key} className={step.done ? 'de-step is-done' : 'de-step'}>
            <span className="de-step-dot" aria-hidden="true">{step.done ? '✓' : '·'}</span>
            <span>{step.label}</span>
          </li>
        ))}
      </ol>

      {/* Money summary strip (only visible with can_finance) */}
      {money && (
        <div className="de-money-grid">
          <div className="de-metric">
            <span>합의 총액</span>
            <strong>{formatWon(money.contract_total)}</strong>
          </div>
          <div className="de-metric">
            <span>청구 가능 잔액</span>
            <strong className="de-text-ok">{formatWon(money.eligible_to_bill_total)}</strong>
          </div>
          <div className="de-metric">
            <span>요건 대기 (차단)</span>
            <strong>{formatWon(money.blocked_total)}</strong>
          </div>
          <div className="de-metric">
            <span>입금 완료 / 미수금</span>
            <strong>
              {formatWon(money.paid_total)}{' '}
              <small className="muted">/ {formatWon(money.receivable_total)}</small>
            </strong>
          </div>
        </div>
      )}

      {/* Consulting Advisory Ledger */}
      {d.advisory_ledger && (
        <div className="de-ledger-bar">
          <strong>자문 원장</strong>
          <span>포함 {d.advisory_ledger.allowance_sessions}회</span>
          <span>사용 {d.advisory_ledger.used_sessions}회</span>
          <span>잔여 {d.advisory_ledger.remaining_sessions}회</span>
          {d.advisory_ledger.overage_sessions > 0 && (
            <span className="de-pill de-pill-warn">초과 +{d.advisory_ledger.overage_sessions}회</span>
          )}
          <span className="muted small">누적 {d.advisory_ledger.used_minutes}분</span>
        </div>
      )}

      {feedback && <p className="de-banner de-banner-ok" role="status">{feedback}</p>}
      {errMsg && <p className="de-banner de-banner-err" role="alert">{errMsg}</p>}

      {/* Sub-tabs */}
      <div className="de-tabs" role="tablist" aria-label="거래 엔진 세부 영역">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'obligations'}
          className={subTab === 'obligations' ? 'de-tab is-active' : 'de-tab'}
          onClick={() => setSubTab('obligations')}
        >
          의무·자료 ({d.obligations.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'changes'}
          className={subTab === 'changes' ? 'de-tab is-active' : 'de-tab'}
          onClick={() => setSubTab('changes')}
        >
          변경 합의 ({d.change_proposals.length})
        </button>
        {canFinance && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'billing'}
            className={subTab === 'billing' ? 'de-tab is-active' : 'de-tab'}
            onClick={() => setSubTab('entitlements')}
          >
            청구 자격 ({d.entitlements.length})
          </button>
        )}
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'closure'}
          className={subTab === 'closure' ? 'de-tab is-active' : 'de-tab'}
          onClick={() => setSubTab('governance')}
        >
          종결·권한{pendingRecoveries.length > 0 ? ` (${pendingRecoveries.length})` : ''}
        </button>
        {isOwner && (
          <button
            type="button"
            role="tab"
            aria-selected={subTab === 'ai'}
            className={subTab === 'ai' ? 'de-tab is-active' : 'de-tab'}
            onClick={() => setSubTab('ai')}
          >
            AI 보조 (HITL)
          </button>
        )}
      </div>

      {/* TAB 1: Obligations & Material Sufficiency */}
      {subTab === 'obligations' && (
        <div className="de-section">
          <div className="de-section-head">
            <p className="muted small">계약에서 파생된 결과물·사전 자료·인수인계 의무를 추적합니다.</p>
            {isOwner && (
              <button type="button" className="btn btn-secondary" onClick={() => setShowAddOb((v) => !v)}>
                {showAddOb ? '닫기' : '+ 의무 추가'}
              </button>
            )}
          </div>

          {showAddOb && isOwner && (
            <form
              className="de-inline-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (!obTitle.trim()) return
                void runAction(async () => {
                  await createOb.mutateAsync({
                    kind: obKind,
                    title: obTitle.trim(),
                    acceptance_criteria: obCriteria.trim(),
                    create_entitlement_amount: obAmount.trim() ? obAmount.trim() : null,
                  })
                  setObTitle('')
                  setObCriteria('')
                  setObAmount('')
                  setShowAddOb(false)
                }, '새 의무 항목을 등록했습니다.')
              }}
            >
              <div className="de-form-row">
                <CustomSelect
                  size="sm"
                  aria-label="의무 종류"
                  value={obKind}
                  onChange={(e) => setObKind(e.target.value as 'deliverable' | 'material' | 'session' | 'handover')}
                >
                  <option value="deliverable">결과물</option>
                  <option value="material">사전 자료</option>
                  <option value="session">세션·강의</option>
                  <option value="handover">인수인계</option>
                </CustomSelect>
                <input
                  className="input"
                  placeholder="의무 제목 (예: 메인 화면 최종 빌드)"
                  value={obTitle}
                  onChange={(e) => setObTitle(e.target.value)}
                  required
                />
                {obKind !== 'material' && (
                  <input
                    className="input"
                    type="number"
                    min="0"
                    placeholder="연동 청구 금액(원, 선택)"
                    value={obAmount}
                    onChange={(e) => setObAmount(e.target.value)}
                  />
                )}
              </div>
              <input
                className="input"
                placeholder="인수·검수 기준 (선택)"
                value={obCriteria}
                onChange={(e) => setObCriteria(e.target.value)}
              />
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={createOb.isPending}>
                  등록
                </button>
              </div>
            </form>
          )}

          {d.obligations.length === 0 ? (
            <p className="muted small">등록된 의무 항목이 아직 없습니다.</p>
          ) : (
            <ul className="de-list">
              {d.obligations.map((ob: ObligationItem) => {
                const st = OB_STATUS_META[ob.status] ?? { label: ob.status, cls: 'de-pill de-pill-neutral' }
                return (
                  <li key={ob.id} className="de-item">
                    <div className="de-item-main">
                      <div className="de-item-top">
                        <span className="de-kind-tag">{OB_KIND_LABEL[ob.kind] ?? ob.kind}</span>
                        <strong>{ob.title}</strong>
                        <span className={st.cls}>{st.label}</span>
                      </div>
                      {ob.acceptance_criteria && <p className="muted small">{ob.acceptance_criteria}</p>}
                      {ob.material_note && <p className="de-note-line">자료 메모: {ob.material_note}</p>}
                    </div>

                    {/* Client submits material */}
                    {!isOwner && ob.kind === 'material' && ['requested', 'needs_more', 'pending'].includes(ob.status) && (
                      <div className="de-item-actions">
                        <input
                          className="input"
                          style={{ minHeight: 36, fontSize: 13 }}
                          placeholder="자료 위치·전달 메모"
                          value={materialNotes[ob.id] ?? ''}
                          onChange={(e) => setMaterialNotes((m) => ({ ...m, [ob.id]: e.target.value }))}
                        />
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={submitMat.isPending}
                          onClick={() =>
                            void runAction(
                              () =>
                                submitMat.mutateAsync({
                                  obligationId: ob.id,
                                  note: materialNotes[ob.id] ?? '사전 자료 제출 완료',
                                }),
                              '사전 자료 제출을 기록했습니다.',
                            )
                          }
                        >
                          자료 제출 완료
                        </button>
                      </div>
                    )}

                    {/* Freelancer confirms material sufficiency */}
                    {isOwner && ob.kind === 'material' && ob.status === 'submitted' && (
                      <div className="de-item-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={confirmMat.isPending}
                          onClick={() =>
                            void runAction(
                              () => confirmMat.mutateAsync({ obligationId: ob.id, decision: 'sufficient', note: '확인 완료' }),
                              '자료 충분성 확인을 마쳤습니다.',
                            )
                          }
                        >
                          자료 충분
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={confirmMat.isPending}
                          onClick={() =>
                            void runAction(
                              () => confirmMat.mutateAsync({ obligationId: ob.id, decision: 'needs_more', note: '추가 보완 요청' }),
                              '자료 보완을 요청했습니다.',
                            )
                          }
                        >
                          보완 요청
                        </button>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* TAB 2: Change Proposals */}
      {subTab === 'changes' && (
        <div className="de-section">
          <div className="de-section-head">
            <p className="muted small">범위·비용·납기 변경은 조건 합의(terms) 후 새 ScopeVersion으로 반영됩니다.</p>
            {isOwner && (
              <button type="button" className="btn btn-secondary" onClick={() => setShowAddChange((v) => !v)}>
                {showAddChange ? '닫기' : '+ 변경안 제안'}
              </button>
            )}
          </div>

          {showAddChange && isOwner && (
            <form
              className="de-inline-form"
              onSubmit={(e) => {
                e.preventDefault()
                if (!cpTitle.trim() || !cpAfter.trim()) return
                void runAction(async () => {
                  await createChange.mutateAsync({
                    title: cpTitle.trim(),
                    reason: cpReason.trim(),
                    before_scope: activeScope?.scope_summary ?? d.project_name,
                    after_scope: cpAfter.trim(),
                    amount_delta: cpDelta || '0',
                    due_date_delta_days: Number(cpDays || 0),
                  })
                  setCpTitle('')
                  setCpAfter('')
                  setCpReason('')
                  setCpDelta('0')
                  setCpDays('0')
                  setShowAddChange(false)
                }, '변경 합의안을 고객에게 제안했습니다.')
              }}
            >
              <div className="de-form-row">
                <input
                  className="input"
                  placeholder="변경 제목 (예: 카카오페이 간편결제 추가)"
                  value={cpTitle}
                  onChange={(e) => setCpTitle(e.target.value)}
                  required
                />
                <input
                  className="input"
                  type="number"
                  placeholder="금액 변화(원)"
                  value={cpDelta}
                  onChange={(e) => setCpDelta(e.target.value)}
                />
                <input
                  className="input"
                  type="number"
                  placeholder="납기 변화(일)"
                  value={cpDays}
                  onChange={(e) => setCpDays(e.target.value)}
                />
              </div>
              <input
                className="input"
                placeholder="변경 후 범위 설명"
                value={cpAfter}
                onChange={(e) => setCpAfter(e.target.value)}
                required
              />
              <input
                className="input"
                placeholder="변경 사유 (선택)"
                value={cpReason}
                onChange={(e) => setCpReason(e.target.value)}
              />
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={createChange.isPending}>
                  변경안 보내기
                </button>
              </div>
            </form>
          )}

          {d.change_proposals.length === 0 ? (
            <p className="muted small">제안된 변경 합의가 없습니다.</p>
          ) : (
            <ul className="de-list">
              {d.change_proposals.map((cp) => (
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
                      {cp.amount_delta !== null ? `금액 ${formatWon(cp.amount_delta)} · ` : ''}
                      납기 {cp.due_date_delta_days >= 0 ? `+${cp.due_date_delta_days}` : cp.due_date_delta_days}일
                      {cp.reason ? ` · ${cp.reason}` : ''}
                    </p>
                    <p className="de-diff">변경 후: {cp.after_scope}</p>
                  </div>
                  {cp.status === 'proposed' && !isOwner && canTerms && (
                    <div className="de-item-actions">
                      <button
                        type="button"
                        className="btn btn-primary"
                        disabled={decideChange.isPending}
                        onClick={() =>
                          void runAction(
                            () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'accepted' }),
                            '변경안을 합의하여 새 범위에 반영했습니다.',
                          )
                        }
                      >
                        조건·비용 합의
                      </button>
                      <button
                        type="button"
                        className="btn btn-secondary"
                        disabled={decideChange.isPending}
                        onClick={() =>
                          void runAction(
                            () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'rejected' }),
                            '변경안을 거절했습니다.',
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
                        disabled={decideChange.isPending}
                        onClick={() =>
                          void runAction(
                            () => decideChange.mutateAsync({ proposalId: cp.id, decision: 'withdrawn' }),
                            '변경안을 철회했습니다.',
                          )
                        }
                      >
                        철회
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* TAB 3: Billing Entitlements */}
      {subTab === 'billing' && canFinance && (
        <div className="de-section">
          <div className="de-section-head">
            <p className="muted small">
              서버가 납품 승인·사실 확인·외부 충돌 여부를 자동 판정해 청구 가능 항목만 인보이스로 연결합니다.
            </p>
            {(isOwner || canTerms) && d.entitlements.length > 0 && (
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setShowAddConflict((v) => !v)
                  if (!conflictEntId && d.entitlements[0]) {
                    setConflictEntId(d.entitlements[0].id)
                  }
                }}
              >
                {showAddConflict ? '닫기' : '+ 외부 금액 충돌 기록'}
              </button>
            )}
          </div>

          {showAddConflict && (isOwner || canTerms) && (
            <form
              className="de-inline-form"
              aria-label="외부 발주서 금액 충돌 기록"
              onSubmit={(e) => {
                e.preventDefault()
                const targetId = conflictEntId || d.entitlements[0]?.id || ''
                if (!targetId || !conflictRef.trim() || !conflictAmount.trim()) return
                void runAction(async () => {
                  await recordConflict.mutateAsync({
                    entitlement_id: targetId,
                    external_source_ref: conflictRef.trim(),
                    external_amount: conflictAmount.replace(/\D/g, ''),
                    note: conflictNote.trim(),
                  })
                  setConflictRef('')
                  setConflictAmount('')
                  setConflictNote('')
                  setShowAddConflict(false)
                }, '외부 계약·발주서 금액 충돌을 기록해 해당 항목 청구를 보류했습니다.')
              }}
            >
              <div className="de-form-row">
                <CustomSelect
                  size="sm"
                  aria-label="충돌 대상 청구 항목"
                  value={conflictEntId || d.entitlements[0]?.id || ''}
                  onChange={(e) => setConflictEntId(e.target.value)}
                >
                  {d.entitlements.map((ent) => (
                    <option key={ent.id} value={ent.id}>
                      #{ent.seq} {ent.label} ({formatWon(ent.amount)})
                    </option>
                  ))}
                </CustomSelect>
                <input
                  className="input"
                  placeholder="외부 문서 번호 (예: 발주서 PO-2026-01)"
                  value={conflictRef}
                  onChange={(e) => setConflictRef(e.target.value)}
                  required
                />
                <input
                  className="input"
                  type="number"
                  min="0"
                  placeholder="외부 문서 금액(원)"
                  value={conflictAmount}
                  onChange={(e) => setConflictAmount(e.target.value)}
                  required
                />
              </div>
              <input
                className="input"
                placeholder="불일치 사유 메모 (선택)"
                value={conflictNote}
                onChange={(e) => setConflictNote(e.target.value)}
              />
              <div className="row">
                <button type="submit" className="btn btn-primary" disabled={recordConflict.isPending}>
                  충돌 기록 (해당 항목만 청구 보류)
                </button>
              </div>
            </form>
          )}

          {d.entitlements.length === 0 ? (
            <p className="muted small">등록된 청구 항목이 없습니다.</p>
          ) : (
            <ul className="de-list">
              {d.entitlements.map((ent) => {
                const em = ELIG_META[ent.eligibility_status]
                const hasConflict = ent.conflict_status === 'blocked_external_conflict'
                return (
                  <li key={ent.id} className="de-item">
                    <div className="de-item-main">
                      <div className="de-item-top">
                        <strong>{ent.label}</strong>
                        <span className={em.cls}>{em.label}</span>
                        {hasConflict && <span className="de-pill de-pill-danger">외부 충돌</span>}
                        <span className="de-amount">{formatWon(ent.amount)}</span>
                      </div>
                      <p className="muted small">
                        잔여 {formatWon(ent.remaining_amount)} · 발행 {formatWon(ent.billed_amount)}
                        {ent.due_date ? ` · 예정일 ${ent.due_date}` : ''}
                      </p>
                      {hasConflict && ent.external_conflict_amount !== null && (
                        <p className="de-note-line">
                          외부 문서 금액 {formatWon(ent.external_conflict_amount)}
                          {ent.conflict_note ? ` · ${ent.conflict_note}` : ''}
                        </p>
                      )}
                      {ent.block_reasons.map((br) => (
                        <p key={`${ent.id}-${br.code}`} className="de-block-reason">
                          차단 사유: {br.message}
                        </p>
                      ))}
                    </div>
                    <div className="de-item-actions">
                      {hasConflict && (isOwner || canTerms) && (
                        <>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            disabled={resolveConflict.isPending}
                            onClick={() =>
                              void runAction(
                                () =>
                                  resolveConflict.mutateAsync({
                                    entitlementId: ent.id,
                                    resolution: 'keep_current',
                                    note: '기존 합의 금액 유지 확인',
                                  }),
                                '기존 합의 금액으로 충돌을 해결했습니다.',
                              )
                            }
                          >
                            합의 금액 유지
                          </button>
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={resolveConflict.isPending}
                            onClick={() =>
                              void runAction(
                                () =>
                                  resolveConflict.mutateAsync({
                                    entitlementId: ent.id,
                                    resolution: 'adopt_external',
                                    note: '외부 문서 금액 채택 확인',
                                  }),
                                '외부 문서 금액을 채택하여 충돌을 해결했습니다.',
                              )
                            }
                          >
                            외부 금액 채택
                          </button>
                        </>
                      )}
                      {isOwner &&
                        (ent.eligibility_status === 'eligible' || ent.eligibility_status === 'partially_billed') && (
                          <button
                            type="button"
                            className="btn btn-primary"
                            disabled={draftInv.isPending}
                            onClick={() =>
                              void runAction(async () => {
                                const inv = await draftInv.mutateAsync(ent.id)
                                navigate(`/invoices/${inv.id}/edit`)
                              }, '청구 초안을 생성했습니다.')
                            }
                          >
                            원클릭 인보이스 초안
                          </button>
                        )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      )}

      {/* TAB 4: Split Closure & 4-Permission Matrix */}
      {subTab === 'closure' && (
        <div className="de-section">
          <div className="de-closure-grid">
            <div className="de-subcard">
              <h3>작업 종결</h3>
              <p className="muted small">
                {d.states.work_closed_at
                  ? `종결됨 (${d.states.work_closed_at.slice(0, 10)})`
                  : '미종결 · 정산과 분리해 작업 완료를 먼저 확정할 수 있습니다.'}
              </p>
              {isOwner && !d.states.work_closed_at && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={closeWork.isPending}
                  onClick={() =>
                    void runAction(
                      () => closeWork.mutateAsync({ reason: 'normal', note: '최종 납품 완료' }),
                      '작업 종결을 확정했습니다. 미수금 정산은 계속 추적됩니다.',
                    )
                  }
                >
                  작업 종결 처리
                </button>
              )}
            </div>
            <div className="de-subcard">
              <h3>정산 종결</h3>
              <p className="muted small">
                {d.states.settlement_closed_at
                  ? `종결됨 (${d.states.settlement_closed_at.slice(0, 10)})`
                  : '미입금 인보이스가 없으면 정산을 최종 종결할 수 있습니다.'}
              </p>
              {isOwner && !d.states.settlement_closed_at && (
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={closeSettlement.isPending}
                  onClick={() =>
                    void runAction(
                      () => closeSettlement.mutateAsync({ reason: 'normal', note: '정산 완료' }),
                      '정산 종결을 확정했습니다.',
                    )
                  }
                >
                  정산 종결 처리
                </button>
              )}
            </div>
          </div>

          {isOwner && (projectRecovery.data?.length ?? 0) > 0 && (
            <div style={{ marginTop: 18 }} aria-label="담당자 공백 복구 요청">
              <h3 className="de-sub-heading">고객사 담당자 공백 복구 요청</h3>
              <p className="muted small" style={{ marginBottom: 10 }}>
                고객사 담당자가 이탈한 경우 워크스페이스 관리자가 후임 담당자를 추천합니다. 승인하면 해당 후임자에게 프로젝트 승인·합의·재무 권한이 부여됩니다.
              </p>
              <ul className="de-list">
                {(projectRecovery.data ?? []).map((req) => (
                  <li key={req.id} className="de-item">
                    <div className="de-item-main">
                      <div className="de-item-top">
                        <strong>후임 담당자: {req.proposed_manager_name || req.proposed_manager_id}</strong>
                        <span
                          className={
                            req.status === 'approved'
                              ? 'de-pill de-pill-ok'
                              : req.status === 'rejected'
                                ? 'de-pill de-pill-neutral'
                                : 'de-pill de-pill-warn'
                          }
                        >
                          {req.status === 'approved' ? '승인됨' : req.status === 'rejected' ? '거절됨' : '승인 대기'}
                        </span>
                      </div>
                      <p className="muted small">
                        요청자: {req.requested_by_name || '고객 관리자'}
                        {req.reason ? ` · 사유: ${req.reason}` : ''}
                      </p>
                    </div>
                    {req.status === 'pending' && (
                      <div className="de-item-actions">
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={decideRecovery.isPending}
                          onClick={() =>
                            void runAction(
                              () => decideRecovery.mutateAsync({ requestId: req.id, decision: 'approved' }),
                              `${req.proposed_manager_name || '후임 담당자'}님으로 프로젝트 담당자를 복구했습니다.`,
                            )
                          }
                        >
                          복구 승인
                        </button>
                        <button
                          type="button"
                          className="btn btn-secondary"
                          disabled={decideRecovery.isPending}
                          onClick={() =>
                            void runAction(
                              () => decideRecovery.mutateAsync({ requestId: req.id, decision: 'rejected' }),
                              '담당자 복구 요청을 거절했습니다.',
                            )
                          }
                        >
                          거절
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}

          {d.members.length > 0 && (
            <div style={{ marginTop: 18 }}>
              <h3 className="de-sub-heading">참여자 4권한 매트릭스 (의견 · 검수 · 조건합의 · 재무)</h3>
              <p className="muted small" style={{ marginBottom: 8 }}>
                프로젝트에 참여 중인 고객사 워크스페이스 관리자(소유자·관리자)만 참여자 권한을 변경할 수 있습니다.
              </p>
              <div className="de-table-wrap">
                <table className="de-table">
                  <thead>
                    <tr>
                      <th scope="col">참여자</th>
                      <th scope="col">역할</th>
                      <th scope="col">의견</th>
                      <th scope="col">검수 (review)</th>
                      <th scope="col">조건 합의 (terms)</th>
                      <th scope="col">재무 (finance)</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.members.map((m) => (
                      <tr key={m.user_id}>
                        <td>
                          <strong>{m.name}</strong>
                          <div className="muted small">{m.email}</div>
                        </td>
                        <td>{m.approver ? '승인 담당자' : m.workspace_role}</td>
                        <td>
                          <span className={m.can_comment ? 'de-pill de-pill-ok' : 'de-pill de-pill-neutral'}>
                            {m.can_comment ? '의견 가능' : '의견 불가'}
                          </span>
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${m.name} 검수 권한`}
                            checked={m.can_review}
                            disabled={m.approver || isOwner || !canManage || m.workspace_role === 'viewer' || updatePerms.isPending}
                            onChange={(e) =>
                              void runAction(
                                () =>
                                  updatePerms.mutateAsync({
                                    userId: m.user_id,
                                    can_review: e.target.checked,
                                    can_terms: m.can_terms,
                                    can_finance: m.can_finance,
                                    approver: m.approver,
                                  }),
                                `${m.name}님의 검수 권한을 변경했습니다.`,
                              )
                            }
                          />
                          {m.approver && <div className="muted small">최종 승인자 기본</div>}
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${m.name} 조건 합의 권한`}
                            checked={m.can_terms}
                            disabled={m.approver || isOwner || !canManage || m.workspace_role === 'viewer' || updatePerms.isPending}
                            onChange={(e) =>
                              void runAction(
                                () =>
                                  updatePerms.mutateAsync({
                                    userId: m.user_id,
                                    can_review: m.can_review,
                                    can_terms: e.target.checked,
                                    can_finance: m.can_finance,
                                    approver: m.approver,
                                  }),
                                `${m.name}님의 조건 합의 권한을 변경했습니다.`,
                              )
                            }
                          />
                          {m.approver && <div className="muted small">최종 승인자 기본</div>}
                        </td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`${m.name} 재무 권한`}
                            checked={m.can_finance}
                            disabled={isOwner || !canManage || updatePerms.isPending}
                            onChange={(e) =>
                              void runAction(
                                () =>
                                  updatePerms.mutateAsync({
                                    userId: m.user_id,
                                    can_review: m.can_review,
                                    can_terms: m.can_terms,
                                    can_finance: e.target.checked,
                                    approver: m.approver,
                                  }),
                                `${m.name}님의 재무 권한을 변경했습니다.`,
                              )
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 5: Event-Driven HITL AI Assist */}
      {subTab === 'ai' && isOwner && (
        <div className="de-section de-ai-section">
          {aiUsage && (
            <section className="de-ai-usage" aria-label="프로젝트 누적 AI 사용량">
              <h3>프로젝트 누적 AI 사용량</h3>
              <dl className="de-ai-metrics">
                <div>
                  <dt>총 생성</dt>
                  <dd>{aiUsage.total_drafts.toLocaleString('ko-KR')}건</dd>
                </div>
                <div>
                  <dt>LLM / 규칙 기반</dt>
                  <dd>{aiUsage.llm_calls.toLocaleString('ko-KR')}건 / {aiUsage.fallback_calls.toLocaleString('ko-KR')}건</dd>
                </div>
                <div>
                  <dt>누적 토큰</dt>
                  <dd>입력 {aiUsage.total_input_tokens.toLocaleString('ko-KR')} · 출력 {aiUsage.total_output_tokens.toLocaleString('ko-KR')} 토큰</dd>
                </div>
                <div>
                  <dt>누적 예상 비용</dt>
                  <dd>{formatWon(aiUsage.total_estimated_cost_krw)}</dd>
                </div>
              </dl>
            </section>
          )}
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
                      ? '이 프로젝트에서 외부 AI 호출을 허용했습니다.'
                      : '외부 AI 전송을 끄고 규칙 기반 초안으로 전환했습니다.',
                  )
                }
              />
              <span>외부 AI 모델 사용 (끄면 기본 규칙으로 초안 생성)</span>
            </label>
            <span className="muted small">
              호출 예산: {aiDrafts.data?.ai_calls_used ?? 0} / {aiDrafts.data?.ai_call_budget ?? 20}
            </span>
          </div>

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
                    `${AI_EVENT_LABEL[kind]} 생성이 완료되었습니다. 검토 후 반영해 주세요.`,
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
                setMeetingInput((current) => current.projectId === projectId ? { projectId, text: '' } : current)
              }, '회의록·전사문 정리 초안을 생성했습니다. 검토 후 반영해 주세요.')
            }}
          >
            <label htmlFor={meetingInputId}>회의록 또는 전사문</label>
            <textarea
              id={meetingInputId}
              className="input"
              rows={4}
              maxLength={12_000}
              required
              aria-describedby={`${meetingInputId}-hint`}
              value={meetingText}
              disabled={genAiDraft.isPending}
              onChange={(e) => setMeetingInput({ projectId, text: e.target.value })}
            />
            <p id={`${meetingInputId}-hint`} className="muted small">
              자동 녹음 수집을 하지 않으며 입력한 내용만 사용합니다. 외부 모델 전송 전 이메일·연락처·계좌번호는 자동 마스킹됩니다.
            </p>
            <div className="row">
              <button type="submit" className="btn btn-secondary" disabled={!meetingText.trim() || genAiDraft.isPending}>
                {AI_EVENT_LABEL.meeting_notes_summary}
              </button>
              {genAiDraft.isPending && <span role="status" className="muted small">AI 초안을 생성하는 중…</span>}
            </div>
          </form>

          <p className="muted small" style={{ marginBottom: 12 }}>
            AI는 금액·권한·승인을 자동 확정하지 않습니다. 모든 초안은 근거 인용과 함께 사람이 직접 반영하거나 무시합니다.
          </p>

          {aiDrafts.isPending && <p role="status" className="muted small">AI 초안을 불러오는 중…</p>}
          {aiDrafts.isError && (
            <div className="row">
              <p role="alert" className="muted small">AI 초안을 불러오지 못했습니다.</p>
              <button type="button" className="btn btn-secondary" disabled={aiDrafts.isFetching} onClick={() => void aiDrafts.refetch()}>
                다시 불러오기
              </button>
            </div>
          )}
          {aiDrafts.data?.drafts.length === 0 && (
            <p className="muted small">생성된 AI 초안이 아직 없습니다. 위 버튼을 눌러 사건별 초안을 만들어 보세요.</p>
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
                    [dr.id]: (prev[dr.id] ?? dr.items).map((it) =>
                      it.id === itemId ? { ...it, ...patch } : it,
                    ),
                  }))
                }
                return (
                  <li key={dr.id} className="de-item de-item-col">
                    <div className="de-item-top">
                      <span className="de-kind-tag">{AI_EVENT_LABEL[dr.event_kind] ?? dr.event_kind}</span>
                      <span className="de-kind-tag">{dr.mode === 'llm' ? 'LLM' : '규칙 초안'}</span>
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
                          ? '범위 변경됨 (재생성 필요)'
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
                    <div className="row muted small">
                      <span>{dr.mode === 'llm' ? '공자 AI 초안' : '공자 기본 초안'}</span>
                      {(dr.input_tokens != null || dr.output_tokens != null) && (
                        <span>입력 {dr.input_tokens?.toLocaleString('ko-KR') ?? '—'} · 출력 {dr.output_tokens?.toLocaleString('ko-KR') ?? '—'} 토큰</span>
                      )}
                      <span>{dr.estimated_cost_krw == null ? '토큰 미제공' : `예상 비용 ${formatWon(dr.estimated_cost_krw)}`}</span>
                    </div>

                    {localItems.length > 0 && (
                      <ul className="de-ai-items">
                        {localItems.map((it) => (
                          <li key={it.id} style={{ display: 'grid', gap: 6 }}>
                            <label className="row" style={{ alignItems: 'center', gap: 8, cursor: isActionable ? 'pointer' : 'default' }}>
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
                                  <span className="muted small"> — {it.rationale}</span>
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

                    {dr.citations.length > 0 && (
                      <div className="de-citations">
                        <span className="muted small">근거: </span>
                        {dr.citations.map((c, idx) => (
                          <span key={`${c.source_id}-${idx}`} className="de-citation-chip">
                            {c.label}
                          </span>
                        ))}
                      </div>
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
                            }, `선택한 초안 항목 ${selectedIds.length}건을 반영했습니다.`)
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
                                }, '수정한 초안 문구를 저장했습니다.')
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
                              '초안을 무시 처리했습니다.',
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
      )}
    </section>
  )
}
