import {
  AttachmentsCard,
  DraftBoardCard,
  FeedbackCard,
  RevisionCard,
  SelectionCard,
  ShareCard,
} from '../components/ProjectSharePanels'
import { ClientProjectView, FreelancerProjectTools, SharedProjectStatus } from './ClientProjectView'
import { openAiManager } from '../components/AiManagerWidget'
import { ProjectAiManagerDialog } from '../components/ProjectAiManager'
import { useState } from 'react'
import { motion } from 'motion/react'
import { Link, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router'

import type { User } from '../api/auth'
import { ApiError } from '../api/client'
import { useContract, useContracts } from '../api/contracts'
import {
  useCloseSettlement,
  useCloseWork,
  useDealEngine,
  useDraftEntitlementInvoice,
  type EntitlementItem,
} from '../api/dealEngine'
import { useBillingCandidates, useInvoices } from '../api/invoices'
import { messageOf } from '../api/messages'
import {
  useAddRecommendedTasks,
  useProject,
  useTasks,
  useUnlinkContract,
  useUpdateProject,
  type ProjectDetail,
  type Task,
  type TaskStatus,
} from '../api/projects'
import { Dialog } from '../components/Dialog'
import { Button } from '../components/ui/button'
import { KanbanBoard } from '../components/KanbanBoard'
import { UploadVersionButton } from '../components/UploadVersionButton'
import { EditProjectDialog } from '../components/ProjectForm'
import { TaskDialog, STATUS_LABELS } from '../components/TaskDialog'
import { EmptyState, FilterTabs, LoadError, Loading } from '../components/ui'
import { formatFullDate, formatMonthDay, formatShortDate, formatWon, todayIso } from '../lib/format'
import {
  AD_COST_LABELS,
  COLLABORATION_LABELS,
  MARKETING_TYPE_LABELS,
  PERF_OBLIGATION_LABELS,
  WRITING_TYPE_LABELS,
  deliverablesLabelForJob,
  dueLabelForJob,
  usageScopeLabelForJob,
} from '../lib/jobProjectMeta'
import { resolveBalanceBillingAction, termRemainingAmount } from '../lib/balanceBilling'
import { parseWonBigInt } from '../lib/invoiceCalc'
import { invoiceBadge } from '../lib/invoiceStatus'
import { NotFoundPage } from './NotFoundPage'

type Tab = 'kanban' | 'schedule' | 'timeline'

const PROJECT_STATUS: Record<ProjectDetail['status'], { label: string; className: string }> = {
  active: { label: '진행 중', className: 'badge badge-green' },
  completed: { label: '완료', className: 'badge badge-gray' },
  archived: { label: '보관', className: 'badge badge-gray' },
}

function paymentTermsText(project: ProjectDetail): string {
  if (project.payment_terms.length === 0)
    return project.has_contract ? '확인된 지급 조건 없음' : '연결된 계약 없음'
  return project.payment_terms.map((t) => t.label).join(' · ')
}

const BILLING_BADGE: Record<
  ProjectDetail['payment_terms'][number]['billing_status'],
  { label: string; className: string }
> = {
  unbilled: { label: '청구 전', className: 'badge badge-gray' },
  draft: { label: '초안 작성 중', className: 'badge badge-amber' },
  billed: { label: '청구됨', className: 'badge badge-info' },
  paid: { label: '입금 완료', className: 'badge badge-green' },
}

const BOARD_KEY = 'fh.project.boardOpen'
function loadBoardOpen(): boolean {
  try {
    return localStorage.getItem(BOARD_KEY) !== 'false'
  } catch {
    return true
  }
}
function saveBoardOpen(open: boolean) {
  try {
    localStorage.setItem(BOARD_KEY, String(open))
  } catch {
    // 저장하지 못해도 동작에는 영향 없음
  }
}

/** 확인을 마쳤고 아직 어느 프로젝트에도 쓰지 않은 계약서를 골라 연결하거나, 새로 올린다 */
function LinkContractDialog({
  projectId,
  replacing = false,
  onClose,
}: {
  projectId: string
  /** 이미 계약서가 있는 프로젝트에서 수정 계약서 등으로 바꾸는 경우 */
  replacing?: boolean
  onClose: () => void
}) {
  const contracts = useContracts('all', '')
  const items = (contracts.data?.items ?? []).filter((c) => !c.project_id && c.status !== 'failed')
  const usable = items.filter((c) => c.status === 'ready' || c.status === 'analyzed')
  const pending = items.filter((c) => !(c.status === 'ready' || c.status === 'analyzed'))

  return (
    <Dialog
      open
      onClose={onClose}
      title={replacing ? '계약서 교체' : '계약서 연결'}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            닫기
          </button>
          <Link to={`/contracts?project=${projectId}`} className="btn btn-primary">
            새 계약서 올리기
          </Link>
        </>
      }
    >
      {contracts.isPending ? (
        <Loading />
      ) : contracts.isError ? (
        <LoadError error={contracts.error} onRetry={() => void contracts.refetch()} />
      ) : items.length === 0 ? (
        <p className="muted" style={{ margin: 0 }}>
          {replacing
            ? '바꿀 수 있는 계약서가 없어요. 수정 계약서를 새로 올려 주세요.'
            : '연결할 수 있는 계약서가 없어요.'}{' '}
          새 계약서를 올리면 조건 확인 후 이 프로젝트에 연결할 수 있어요.
        </p>
      ) : (
        <ul className="row-list">
          {usable.map((c) => (
            <li key={c.id}>
              <Link to={`/contracts/${c.id}/project?project=${projectId}`} className="schedule-row">
                <div>
                  <strong>{c.title}</strong>
                  <span className="muted">조건 확인 완료</span>
                </div>
                <span className="link-strong">{replacing ? '교체' : '연결'}</span>
              </Link>
            </li>
          ))}
          {pending.map((c) => (
            <li key={c.id}>
              <Link to={`/contracts/${c.id}?project=${projectId}`} className="schedule-row">
                <div>
                  <strong>{c.title}</strong>
                  <span className="muted">조건 확인을 먼저 마쳐야 해요</span>
                </div>
                <span className="link-strong">확인하러 가기</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  )
}

/** 모든 작업을 마친 진행 중 프로젝트에 완료 처리를 제안한다. 아직 청구하지 않은 금액이 있으면 함께 알린다 */
function CompleteBanner({ project, inBilling }: { project: ProjectDetail; inBilling: boolean }) {
  const engine = useDealEngine(project.id, project.status !== 'archived')
  const closeWork = useCloseWork(project.id)
  const closeSettlement = useCloseSettlement(project.id)
  const invoices = useInvoices('all', '', project.id)
  const needsCandidates =
    project.status === 'active' && project.total_tasks > 0 && project.done_tasks >= project.total_tasks && project.payment_terms.length > 0
  const candidates = useBillingCandidates(needsCandidates ? project.id : null)
  const update = useUpdateProject(project.id)
  const plan = resolveBalanceBillingAction(
    project,
    {
      isSuccess: invoices.isSuccess,
      items: invoices.data?.items ?? [],
    },
    needsCandidates
      ? {
          isSuccess: candidates.isSuccess,
          isPending: candidates.isPending,
          payment_terms: candidates.data?.payment_terms ?? [],
        }
      : undefined,
  )
  const states = engine.data?.viewer_permissions.is_owner ? engine.data.states : undefined
  const readiness = states?.closure_readiness
  const showClosure = states && readiness && project.status !== 'archived' &&
    (plan.visible || inBilling || Boolean(states.work_closed_at || states.settlement_closed_at) || project.status === 'completed')
  if (!plan.visible && !showClosure) return null

  const closureError = closeWork.error ?? closeSettlement.error
  const closurePending = closeWork.isPending || closeSettlement.isPending || update.isPending
  const closureBody = { reason: 'normal', note: '' } as const
  const reopen = () => update.mutate({ status: 'active', version: project.version }, {
    onSuccess: () => void engine.refetch(),
  })

  const unbilledText =
    plan.mode === 'term'
      ? `아직 청구하지 않은 지급 단계가 ${plan.unbilledCount}개 있어요.`
      : plan.mode === 'amount'
        ? `계약 금액 중 ${formatWon(plan.remaining.toString())}은 아직 청구하지 않았어요.`
        : plan.mode === 'draft_exists'
          ? '작성 중인 인보이스 초안이 있어요.'
          : null

  const hasBillingCta = (plan.mode === 'term' || plan.mode === 'amount') && Boolean(plan.href)

  return (
    <div className="complete-banner" role="status">
      <div>
        <p>
          <strong>
            {showClosure
              ? states.work_closed_at ? '작업 완료를 기록했어요.' : '작업 완료를 확정하세요.'
              : '모든 작업을 마쳤어요.'}
          </strong>
          {!showClosure && ' 프로젝트를 완료 처리할까요?'}
        </p>
        {showClosure && (
          <p className="muted small">
            {states.settlement_closed_at
              ? '정산을 마감했어요.'
              : !states.work_closed_at
                ? readiness.can_close_work
                  ? '입금이 남아 있어도 작업 완료를 먼저 기록할 수 있어요.'
                  : '남은 납품, 검수, 변경 요청을 확인해 주세요.'
                : readiness.can_close_settlement
                  ? '입금 확인이 끝났어요. 정산을 마감할 수 있어요.'
                  : '남은 입금이 모두 확인되면 정산을 마감할 수 있어요.'}
          </p>
        )}
        {closureError && (
          <p className="field-error" role="alert">
            {closureError instanceof ApiError && closureError.code === 'work_closure_blocked'
              ? '남은 납품, 검수, 변경 요청을 확인해 주세요.'
              : messageOf(closureError)}
          </p>
        )}
        {unbilledText && (
          <p className="muted small">
            {unbilledText}{' '}
            {plan.mode === 'draft_exists' ? '발행 여부를 확인한 뒤 완료 처리하세요.' : '완료 처리 전에 청구를 확인해 보세요.'}
          </p>
        )}
        {update.isError && <p className="field-error">{messageOf(update.error)}</p>}
      </div>
      <div className="head-actions">
        {hasBillingCta && plan.href && (
          <Link to={plan.href} className="btn btn-primary">
            잔금 청구하기
          </Link>
        )}
        {plan.mode === 'draft_exists' && plan.draftInvoiceId && (
          <Link to={`/invoices/${plan.draftInvoiceId}`} className="btn btn-secondary">
            초안 확인하기
          </Link>
        )}
        {showClosure ? (
          <>
            {states.work_closed_at && (
              <button type="button" className="btn btn-secondary" disabled={closurePending} onClick={reopen}>
                작업 다시 열기
              </button>
            )}
            {states.settlement_closed_at && (
              <button type="button" className="btn btn-secondary" disabled={closurePending} onClick={reopen}>
                정산 다시 열기
              </button>
            )}
            {!states.work_closed_at && (
              <button
                type="button"
                className={hasBillingCta ? 'btn btn-secondary' : 'btn btn-primary'}
                disabled={!readiness.can_close_work || closurePending}
                onClick={() => closeWork.mutate(closureBody)}
              >
                작업 완료 확정
              </button>
            )}
            {!states.settlement_closed_at && (states.work_closed_at || readiness.can_close_settlement) && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={!readiness.can_close_settlement || closurePending}
                onClick={() => closeSettlement.mutate(closureBody)}
              >
                정산 마감
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            className={hasBillingCta ? 'btn btn-secondary' : 'btn btn-primary'}
            disabled={update.isPending || engine.isPending}
            onClick={() => update.mutate({ status: 'completed', version: project.version })}
          >
            프로젝트 완료 처리
          </button>
        )}
      </div>
    </div>
  )
}

function entitlementDraftBalance(item: EntitlementItem) {
  return parseWonBigInt(item.remaining_amount) - parseWonBigInt(item.drafted_amount)
}

function canDraftEntitlement(item: EntitlementItem) {
  return (item.eligibility_status === 'eligible' || item.eligibility_status === 'partially_billed') &&
    entitlementDraftBalance(item) > 0n
}

/** 계약 지급 단계마다 청구 상태와 다음 행동(청구하기 / 인보이스 보기) */
function BillingStages({
  project,
  onLinkContract,
  onReplaceContract,
}: {
  project: ProjectDetail
  onLinkContract: () => void
  onReplaceContract: () => void
}) {
  const invoices = useInvoices('all', '', project.id)
  const candidates = useBillingCandidates(project.payment_terms.length > 0 ? project.id : null)
  const engine = useDealEngine(project.id)
  const draftInvoice = useDraftEntitlementInvoice(project.id)
  const navigate = useNavigate()
  const entitlements = engine.data?.viewer_permissions.is_owner ? engine.data.entitlements : []
  const standalone = (entitlements ?? []).filter((item) =>
    canDraftEntitlement(item) && !project.payment_terms.some((term) => term.id === item.payment_term_id),
  )
  const draftButton = (item: EntitlementItem) => (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      disabled={draftInvoice.isPending}
      onClick={() => draftInvoice.mutate(item.id, {
        onSuccess: (invoice) => void navigate(`/invoices/${invoice.id}/edit`),
      })}
    >
      청구서 초안 만들기
    </button>
  )
  const unlink = useUnlinkContract(project.id)
  const [confirmUnlink, setConfirmUnlink] = useState(false)
  // 초안까지 청구로 본다. 취소된 청구는 서버가 다시 확인한다
  const billed = project.payment_terms.some(
    (t) => t.billing_status !== 'unbilled' || t.carried_amount !== '0',
  )
  // 같은 계약의 새 버전을 올렸지만 아직 반영하지 않았는지
  const contract = useContract(project.contract_id ?? '')
  const c = contract.data
  const pending =
    c &&
    c.project_version_no !== null &&
    c.project_version_no !== undefined &&
    c.version_no > c.project_version_no
      ? c
      : null
  const pendingReady = pending && (pending.status === 'ready' || pending.status === 'analyzed')
  const list = invoices.data?.items ?? []

  return (
    <div className="grid-2 project-money">
      <section className="card" aria-labelledby="stages-title">
        <div className="card-head">
          <h2 id="stages-title" className="card-title">
            지급 단계
          </h2>
          {project.contract_id && (
            <Link to={`/contracts/${project.contract_id}`} className="link-strong">
              계약서 보기
            </Link>
          )}
        </div>
        {pending && (
          <div className="notice notice-row revision-pending" role="status">
            <p>
              수정 계약서 v{pending.version_no}을(를) 올렸어요.{' '}
              {pendingReady
                ? '청구 이력을 이어 붙여 프로젝트에 반영하세요.'
                : '조건 확인을 마치면 반영할 수 있어요.'}
            </p>
            {pendingReady ? (
              <Link
                to={`/projects/${project.id}/revise?version=${pending.version_id}`}
                className="btn btn-primary btn-sm"
              >
                수정 계약 반영
              </Link>
            ) : (
              <Link to={`/contracts/${pending.id}`} className="btn btn-secondary btn-sm">
                조건 확인
              </Link>
            )}
          </div>
        )}
        {project.contract_id && (
          <div className="contract-manage">
            {!pending && (
              <>
                <UploadVersionButton contractId={project.contract_id} className="link-button" />
                <span aria-hidden="true">·</span>
              </>
            )}
            <button type="button" className="link-button" onClick={onReplaceContract} disabled={billed}>
              계약서 교체
            </button>
            <span aria-hidden="true">·</span>
            <button
              type="button"
              className="link-button"
              onClick={() => setConfirmUnlink(true)}
              disabled={billed}
            >
              연결 해제
            </button>
            {billed && (
              <span className="muted small">
                {project.payment_terms.some(
                  (t) => t.billing_status === 'billed' || t.billing_status === 'paid',
                )
                  ? '· 청구 이력이 있어 교체·해제 대신 "수정 계약서 올리기"를 쓰세요'
                  : '· 인보이스 초안이 있어 바꿀 수 없어요 (초안을 지우면 바꿀 수 있어요)'}
              </span>
            )}
          </div>
        )}
        {unlink.isError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>
            {messageOf(unlink.error)}
          </div>
        )}
        {confirmUnlink && (
          <Dialog
            open
            onClose={() => setConfirmUnlink(false)}
            title="계약서 연결 해제"
            footer={
              <>
                <span className="spacer" />
                <button type="button" className="btn btn-secondary" onClick={() => setConfirmUnlink(false)}>
                  취소
                </button>
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={unlink.isPending}
                  onClick={() =>
                    unlink.mutate(undefined, {
                      onSettled: () => setConfirmUnlink(false),
                    })
                  }
                >
                  {unlink.isPending ? '해제 중…' : '연결 해제'}
                </button>
              </>
            }
          >
            <p style={{ margin: 0 }}>
              프로젝트에서 계약서와 지급 단계가 빠져요. 작업과 계약서 자체는 그대로 남고, 계약서는 다른
              프로젝트에 다시 연결할 수 있어요.
            </p>
          </Dialog>
        )}
        {draftInvoice.isError && <p className="field-error" role="alert">{messageOf(draftInvoice.error)}</p>}
        {project.payment_terms.length === 0 ? (
          <EmptyState
            title={
              project.has_contract ? '확인된 지급 조건이 없어요.' : '계약서와 연결되지 않은 프로젝트예요.'
            }
          >
            {!project.has_contract && (
              <button type="button" className="btn btn-primary" onClick={onLinkContract}>
                계약서 연결
              </button>
            )}
          </EmptyState>
        ) : (
          <ul className="row-list">
            {project.payment_terms.map((t) => {
              const drafted = candidates.isSuccess
                ? (candidates.data.payment_terms.find((c) => c.payment_term_id === t.id)?.drafted_amount ?? '0')
                : '0'
              const remaining = termRemainingAmount(t, drafted)
              const issuedRemaining = t.billing_status === 'billed' ? termRemainingAmount(t, 0n) : 0n
              const waitDraftCheck =
                t.billing_status === 'billed' &&
                issuedRemaining > 0n &&
                candidates.isPending &&
                (!invoices.isSuccess || list.some((i) => i.status === 'draft'))
              const entitlement = entitlements?.find((item) => item.payment_term_id === t.id)
              const canBill = remaining > 0n && !waitDraftCheck
              const badge =
                t.billing_status === 'billed' && issuedRemaining > 0n
                  ? { label: '일부 청구', className: 'badge badge-info' }
                  : BILLING_BADGE[t.billing_status]
              return (
                <li key={t.id} className="stage-row">
                  <div>
                    <strong>
                      {t.label} · {formatWon(t.amount)}
                    </strong>
                    <span className="muted small">
                      {t.requirement ?? '지급 요건 없음'}
                      {t.due_date && ` · ${formatShortDate(t.due_date)}`}
                    </span>
                    {t.billing_status === 'billed' && issuedRemaining > 0n && (
                      <div className="muted small">
                        청구됨 {formatWon(t.billed_amount)} · 남은 금액 {formatWon(issuedRemaining.toString())}
                      </div>
                    )}
                    {t.carried_amount !== '0' && (
                      <span className="carried small">이전 계약에서 이월 {formatWon(t.carried_amount)}</span>
                    )}
                  </div>
                  <span className={badge.className}>{badge.label}</span>
                  {entitlement && canDraftEntitlement(entitlement) ? draftButton(entitlement) : !entitlement && canBill ? (
                    <Link to={`/invoices/new?project=${project.id}&term=${t.id}`} className="btn btn-secondary btn-sm">
                      청구하기
                    </Link>
                  ) : (
                    t.invoice_id && (
                      <Link to={`/invoices/${t.invoice_id}`} className="btn btn-secondary btn-sm">
                        인보이스
                      </Link>
                    )
                  )}
                </li>
              )
            })}
          </ul>
        )}
        {standalone.length > 0 && (
          <>
            <h3 className="card-title">추가로 청구할 항목</h3>
            <ul className="row-list">
              {standalone.map((item) => (
                <li key={item.id} className="stage-row">
                  <strong>{item.label} · {formatWon(entitlementDraftBalance(item).toString())}</strong>
                  {draftButton(item)}
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="card" aria-labelledby="project-invoices-title">
        <div className="card-head">
          <h2 id="project-invoices-title" className="card-title">
            이 프로젝트의 인보이스
          </h2>
          {list.length > 0 && (
            <Link to={`/invoices?project=${project.id}`} className="link-strong">
              전체 보기
            </Link>
          )}
        </div>
        {invoices.isPending ? (
          <Loading />
        ) : invoices.isError ? (
          <LoadError error={invoices.error} onRetry={() => void invoices.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState title="아직 청구한 내역이 없어요.">
            <Link to={`/invoices/new?project=${project.id}`} className="btn btn-secondary">
              인보이스 작성
            </Link>
          </EmptyState>
        ) : (
          <ul className="row-list">
            {list.slice(0, 5).map((inv) => {
              const badge = invoiceBadge(inv)
              return (
                <li key={inv.id}>
                  <Link to={`/invoices/${inv.id}`} className="schedule-row">
                    <div>
                      <strong>
                        {inv.invoice_no ?? '작성 중'} · {inv.title}
                      </strong>
                      <span className="muted">
                        {formatWon(inv.total)}
                        {inv.status === 'issued' &&
                          Number(inv.balance) > 0 &&
                          ` · 잔액 ${formatWon(inv.balance)}`}
                      </span>
                    </div>
                    <span className={badge.className}>{badge.label}</span>
                  </Link>
                </li>
              )
            })}
          </ul>
        )}
        <dl className="amount-list" style={{ marginTop: 12 }}>
          <div>
            <dt>청구</dt>
            <dd>{formatWon(project.billed_amount)}</dd>
          </div>
          <div>
            <dt>입금</dt>
            <dd>{formatWon(project.paid_amount)}</dd>
          </div>
          <div>
            <dt>청구 후 미수금</dt>
            <dd>{formatWon(project.outstanding_amount)}</dd>
          </div>
        </dl>
      </section>
    </div>
  )
}

/** 일정 탭: 마감일 순 목록 */
function ScheduleList({ tasks, onOpen }: { tasks: Task[]; onOpen: (id: string) => void }) {
  const dated = tasks.filter((t) => t.due_date).sort((a, b) => a.due_date!.localeCompare(b.due_date!))
  const undated = tasks.filter((t) => !t.due_date)
  if (tasks.length === 0) return <EmptyState title="아직 작업이 없어요." />

  const row = (t: Task) => (
    <li key={t.id}>
      <button type="button" className="schedule-row" onClick={() => onOpen(t.id)}>
        <div>
          <strong className={t.status === 'done' ? 'is-done' : undefined}>{t.title}</strong>
          <span className="muted">{STATUS_LABELS[t.status]}</span>
        </div>
        <span className="badge badge-gray">{t.due_date ? formatShortDate(t.due_date) : '미정'}</span>
      </button>
    </li>
  )

  return (
    <div className="card">
      <ul className="row-list">{dated.map(row)}</ul>
      {undated.length > 0 && (
        <>
          <h3 className="list-subhead">마감일 없음</h3>
          <ul className="row-list">{undated.map(row)}</ul>
        </>
      )}
    </div>
  )
}

function TimelineView({
  tasks,
  projectStart,
  projectDue,
  onOpen,
}: {
  tasks: Task[]
  projectStart: string | null
  projectDue: string | null
  onOpen: (id: string) => void
}) {
  const dated = tasks.filter((t) => t.due_date).sort((a, b) => (a.due_date ?? '').localeCompare(b.due_date ?? ''))
  const undated = tasks.filter((t) => !t.due_date)
  const today = todayIso()

  if (dated.length === 0) {
    return (
      <div className="card">
        <EmptyState title="마감일이 정해진 작업이 없어요.">
          작업에 마감일을 입력하면 타임라인에 표시돼요.
        </EmptyState>
      </div>
    )
  }

  const allDates = [
    ...(projectStart ? [projectStart] : []),
    ...(projectDue ? [projectDue] : []),
    ...dated.map((t) => t.due_date!),
    today,
  ].sort()
  const minMs = new Date(allDates[0]!).getTime()
  const maxMs = Math.max(new Date(allDates[allDates.length - 1]!).getTime(), minMs + 86_400_000)
  const span = maxMs - minMs
  const pctOf = (iso: string) => Math.max(0, Math.min(100, ((new Date(iso).getTime() - minMs) / span) * 100))
  const todayPct = pctOf(today)

  const ticks = [0, 25, 50, 75, 100].map((p) => {
    const d = new Date(minMs + (span * p) / 100)
    const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
    return { p, label: formatMonthDay(iso) }
  })

  return (
    <div className="card gantt-card">
      <div className="gantt-toolbar">
        <span className="muted small">
          {formatFullDate(allDates[0]!)} ~ {formatFullDate(allDates[allDates.length - 1]!)}
        </span>
      </div>

      <div className="gantt-scroll">
        <div className="gantt-grid">
          <div className="gantt-head">
            <div className="gantt-col-label muted small">작업 ({dated.length})</div>
            <div className="gantt-axis">
              {ticks.map((tk) => (
                <span key={tk.p} className="gantt-tick" style={{ left: `${tk.p}%` }}>
                  {tk.label}
                </span>
              ))}
              <span className="gantt-today-pill" style={{ left: `${todayPct}%` }}>
                오늘
              </span>
            </div>
          </div>

          <div className="gantt-body">
            {dated.map((t, idx) => {
              const prevDate = idx > 0 ? dated[idx - 1]!.due_date! : allDates[0]!
              const startPct = Math.min(pctOf(prevDate), pctOf(t.due_date!))
              const endPct = pctOf(t.due_date!)
              const barLeft = Math.max(0, Math.min(startPct, 92))
              const barWidth = Math.max(endPct - barLeft, 8)
              const overdue = t.status !== 'done' && t.due_date! < today
              const stateClass =
                t.status === 'done'
                  ? 'is-done'
                  : overdue
                    ? 'is-overdue'
                    : t.status === 'doing'
                      ? 'is-doing'
                      : 'is-todo'

              return (
                <button key={t.id} type="button" className="gantt-row" onClick={() => onOpen(t.id)}>
                  <div className="gantt-row-label">
                    <span className="gantt-row-title">{t.title}</span>
                    <span className="gantt-row-date">{formatMonthDay(t.due_date!)}</span>
                  </div>
                  <div className="gantt-row-lane">
                    {[25, 50, 75].map((g) => (
                      <span key={g} className="gantt-gridline" style={{ left: `${g}%` }} aria-hidden="true" />
                    ))}
                    <span className="gantt-today-line" style={{ left: `${todayPct}%` }} aria-hidden="true" />
                    <span
                      className={`gantt-pill ${stateClass}`}
                      style={{ left: `${barLeft}%`, width: `${Math.min(barWidth, 100 - barLeft)}%` }}
                    >
                      <span>{STATUS_LABELS[t.status]}</span>
                    </span>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </div>

      {undated.length > 0 && (
        <div className="gantt-undated">
          <span className="muted small">마감일 미정 ({undated.length})</span>
          <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
            {undated.map((t) => (
              <button key={t.id} type="button" className="btn btn-secondary btn-sm" onClick={() => onOpen(t.id)}>
                {t.title}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

/** 09 프로젝트 상세 (칸반) */
export function ProjectDetailPage() {
  const user = useOutletContext<User>()
  const { projectId = '' } = useParams()
  const project = useProject(projectId)
  const tasks = useTasks(projectId)
  const recommendedTasks = useAddRecommendedTasks(projectId)
  const [searchParams, setSearchParams] = useSearchParams()
  type SectionTab = 'work' | 'deliveries' | 'conversation' | 'billing' | 'professional' | 'members'
  const rawSection = searchParams.get('section')
  const rawTab = searchParams.get('tab')
  const rawEngine = searchParams.get('engine')
  const section: SectionTab =
    rawSection === 'billing' || (!rawSection && !rawTab && (rawEngine === 'changes' || rawEngine === 'entitlements'))
      ? 'billing'
      : rawSection === 'deliveries' ||
          rawSection === 'files' ||
          rawTab === 'deliveries' ||
          (!rawSection && !rawTab && rawEngine === 'obligations')
        ? 'deliveries'
        : rawSection === 'conversation' || rawSection === 'share' || rawTab === 'conversation'
          ? 'conversation'
          : rawSection === 'professional' || rawTab === 'professional'
            ? 'professional'
            : rawSection === 'members' ||
                rawTab === 'members' ||
                (!rawSection && !rawTab && rawEngine === 'governance')
              ? 'members'
              : 'work'
  const commSubTab: 'chat' | 'share' = rawSection === 'share' ? 'share' : 'chat'
  const setSection = (next: SectionTab) => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('engine')
    if (next === 'work') {
      nextParams.delete('section')
      if (rawTab && rawTab !== 'schedule' && rawTab !== 'timeline') nextParams.delete('tab')
    } else if (next === 'billing') {
      nextParams.set('section', 'billing')
      nextParams.delete('tab')
    } else {
      nextParams.delete('section')
      nextParams.set('tab', next)
    }
    setSearchParams(nextParams, { replace: true })
  }
  const setCommSubTab = (next: 'chat' | 'share') => {
    const nextParams = new URLSearchParams(searchParams)
    if (next === 'share') {
      nextParams.set('section', 'share')
      nextParams.delete('tab')
    } else {
      nextParams.delete('section')
      nextParams.set('tab', 'conversation')
    }
    setSearchParams(nextParams, { replace: true })
  }
  const tab: Tab = rawTab === 'schedule' || rawTab === 'timeline' ? rawTab : 'kanban'
  const setTab = (next: Tab) => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('section')
    if (next === 'kanban') nextParams.delete('tab')
    else nextParams.set('tab', next)
    setSearchParams(nextParams, { replace: true })
  }
  const [editing, setEditing] = useState(false)
  const aiOpen = rawEngine === 'ai'
  const closeAi = () => {
    const nextParams = new URLSearchParams(searchParams)
    nextParams.delete('engine')
    setSearchParams(nextParams, { replace: true })
  }
  const [addingTo, setAddingTo] = useState<TaskStatus | null>(null)
  const openTaskId = searchParams.get('task')
  const setOpenTaskId = (value: string | null) =>
    setSearchParams(
      (previous) => {
        const next = new URLSearchParams(previous)
        if (value) next.set('task', value)
        else next.delete('task')
        return next
      },
      { replace: true },
    )
  const [linkingContract, setLinkingContract] = useState<'link' | 'replace' | null>(null)
  const [boardOpen, setBoardOpen] = useState(loadBoardOpen)
  const toggleBoard = () => {
    setBoardOpen((v) => {
      saveBoardOpen(!v)
      return !v
    })
  }

  if (project.isError && project.error instanceof ApiError && project.error.status === 404)
    return <NotFoundPage />
  if (project.isPending) return <Loading />
  if (project.isError) return <LoadError error={project.error} onRetry={() => void project.refetch()} />

  const p = project.data
  const status = PROJECT_STATUS[p.status]
  const details = p.job_details
  const stillToIssue = p.payment_terms.reduce((total, term) => {
    const unissued = parseWonBigInt(term.amount) - parseWonBigInt(term.billed_amount)
    return total + (unissued > 0n ? unissued : 0n)
  }, 0n)
  const period =
    p.job_type === 'writing' && (p.draft_delivery_date || p.draft_delivery_exempt != null)
      ? `${p.draft_delivery_exempt ? '초안 전달 안 함' : `초안 전달 ${p.draft_delivery_date ? formatFullDate(p.draft_delivery_date) : '미정'}`} · 최종 원고 납품 ${p.due_date ? formatFullDate(p.due_date) : '미정'}`
      : p.job_type === 'video' && (p.draft_delivery_date || p.draft_delivery_exempt != null)
      ? `${p.draft_delivery_exempt ? '초안 전달 안 함' : `초안 전달 ${p.draft_delivery_date ? formatFullDate(p.draft_delivery_date) : '미정'}`} · 최종 업로드 ${p.due_date ? formatFullDate(p.due_date) : '미정'}`
      : p.start_date || p.due_date
      ? `${p.start_date ? formatFullDate(p.start_date) : '시작일 미정'} ~ ${p.due_date ? formatShortDate(p.due_date) : '납기 미정'}`
      : '기간 미정'
  const hasJobSpec = Boolean(
    p.deliverables_summary ||
      p.usage_scope ||
      p.payment_expected_date ||
      details?.collaboration_type ||
      details?.writing_type ||
      details?.marketing_type ||
      details?.ad_included != null ||
      details?.marketing_kpi ||
      details?.performance_obligation,
  )
  const openTask = tasks.data?.find((t) => t.id === openTaskId)

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">
            <Link to="/projects">프로젝트</Link> / {p.client.name}
          </p>
          <h1 className="page-title">{p.name}</h1>
          <p className="page-desc">
            {p.contract_effective_date && `계약일 ${formatFullDate(p.contract_effective_date)} · `}
            {period} · 계약 금액 {formatWon(p.contract_amount)}
            {p.shoot_date && ` · 촬영일 ${formatFullDate(p.shoot_date)}`}
          </p>
          {hasJobSpec && (
            <div className="page-desc job-spec-summary">
              {details?.writing_type && <p>작성 유형: {WRITING_TYPE_LABELS[details.writing_type] ?? details.writing_type}</p>}
              {details?.marketing_type && <p>마케팅 유형: {MARKETING_TYPE_LABELS[details.marketing_type] ?? details.marketing_type}</p>}
              {details?.collaboration_type && (
                <p>
                  협업 유형: {COLLABORATION_LABELS[details.collaboration_type] ?? details.collaboration_type}
                  {details.ppl_exposure_minutes != null && ` · PPL 노출 시간 ${details.ppl_exposure_minutes}분`}
                </p>
              )}
              {p.deliverables_summary && (
                <p>
                  {deliverablesLabelForJob(p.job_type).replace(' (선택)', '')}: {p.deliverables_summary}
                </p>
              )}
              {p.payment_expected_date && <p>대금 지급 예정일: {formatFullDate(p.payment_expected_date)}</p>}
              {p.job_type === 'marketing' && details?.ad_included != null && (
                <p>
                  광고 집행 업무: {details.ad_included ? '포함' : '포함하지 않음'}
                  {details.ad_included && details.ad_budget != null && ` · 예산 ${formatWon(details.ad_budget)}`}
                  {details.ad_included && details.ad_cost_responsibility && ` · ${AD_COST_LABELS[details.ad_cost_responsibility] ?? details.ad_cost_responsibility}`}
                </p>
              )}
              {details?.marketing_kpi && <p>성과 목표(KPI): {details.marketing_kpi}</p>}
              {p.job_type === 'marketing' && details?.performance_obligation && (
                <p>성과 보장 조건: {PERF_OBLIGATION_LABELS[details.performance_obligation] ?? details.performance_obligation}</p>
              )}
              {p.usage_scope && (
                <p>
                  {usageScopeLabelForJob(p.job_type).replace(' (선택)', '')}: {p.usage_scope}
                </p>
              )}
            </div>
          )}
        </div>
        <div className="head-actions">
          {p.contract_id ? (
            <Link to={`/contracts/${p.contract_id}`} className="btn btn-secondary">
              계약서
            </Link>
          ) : (
            <button type="button" className="btn btn-secondary" onClick={() => setLinkingContract('link')}>
              계약서 연결
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => setEditing(true)}>
            프로젝트 수정
          </button>
          <Link to={`/invoices/new?project=${p.id}`} className="btn btn-primary">
            인보이스 작성
          </Link>
        </div>
      </div>

      <div className="summary-bar">
        <span className="summary-status-cell">
          <span className={status.className}>{status.label}</span>
        </span>
        <span className="summary-metric">
          <span className="summary-metric-label">작업 완료</span>
          <strong className="summary-metric-value">
            {p.done_tasks} / {p.total_tasks}
          </strong>
        </span>
        <span className="summary-metric">
          <span className="summary-metric-label">{dueLabelForJob(p.job_type)}</span>
          <strong className="summary-metric-value">{p.due_date ? formatMonthDay(p.due_date) : '미정'}</strong>
        </span>
        <span className="summary-metric">
          <span className="summary-metric-label">계약 지급 조건</span>
          <strong className="summary-metric-value summary-metric-text">{paymentTermsText(p)}</strong>
        </span>
        <span className="summary-metric">
          <span className="summary-metric-label">청구 후 미수금</span>
          <strong className={parseWonBigInt(p.outstanding_amount) > 0n ? 'summary-metric-value is-warn' : 'summary-metric-value'}>
            {formatWon(p.outstanding_amount)}
          </strong>
        </span>
        {p.payment_terms.length > 0 && (
          <span className="summary-metric" title="계약 지급 단계에서 아직 발행하지 않은 금액이에요. 작성 중인 초안도 포함돼요.">
            <span className="summary-metric-label">아직 청구할 금액</span>
            <strong className="summary-metric-value">{formatWon(stillToIssue.toString())}</strong>
          </span>
        )}
        {p.start_date && p.due_date && p.contract_amount && BigInt(p.contract_amount) > 0n && (() => {
          const days = Math.max(
            1,
            Math.round((new Date(p.due_date).getTime() - new Date(p.start_date).getTime()) / 86_400_000) + 1,
          )
          const daily = BigInt(p.contract_amount) / BigInt(days)
          return (
            <span className="summary-metric">
              <span className="summary-metric-label">기간 대비 일당</span>
              <strong className="summary-metric-value is-teal">
                {formatWon(daily.toString())} <span className="summary-metric-sub">({days}일)</span>
              </strong>
            </span>
          )
        })()}
      </div>

      <CompleteBanner project={p} inBilling={section === 'billing'} />
      {p.status === 'completed' && (
        <section className="flow-next-bar" aria-label="완료 후 다음 단계">
          <div className="flow-next-bar-text">
            <strong>완료된 프로젝트예요</strong>
            <span>완료한 작업과 고객 피드백을 포트폴리오로 정리할 수 있어요.</span>
          </div>
          <div className="head-actions">
            <Link to={`/portfolio?project=${p.id}`} className="btn btn-primary btn-sm">
              포트폴리오로 만들기
            </Link>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSection('billing')}>
              정산 내역 보기
            </button>
          </div>
        </section>
      )}
      <SharedProjectStatus id={p.id} onOpen={(next) => setSection(next)} />

      <div className="period-segmented project-section-tabs" role="tablist" aria-label="프로젝트 영역 선택">
        {(
          [
            { key: 'work', label: '작업·일정' },
            { key: 'deliveries', label: '납품·검수' },
            { key: 'conversation', label: '대화·공유' },
            { key: 'billing', label: '청구·계약' },
            { key: 'professional', label: '업무 도구' },
            { key: 'members', label: '참여자' },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            role="tab"
            aria-selected={section === item.key}
            className={section === item.key ? 'period-tab is-active' : 'period-tab'}
            onClick={() => setSection(item.key)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {section === 'work' && (
        <>
          {p.status === 'active' && tasks.data?.length === 0 && <motion.div className="notice project-recommended-tasks flex flex-wrap items-center justify-between gap-3 rounded-2xl"
            initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.2 }}
          >
            <span>이 작업에 맞는 단계를 추가할 수 있어요. 추가한 뒤 자유롭게 고칠 수 있습니다.</span>
            <Button size="sm" disabled={recommendedTasks.isPending} onClick={() => recommendedTasks.mutate()}>
              {recommendedTasks.isPending ? '추가 중…' : '추천 단계 추가'}
            </Button>
            {recommendedTasks.isError && <span className="field-error" role="alert">{messageOf(recommendedTasks.error)}</span>}
          </motion.div>}
          <div className="tabs-row project-work-toolbar">
            <FilterTabs
              label="프로젝트 보기"
              items={[
                { value: 'kanban', label: '칸반' },
                { value: 'schedule', label: '일정' },
                { value: 'timeline', label: '타임라인' },
              ]}
              value={tab}
              onChange={setTab}
            />
            <div className="head-actions">
              <button type="button" className="btn btn-secondary" aria-expanded={boardOpen} onClick={toggleBoard}>
                {boardOpen ? '접기 ▴' : '펼치기 ▾'}
              </button>
              {tab === 'kanban' && boardOpen && (
                <>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => openAiManager({ projectId: p.id, focusBrief: true })}
                  >
                    문서에서 작업 가져오기
                  </button>
                  <button type="button" className="btn btn-secondary" onClick={() => setAddingTo('todo')}>
                    + 작업 추가
                  </button>
                </>
              )}
            </div>
          </div>

          {!boardOpen ? (
            <button type="button" className="board-collapsed" onClick={toggleBoard}>
              {tasks.data
                ? (['todo', 'doing', 'done'] as const)
                    .map((s) => `${STATUS_LABELS[s]} ${tasks.data.filter((t) => t.status === s).length}`)
                    .join(' · ')
                : '작업'}
            </button>
          ) : tasks.isPending ? (
            <Loading />
          ) : tasks.isError ? (
            <LoadError error={tasks.error} onRetry={() => void tasks.refetch()} />
          ) : tab === 'kanban' ? (
            <KanbanBoard
              projectId={p.id}
              tasks={tasks.data}
              user={user}
              today={todayIso()}
              addingTo={addingTo}
              setAddingTo={setAddingTo}
            />
          ) : tab === 'schedule' ? (
            <div className="stack">
              <ClientProjectView id={p.id} embedded section="schedule" onTaskOpen={setOpenTaskId} />
              <FreelancerProjectTools id={p.id} section="schedule" />
              <ScheduleList tasks={tasks.data} onOpen={setOpenTaskId} />
            </div>
          ) : (
            <TimelineView
              tasks={tasks.data}
              projectStart={p.start_date}
              projectDue={p.due_date}
              onOpen={setOpenTaskId}
            />
          )}
        </>
      )}

      {section === 'billing' && (
        <>
          <BillingStages
            project={p}
            onLinkContract={() => setLinkingContract('link')}
            onReplaceContract={() => setLinkingContract('replace')}
          />
          <ClientProjectView id={p.id} embedded section="finance" />
        </>
      )}

      {section === 'deliveries' && (
        <div className="stack">
          {/* 일하는 순서대로: 방향 고르기(시안·셀렉) → 완성본 검수 → 자료 */}
          <DraftBoardCard projectId={p.id} jobType={p.job_type} tasks={tasks.data ?? []} />
          {p.job_type === 'photography' && <SelectionCard projectId={p.id} />}
          <FreelancerProjectTools id={p.id} section="deliveries" />
          <ClientProjectView id={p.id} embedded section="deliveries" />
          <AttachmentsCard projectId={p.id} tasks={tasks.data ?? []} jobType={p.job_type} />
        </div>
      )}

      {section === 'conversation' && (
        <div className="stack">
          <FilterTabs
            label="대화 및 공유 보기"
            items={[
              { value: 'chat', label: '실시간 대화·자료' },
              { value: 'share', label: '공유 링크·수정 요청' },
            ]}
            value={commSubTab}
            onChange={setCommSubTab}
          />
          {commSubTab === 'chat' ? (
            <ClientProjectView id={p.id} embedded section="conversation" />
          ) : (
            <>
              <ShareCard projectId={p.id} />
              <RevisionCard projectId={p.id} included={p.included_revisions ?? null} />
              <FeedbackCard projectId={p.id} tasks={tasks.data ?? []} />
            </>
          )}
        </div>
      )}

      {section === 'professional' && (
        <div className="stack">
          <div className="head-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setSearchParams((previous) => {
                const next = new URLSearchParams(previous)
                next.set('engine', 'ai')
                return next
              }, { replace: true })}
            >
              AI 초안 및 기록 보기
            </button>
          </div>
          <ClientProjectView id={p.id} embedded section="professional" />
        </div>
      )}

      {section === 'members' && (
        <div className="stack">
          <ClientProjectView id={p.id} embedded section="members" />
          <FreelancerProjectTools id={p.id} section="members" />
        </div>
      )}

      {linkingContract && (
        <LinkContractDialog
          projectId={p.id}
          replacing={linkingContract === 'replace'}
          onClose={() => setLinkingContract(null)}
        />
      )}

      {editing && <EditProjectDialog project={p} onClose={() => setEditing(false)} />}
      <ProjectAiManagerDialog projectId={p.id} open={aiOpen} onClose={closeAi} />
      {openTask && <TaskDialog key={openTask.id} task={openTask} onClose={() => setOpenTaskId(null)} />}
    </>
  )
}
