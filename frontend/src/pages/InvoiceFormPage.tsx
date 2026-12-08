import { useCS, type ClientProject } from '../api/clientService'
import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router'

import { useMe } from '../api/auth'
import { messageOf } from '../api/messages'
import {
  isInvoiceConflict,
  useBillingCandidates,
  useInvoice,
  useSaveInvoice,
  type BillingCandidates,
  type InvoiceDetail,
  type InvoiceInput,
  type InvoiceItemInput,
} from '../api/invoices'
import { useProjects } from '../api/projects'
import { FieldShell, SelectField, TextField } from '../components/Field'
import { EmptyState, LoadError, Loading } from '../components/ui'
import { resolveInvoicePrefill, type InvoicePrefillResult } from '../lib/balanceBilling'
import { addDaysIso, formatWon, groupDigits, invoiceAmountError, normalizeInvoiceAmount, todayKstIso } from '../lib/format'
import { newIdempotencyKey } from '../lib/idempotency'
import { invoiceIssuerReady } from '../lib/invoiceStatus'
import {
  computeInvoiceTotals,
  extraQuoteRemaining,
  findIncompleteExtras,
  hourlyAmount,
  parseWonBigInt,
} from '../lib/invoiceCalc'

type StagePick = {
  checked: boolean
  amount: string
  basisNote: string
  basisConfirmed: boolean
  approvalVersion: string
  entitlementId: string | null
  externalExceptionReason: string | null
}
type ExtraRow = {
  description: string
  detail: string
  amount: string
  quantity?: string
  taskId?: string | null
  extraQuoteId?: string | null
  entitlementId?: string | null
  externalExceptionReason?: string | null
  basisNote?: string | null
}

const VAT_NOTE = '부가가치세 10%'
const WITHHOLDING_NOTE = '사업소득 3.3% 원천징수'

type TaxEntry =
  | { mode: 'hidden' | 'vat' | 'withholding' }
  | { mode: 'manual'; tax: string; withholding: string }

function InvoiceAmountField({ label, value, onChange, error }: {
  label: string
  value: string
  onChange: (value: string) => void
  error?: string
}) {
  const invalidAmount = invoiceAmountError(value)
  const message = invalidAmount ?? error
  return (
    <FieldShell label={label} error={message}>
      {({ inputId, describedBy }) => (
        <div className="input-with-suffix">
          <input
            id={inputId}
            className="input"
            inputMode="numeric"
            autoComplete="off"
            placeholder="0"
            aria-invalid={Boolean(message) || undefined}
            aria-describedby={describedBy}
            value={invalidAmount ? value : groupDigits(value)}
            onChange={(e) => onChange(normalizeInvoiceAmount(e.target.value))}
          />
          <span className="input-suffix" aria-hidden="true">원</span>
        </div>
      )}
    </FieldShell>
  )
}

const defaultDueDate = () => addDaysIso(todayKstIso(), 14)

function InvoiceForm({
  projectId,
  candidates,
  initial,
  projectName,
  prefill,
}: {
  projectId: string
  candidates: BillingCandidates
  initial?: InvoiceDetail
  projectName?: string
  prefill: InvoicePrefillResult
}) {
  const navigate = useNavigate()
  const save = useSaveInvoice(initial?.id)
  const canSaveDraft = !initial || initial.status === 'draft'
  const [openedAsDraft] = useState(initial?.status === 'draft')
  const submittingRef = useRef(false)
  const draftRequest = useRef<{ payload: string; key: string } | null>(null)
  const items = initial?.items ?? []
  const entitlements = candidates.entitlements ?? []
  const canAddContractAmount = entitlements.length === 0 && candidates.payment_terms.length === 0
  const clientProject = useCS<ClientProject>(`/projects/${projectId}`)
  const approvals =
    clientProject.data?.deliveries.filter(
      (d) => d.current && d.state === 'approved',
    ) ?? []

  // 제목을 직접 고치기 전에는 고른 항목으로 자동 제안한다 (UX 문서 4장 A)
  const [manualTitle, setManualTitle] = useState<string | null>(initial?.title ?? null)
  const [globalApproval, setGlobalApproval] = useState(initial?.items[0]?.approval_version_id ?? '')
  const [dueDate, setDueDate] = useState(initial?.due_date ?? defaultDueDate())
  const [stages, setStages] = useState<Record<string, StagePick>>(() =>
    Object.fromEntries(
      candidates.payment_terms.map((t) => {
        const existing = items.find(
          (i) =>
            i.kind === 'payment_stage' &&
            i.payment_term_id === t.payment_term_id,
        )
        return [
          t.payment_term_id,
          {
            checked: Boolean(existing) || prefill.preselectedTermIds.has(t.payment_term_id),
            amount: existing?.unit_price ?? (t.remaining_amount === '0' ? '' : t.remaining_amount),
            basisNote: existing?.basis_note ?? (t.requirement ? `${t.requirement.replace(/\s*후$/, '')} 확인` : ''),
            basisConfirmed: Boolean(existing?.basis_confirmed_at),
            approvalVersion: existing?.approval_version_id ?? '',
            entitlementId: existing?.entitlement_id ?? null,
            externalExceptionReason: existing?.external_exception_reason ?? null,
          },
        ]
      }),
    ),
  )
  const hourlyTasks = candidates.tasks.filter(
    (t) => t.hours !== null && t.hourly_rate !== null,
  )
  const [hourly, setHourly] = useState<Record<string, boolean>>(() =>
    Object.fromEntries(
      hourlyTasks.map((t) => [
        t.task_id,
        items.some((i) => i.kind === 'hourly' && i.task_id === t.task_id),
      ]),
    ),
  )
  const [extras, setExtras] = useState<ExtraRow[]>(() => {
    if (items.length > 0) {
      return items
        .filter((i) => i.kind === 'extra' || i.kind === 'task')
        .map((i) => ({
          description: i.description,
          detail: i.detail ?? '',
          amount: i.unit_price,
          quantity: i.quantity,
          taskId: i.kind === 'task' ? i.task_id : null,
          extraQuoteId: i.extra_quote_id ?? null,
          entitlementId: i.entitlement_id ?? null,
          externalExceptionReason: i.external_exception_reason ?? null,
          basisNote: i.basis_note ?? null,
        }))
    }
    if (canAddContractAmount && prefill.prefillAmount) {
      return [
        {
          description: projectName ? `${projectName} 잔금` : '프로젝트 잔금',
          detail: '',
          amount: prefill.prefillAmount,
        },
      ]
    }
    return []
  })
  const [taxEntry, setTaxEntry] = useState<TaxEntry>(() => {
    const tax = initial?.tax_amount ?? '0'
    const withholding = initial?.withholding_amount ?? '0'
    if (tax === '0' && withholding === '0') return { mode: 'hidden' }
    return { mode: 'manual', tax: tax === '0' ? '' : tax, withholding: withholding === '0' ? '' : withholding }
  })
  const showTax = taxEntry.mode !== 'hidden'
  const [adjustmentNote, setAdjustmentNote] = useState(initial?.adjustment_note ?? '')

  const setStage = (id: string, patch: Partial<StagePick>) =>
    setStages((s) => ({ ...s, [id]: { ...s[id]!, ...patch } }))
  const setExtra = (i: number, patch: Partial<ExtraRow>) =>
    setExtras((rows) => rows.map((r, j) => (j === i ? { ...r, ...patch } : r)))

  const pickedStages = candidates.payment_terms.filter(
    (t) => stages[t.payment_term_id]?.checked,
  )
  const pickedHourly = hourlyTasks.filter((t) => hourly[t.task_id])
  const selectedEntitlementIds = new Set([
    ...extras.map((row) => row.entitlementId),
    ...pickedStages.map((term) => stages[term.payment_term_id]?.entitlementId),
    ...pickedHourly.map((task) => items.find((item) => item.kind === 'hourly' && item.task_id === task.task_id)?.entitlement_id),
  ])
  const validExtras = extras.filter((r) => r.description.trim() && r.amount)
  const incompleteExtras = findIncompleteExtras(extras)

  const suggestedTitle = (() => {
    const parts: string[] = []
    if (pickedStages.length > 0)
      parts.push(pickedStages.map((t) => t.label).join(' + '))
    if (pickedHourly.length > 0) parts.push(`시간제 ${pickedHourly.length}건`)
    if (validExtras.length > 0) parts.push(`추가 작업 ${validExtras.length}건`)
    const core = parts.join(' · ')
    return (core ? (projectName ? `${projectName} ${core}` : core) : '').slice(
      0,
      100,
    )
  })()
  const title = manualTitle ?? suggestedTitle

  const { subtotal } = computeInvoiceTotals(
    pickedStages.map((t) => stages[t.payment_term_id]!.amount).filter((amount) => !invoiceAmountError(amount)),
    pickedHourly.map((t) => ({ hours: t.hours!, hourly_rate: t.hourly_rate! })),
    validExtras
      .filter((row) => !invoiceAmountError(row.amount))
      .map((row) => hourlyAmount(row.quantity ?? '1', row.amount).toString()),
    '',
    '',
  )
  const tax = taxEntry.mode === 'vat' ? ((subtotal * 10n + 50n) / 100n).toString()
    : taxEntry.mode === 'manual' ? taxEntry.tax : ''
  const withholding = taxEntry.mode === 'withholding' ? ((subtotal * 33n + 500n) / 1000n).toString()
    : taxEntry.mode === 'manual' ? taxEntry.withholding : ''
  const adjustment = (invoiceAmountError(tax) ? 0n : parseWonBigInt(tax)) -
    (invoiceAmountError(withholding) ? 0n : parseWonBigInt(withholding))
  const total = subtotal + adjustment
  const setManualTax = (amounts: { tax: string; withholding: string }) => {
    if ((taxEntry.mode === 'vat' && adjustmentNote === VAT_NOTE) ||
      (taxEntry.mode === 'withholding' && adjustmentNote === WITHHOLDING_NOTE)) {
      setAdjustmentNote('')
    }
    setTaxEntry({ mode: 'manual', ...amounts })
  }
  const hasInvalidAmount = [
    ...pickedStages.map((term) => stages[term.payment_term_id]!.amount),
    ...extras.map((row) => row.amount),
    tax,
    withholding,
  ].some(invoiceAmountError)
  const needsBasis = (term: BillingCandidates['payment_terms'][number]) =>
    items.find((item) => item.payment_term_id === term.payment_term_id)?.basis_confirmation_required
    ?? Boolean(term.requirement?.trim())

  const overLimit = pickedStages.filter((t) => parseWonBigInt(stages[t.payment_term_id]!.amount) > parseWonBigInt(t.remaining_amount))
  const missingStageAmount = pickedStages.some((t) => !stages[t.payment_term_id]!.amount)
  const itemCount = pickedStages.length + pickedHourly.length + validExtras.length
  const valid =
    canSaveDraft &&
    title.trim() !== '' &&
    itemCount > 0 &&
    incompleteExtras.length === 0 &&
    total >= 0n &&
    overLimit.length === 0 &&
    !missingStageAmount &&
    !hasInvalidAmount

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid || submittingRef.current) return
    const body: InvoiceItemInput[] = [
      ...pickedStages.map((t) => {
        const pick = stages[t.payment_term_id]!
        return {
          kind: 'payment_stage' as const,
          description: `${t.label} 청구`,
          quantity: '1',
          unit_price: pick.amount,
          payment_term_id: t.payment_term_id,
          basis_note: pick.basisNote.trim() || null,
          basis_confirmed: pick.basisConfirmed,
          approval_version_id: pick.approvalVersion || null,
          entitlement_id: pick.entitlementId,
          external_exception_reason: pick.externalExceptionReason,
        }
      }),
      ...pickedHourly.map((t) => {
        const existing = items.find((i) => i.kind === 'hourly' && i.task_id === t.task_id)
        return {
          kind: 'hourly' as const,
          description: t.title,
          quantity: t.hours!,
          basis_confirmed: false,
          detail: `확인된 작업 시간 ${t.hours}시간`,
          unit_price: t.hourly_rate!,
          task_id: t.task_id,
          entitlement_id: existing?.entitlement_id ?? null,
          external_exception_reason: existing?.external_exception_reason ?? null,
        }
      }),
      ...validExtras.map((r) => ({
        kind: r.taskId ? 'task' as const : 'extra' as const,
        task_id: r.taskId,
        description: r.description.trim(),
        quantity: r.quantity ?? '1',
        detail: r.detail.trim() || null,
        unit_price: r.amount,
        extra_quote_id: r.extraQuoteId ?? null,
        entitlement_id: r.entitlementId ?? null,
        external_exception_reason: r.externalExceptionReason ?? null,
        basis_note: r.basisNote?.trim() || '합의한 추가 작업',
        basis_confirmed: true,
      })),
    ]
    const payload: InvoiceInput & { version?: string } = {
      project_id: projectId,
      title: title.trim(),
      due_date: dueDate || null,
      items: body.map((item) => ({
        ...item,
        approval_version_id: item.approval_version_id || globalApproval || null,
      })),
      tax_amount: tax || '0',
      withholding_amount: withholding || '0',
      adjustment_note: adjustmentNote.trim() || null,
      ...(initial ? { version: initial.version } : {}),
    }
    const serialized = JSON.stringify(payload)
    if (draftRequest.current?.payload !== serialized) {
      draftRequest.current = { payload: serialized, key: newIdempotencyKey() }
    }
    submittingRef.current = true
    void save.mutateAsync({ body: payload, idempotencyKey: draftRequest.current.key })
      .then((inv) => navigate(`/invoices/${inv.id}`, { replace: true }), () => undefined)
      .finally(() => { submittingRef.current = false })
  }

  if (initial && !canSaveDraft && !openedAsDraft) {
    return (
      <div className="center-block">
        <p>발행된 인보이스는 고칠 수 없어요. 취소한 뒤 재발행해 주세요.</p>
        <Link to={`/invoices/${initial.id}`} className="btn btn-secondary">
          인보이스로 돌아가기
        </Link>
      </div>
    )
  }

  return (
    <form onSubmit={onSubmit} noValidate className="contract-layout">
      <div className="stack">
        <section className="card">
          <h2 className="card-title">고객 승인 근거</h2>
          <SelectField
            label="이 청구에 연결할 결과물 승인 (선택)"
            value={globalApproval}
            options={[
              { value: '', label: '연결 안 함' },
              ...approvals.map((d) => ({
                value: d.id,
                label: `${d.title} v${d.seq} · 승인됨`,
              })),
            ]}
            onChange={(e) => setGlobalApproval(e.target.value)}
            hint="지급 조건을 확인한 뒤 연결하세요. 선택한 승인자·시각·버전은 발행 기록에 보존됩니다. 자동 발행하지 않습니다."
          />
        </section>
        <section className="card" aria-labelledby="stage-title">
          <h2 id="stage-title" className="card-title">
            계약 지급 단계
          </h2>
          {candidates.payment_terms.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              계약서로 만든 프로젝트가 아니라 지급 단계가 없어요. 아래 추가
              항목으로 청구하거나, 계약서에서 프로젝트를 만들어 주세요.
            </p>
          ) : (
            <ul className="pick-list">
              {candidates.payment_terms.map((t) => {
                const pick = stages[t.payment_term_id]!
                const done = t.remaining_amount === '0'
                return (
                  <li
                    key={t.payment_term_id}
                    className={pick.checked ? 'is-picked' : undefined}
                  >
                    <label className="checkbox pick-head">
                      <input
                        type="checkbox"
                        checked={pick.checked}
                        disabled={done && !pick.checked}
                        onChange={(e) =>
                          setStage(t.payment_term_id, {
                            checked: e.target.checked,
                          })
                        }
                      />
                      <strong>{t.label}</strong>
                      <span className="muted">
                        {formatWon(t.amount)}
                        {t.billed_amount !== '0' && ` · 남은 금액 ${formatWon(t.remaining_amount)}`}
                      </span>
                      {done && (
                        <span className="badge badge-green">청구 완료</span>
                      )}
                    </label>
                    {t.drafted_amount !== '0' && !initial && (
                      <p className="field-hint">
                        다른 초안에 {formatWon(t.drafted_amount)}이 잡혀 있어요.
                        발행할 때 한도를 다시 확인해요.
                      </p>
                    )}
                    {pick.checked && (
                      <div className="pick-body">
                        <InvoiceAmountField
                          label="청구 금액"
                          value={pick.amount}
                          onChange={(v) => setStage(t.payment_term_id, { amount: v })}
                          error={parseWonBigInt(pick.amount) > parseWonBigInt(t.remaining_amount) ? `남은 금액 ${formatWon(t.remaining_amount)}을 넘을 수 없어요.` : undefined}
                        />
                        {needsBasis(t) && (
                          <div className="requirement">
                            {t.requirement && <p className="small">지급 조건: <strong>{t.requirement}</strong></p>}
                            <TextField
                              label="확인한 내용"
                              value={pick.basisNote}
                              maxLength={200}
                              onChange={(e) =>
                                setStage(t.payment_term_id, {
                                  basisNote: e.target.value,
                                })
                              }
                            />
                            <label className="checkbox">
                              <input
                                type="checkbox"
                                checked={pick.basisConfirmed}
                                onChange={(e) =>
                                  setStage(t.payment_term_id, {
                                    basisConfirmed: e.target.checked,
                                  })
                                }
                              />
                              지급 조건을 확인했습니다 (발행 전 필수)
                            </label>
                          </div>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}
        </section>

        {hourlyTasks.length > 0 && (
          <section className="card" aria-labelledby="hourly-title">
            <h2 id="hourly-title" className="card-title">
              시간제 작업
            </h2>
            <ul className="pick-list">
              {hourlyTasks.map((t) => (
                <li key={t.task_id}>
                  <label className="checkbox pick-head">
                    <input
                      type="checkbox"
                      checked={hourly[t.task_id] ?? false}
                      onChange={(e) =>
                        setHourly((h) => ({
                          ...h,
                          [t.task_id]: e.target.checked,
                        }))
                      }
                    />
                    <strong>{t.title}</strong>
                    <span className="muted">
                      {t.hours}시간 × {formatWon(t.hourly_rate)} ={' '}
                      {formatWon(
                        hourlyAmount(t.hours!, t.hourly_rate!).toString(),
                      )}
                      {t.billed_amount !== '0' &&
                        ` · 청구됨 ${formatWon(t.billed_amount)}`}
                    </span>
                  </label>
                </li>
              ))}
            </ul>
          </section>
        )}

        {entitlements.length > 0 && (
          <section className="card" aria-labelledby="invoice-entitlements-title">
            <h2 id="invoice-entitlements-title" className="card-title">계약된 청구 항목</h2>
            <ul className="pick-list">
              {entitlements.map((entitlement) => {
                const { entitlement_id: id, eligibility_status: status } = entitlement
                const exhausted = status === 'exhausted' || parseWonBigInt(entitlement.remaining_amount) <= 0n
                const available = !exhausted && (status === 'eligible' || status === 'partially_billed')
                const added = selectedEntitlementIds.has(id)
                return (
                  <li key={id}>
                    <div className="row pick-head">
                      <strong>{entitlement.label}</strong>
                      {exhausted && <span className="de-pill de-pill-neutral">청구 완료</span>}
                      {status === 'blocked' && <span className="de-pill de-pill-danger">청구 불가</span>}
                    </div>
                    <p className="muted small">
                      합의 {formatWon(entitlement.amount)} · 남은 금액 {formatWon(entitlement.remaining_amount)}
                      {entitlement.drafted_amount !== '0' && ` (초안 ${formatWon(entitlement.drafted_amount)})`}
                    </p>
                    {status === 'blocked' && entitlement.block_reasons.map((reason, index) => (
                      <p key={`${reason.code}-${index}`} className="field-error">{reason.message}</p>
                    ))}
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      aria-label={`${entitlement.label} ${added ? '추가됨' : '청구 항목에 추가'}`}
                      disabled={!available || added}
                      onClick={() => setExtras((rows) => [...rows, {
                        description: entitlement.label,
                        detail: '',
                        amount: entitlement.remaining_amount,
                        entitlementId: id,
                        basisNote: '합의된 청구 항목',
                      }])}
                    >
                      {added ? '추가됨' : '청구 항목에 추가'}
                    </button>
                  </li>
                )
              })}
            </ul>
          </section>
        )}

        <section className="card" aria-labelledby="extra-title">
          <div className="card-head">
            <h2 id="extra-title" className="card-title">
              추가 작업
            </h2>
            <button
              type="button"
              className="link-button"
              onClick={() =>
                setExtras((r) => [
                  ...r,
                  { description: '', detail: '', amount: '' },
                ])
              }
            >
              + 항목 추가
            </button>
          </div>
          {((canAddContractAmount && candidates.project_contract_amount) || (candidates.extra_quotes?.length ?? 0) > 0) && (
            <div className="row" style={{ flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {canAddContractAmount && candidates.project_contract_amount && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setExtras((r) => [
                      ...r,
                      {
                        description: projectName ? `${projectName} 용역 대금` : '프로젝트 용역 대금',
                        detail: '',
                        amount: candidates.project_contract_amount ?? '',
                      },
                    ])
                  }
                >
                  + 프로젝트 계약 금액 ({formatWon(candidates.project_contract_amount)})
                </button>
              )}
              {(candidates.extra_quotes ?? []).map((q) => {
                const { remaining } = extraQuoteRemaining(q)
                const alreadyAdded = extras.some((r) => r.extraQuoteId === q.extra_quote_id)
                const exhausted = remaining <= 0n
                return (
                  <button
                    key={q.extra_quote_id}
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={exhausted || alreadyAdded}
                    onClick={() =>
                      setExtras((r) => [
                        ...r,
                        {
                          description: q.title,
                          detail: q.description ?? '',
                          amount: remaining.toString(),
                          extraQuoteId: q.extra_quote_id,
                        },
                      ])
                    }
                  >
                    + 추가 견적: {q.title} ({exhausted ? '청구 완료' : alreadyAdded ? '추가됨' : formatWon(remaining.toString())})
                  </button>
                )
              })}
            </div>
          )}
          {extras.length === 0 ? (
            <p className="muted" style={{ margin: 0 }}>
              거래처와 금액을 합의한 추가 작업만 넣어 주세요.
            </p>
          ) : (
            <ul className="edit-rows">
              {extras.map((r, i) => {
                const isIncomplete = Boolean(r.description.trim()) !== Boolean(r.amount)
                return (
                  <li key={i}>
                    <input
                      className="input"
                      aria-label="항목"
                      aria-invalid={isIncomplete && !r.description.trim() ? true : undefined}
                      placeholder="항목 (예: 배너 2종 추가)"
                      value={r.description}
                      maxLength={200}
                      onChange={(e) => setExtra(i, { description: e.target.value })}
                    />
                    <input
                      className="input input-sm"
                      aria-label="금액"
                      aria-invalid={Boolean(invoiceAmountError(r.amount) || (isIncomplete && !r.amount)) || undefined}
                      aria-describedby={invoiceAmountError(r.amount) ? `extra-amount-error-${i}` : undefined}
                      inputMode="numeric"
                      placeholder="금액"
                      value={invoiceAmountError(r.amount) ? r.amount : groupDigits(r.amount)}
                      onChange={(e) => setExtra(i, { amount: normalizeInvoiceAmount(e.target.value) })}
                    />
                    {invoiceAmountError(r.amount) && (
                      <span id={`extra-amount-error-${i}`} className="field-error" role="alert">{invoiceAmountError(r.amount)}</span>
                    )}
                    {r.entitlementId && (
                      <span className="badge badge-info">계약 조건 연결됨</span>
                    )}
                    <button type="button" className="icon-button fh-btn-danger-trace" aria-label="항목 삭제" onClick={() => setExtras((rows) => rows.filter((_, j) => j !== i))}>
                      ×
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
          {incompleteExtras.length > 0 && (
            <p className="field-error" role="alert" style={{ marginTop: 10 }}>
              추가 작업 행의 항목명과 금액을 모두 입력하거나 빈 행을 삭제해 주세요.
            </p>
          )}
        </section>
      </div>

      <aside className="contract-side">
        <section className="card" aria-labelledby="summary-title">
          <h2 id="summary-title" className="card-title">
            청구 내용
          </h2>
          <div className="stack-sm">
            <TextField
              label="제목"
              placeholder="예: 디자인 잔금"
              value={title}
              onChange={(e) => setManualTitle(e.target.value)}
              maxLength={100}
            />
            <TextField
              label="지급 기한"
              type="date"
              value={dueDate}
              onChange={(e) => setDueDate(e.target.value)}
              hint="발행할 때 필요해요."
            />
            <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={subtotal <= 0n}
                aria-pressed={taxEntry.mode === 'vat'}
                onClick={() => {
                  setTaxEntry({ mode: 'vat' })
                  setAdjustmentNote(VAT_NOTE)
                }}
              >
                + 부가세 10%
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={subtotal <= 0n}
                aria-pressed={taxEntry.mode === 'withholding'}
                onClick={() => {
                  setTaxEntry({ mode: 'withholding' })
                  setAdjustmentNote(WITHHOLDING_NOTE)
                }}
              >
                − 원천징수 3.3%
              </button>
              {showTax && (
                <button
                  type="button"
                  className="btn btn-danger-text btn-sm"
                  onClick={() => {
                    setTaxEntry({ mode: 'hidden' })
                    setAdjustmentNote('')
                  }}
                >
                  세금 초기화
                </button>
              )}
            </div>
            {showTax ? (
              <>
                <InvoiceAmountField label="세액" value={tax} onChange={(value) => setManualTax({ tax: value, withholding })} />
                <InvoiceAmountField
                  label="원천징수"
                  value={withholding}
                  onChange={(value) => setManualTax({ tax, withholding: value })}
                />
                <TextField
                  label="조정 근거"
                  placeholder="예: 사업소득 3.3% 원천징수"
                  value={adjustmentNote}
                  maxLength={300}
                  onChange={(e) => setAdjustmentNote(e.target.value)}
                />
              </>
            ) : (
              <button type="button" className="link-button" onClick={() => setTaxEntry({ mode: 'manual', tax: '', withholding: '' })}>
                + 세액·원천징수 직접 입력
              </button>
            )}
          </div>
          <dl className="money-box inv-summary-box" style={{ marginTop: 16 }}>
            <div>
              <dt>항목 합계</dt>
              <dd className="mono-num">{formatWon(subtotal.toString())}</dd>
            </div>
            {showTax && (
              <div>
                <dt>세액 − 원천징수</dt>
                <dd className="mono-num">{formatWon(adjustment.toString())}</dd>
              </div>
            )}
            <div className="inv-summary-total">
              <dt>총 청구 금액</dt>
              <dd className="total-amount mono-num">{formatWon(total.toString())}</dd>
            </div>
          </dl>
          <p className="field-hint" style={{ margin: '0 0 12px' }}>
            초안은 미수액에 포함되지 않아요.
          </p>
          {pickedStages.some((t) => needsBasis(t) && !stages[t.payment_term_id]?.basisConfirmed) && (
            <p className="field-hint" style={{ color: 'var(--color-warning-text)', margin: '0 0 12px' }}>
              지급 조건 확인 체크가 비어 있어요. 지금 체크해 두시면 저장 후 바로 발행할 수 있어요.
            </p>
          )}
          {initial && !canSaveDraft && (
            <p className="field-error" role="alert">
              이미 발행된 인보이스예요. 입력한 내용은 이 화면에서 확인할 수 있어요.{' '}
              <Link to={`/invoices/${initial.id}`}>발행본 보기</Link>
            </p>
          )}
          {canSaveDraft && save.isError && (
            <div
              className="alert alert-error"
              role="alert"
              style={{ marginBottom: 12 }}
            >
              {initial && isInvoiceConflict(save.error)
                ? '최신 초안 버전을 불러왔어요. 입력한 내용은 그대로 두었으니 확인한 뒤 다시 저장해 주세요.'
                : messageOf(save.error)}
            </div>
          )}
          <button
            type="submit"
            className="btn btn-primary btn-block"
            disabled={!valid || save.isPending}
          >
            {save.isPending ? '저장 중…' : '초안 저장'}
          </button>
          {itemCount === 0 && <p className="field-hint">청구할 항목을 하나 이상 골라 주세요.</p>}
          {itemCount > 0 && title.trim() === '' && <p className="field-error">인보이스 제목을 입력해 주세요.</p>}
          {incompleteExtras.length > 0 && <p className="field-error">입력 중인 추가 작업의 항목명과 금액을 모두 채워 주세요.</p>}
          {total < 0n && <p className="field-error">원천징수 금액이 항목 합계와 세액을 합친 금액보다 클 수 없어요.</p>}
          {overLimit.length > 0 && <p className="field-error">남은 청구 한도를 넘은 지급 단계 금액을 조정해 주세요.</p>}
          {missingStageAmount && <p className="field-error">선택한 지급 단계의 청구 금액을 입력해 주세요.</p>}
        </section>
      </aside>
    </form>
  )
}

/** 인보이스 작성(/invoices/new?project=)과 초안 수정(/invoices/:id/edit) */
export function InvoiceFormPage() {
  const { invoiceId } = useParams()
  const [searchParams, setSearchParams] = useSearchParams()
  const existing = useInvoice(invoiceId ?? '')
  const projects = useProjects('all')
  const me = useMe()
  const editing = Boolean(invoiceId)
  const projectId = editing ? (existing.data?.project_id ?? null) : searchParams.get('project')
  const termParam = searchParams.get('term')
  const prefillParam = searchParams.get('prefill')
  const amountParam = searchParams.get('amount')
  const candidates = useBillingCandidates(projectId)
  const projectName = existing.data?.project_name ?? projects.data?.items.find((p) => p.id === projectId)?.name

  if (editing && existing.isPending) return <Loading />
  if (editing && existing.isError && !existing.data)
    return (
      <LoadError
        error={existing.error}
        onRetry={() => void existing.refetch()}
      />
    )
  const issuerMissing = me.data && !invoiceIssuerReady(me.data)

  const projectOptions = (projects.data?.items ?? [])
    .filter((p) => p.status !== 'archived' || p.id === projectId)
    .map((p) => ({ value: p.id, label: `${p.name} · ${p.client.name}` }))

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">
            <Link to="/invoices">인보이스</Link>
          </p>
          <h1 className="page-title">
            {editing ? '인보이스 초안 수정' : '인보이스 작성'}
          </h1>
        </div>
      </div>

      {issuerMissing && (
        <div className="banner banner-warn" role="alert" style={{ marginBottom: 20 }}>
          <div>
            <strong>발행자·계좌 정보가 비어 있어요.</strong>
            <p className="small" style={{ marginTop: 4 }}>
              초안을 저장한 뒤 발행 창에서 이름·연락처·입금 계좌를 입력할 수 있어요.
            </p>
          </div>
        </div>
      )}

      {!editing && (
        <section className="card" style={{ marginBottom: 24 }}>
          {projects.isPending ? (
            <Loading />
          ) : projects.isError ? (
            <LoadError error={projects.error} onRetry={() => void projects.refetch()} />
          ) : projectOptions.length === 0 ? (
            <EmptyState title="먼저 프로젝트를 만들어 주세요.">
              <Link to="/projects" className="btn btn-secondary">
                프로젝트로 가기
              </Link>
            </EmptyState>
          ) : (
            <SelectField
              label="청구할 프로젝트"
              options={[
                { value: '', label: '프로젝트를 선택하세요' },
                ...projectOptions,
              ]}
              value={projectId ?? ''}
              onChange={(e) =>
                setSearchParams(
                  e.target.value ? { project: e.target.value } : {},
                  { replace: true },
                )
              }
            />
          )}
        </section>
      )}

      {projectId &&
        (candidates.isPending ? (
          <Loading />
        ) : candidates.isError ? (
          <LoadError
            error={candidates.error}
            onRetry={() => void candidates.refetch()}
          />
        ) : (
          <InvoiceForm
            key={editing ? invoiceId : `${projectId}:${termParam ?? ''}:${prefillParam ?? ''}:${amountParam ?? ''}`}
            projectId={projectId}
            candidates={candidates.data}
            initial={existing.data}
            projectName={projectName}
            prefill={resolveInvoicePrefill(
              candidates.data,
              { term: termParam, prefill: prefillParam, amount: amountParam },
              editing,
            )}
          />
        ))}
    </>
  )
}
