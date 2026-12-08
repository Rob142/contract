import { useRef, useState, type FormEvent } from 'react'
import { Link, useNavigate, useOutletContext, useParams } from 'react-router'

import { useUpdateMe, type User } from '../api/auth'

import { ApiError } from '../api/client'
import {
  invoicePdfUrl,
  isInvoiceConflict,
  receiptPdfUrl,
  useCancelInvoice,
  useDeleteInvoice,
  useInvoice,
  useIssueInvoice,
  useRecordPayment,
  useReissueInvoice,
  useVoidPayment,
  type InvoiceDetail,
  type PaymentInput,
} from '../api/invoices'
import { messageOf } from '../api/messages'
import { Dialog, confirmDiscard } from '../components/Dialog'
import { SelectField, TextField } from '../components/Field'
import { LoadError, Loading, ProgressBar } from '../components/ui'
import { copyTextToClipboard } from '../lib/clipboard'
import { formatFullDate, formatMonthDay, formatWon, groupDigits, invoiceAmountError, localDateOf, normalizeInvoiceAmount, todayKstIso } from '../lib/format'
import { newIdempotencyKey } from '../lib/idempotency'
import { parseWonBigInt } from '../lib/invoiceCalc'
import { invoiceBadge, invoiceIssuerReady, PAYMENT_METHOD_LABELS } from '../lib/invoiceStatus'
import { showToast } from '../lib/toast'
import { NotFoundPage } from './NotFoundPage'

type Snapshot = {
  issuer: {
    name: string
    display_name: string | null
    contact: string | null
    email?: string | null
    phone?: string | null
    bank_name: string | null
    bank_account: string | null
    bank_account_holder?: string | null
  }
  client: { name: string }
  project: { name: string }
  contract: { title: string; version_no: number } | null
  items: { description: string; detail: string | null; quantity: string; unit_price: string; amount: string; payment_term: { label: string; requirement: string | null } | null }[]
}

/** 문서 미리보기: 발행본은 고정된 스냅샷으로, 초안은 현재 항목으로 그린다 */
function DocumentPreview({ invoice }: { invoice: InvoiceDetail }) {
  const snap = invoice.snapshot as Snapshot | null
  const items = snap
    ? snap.items
    : invoice.items.map((i) => ({ description: i.description, detail: i.detail, quantity: i.quantity, unit_price: i.unit_price, amount: i.amount, payment_term: null }))
  const quantity = (q: string) => q.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1')

  return (
    <div className="doc-preview">
      <div className="doc-toolbar">
        <span className="muted">{snap ? '발행 문서 미리보기' : '초안 미리보기'}</span>
        <span className={invoice.status === 'draft' ? 'badge badge-gray' : invoice.status === 'cancelled' ? 'badge badge-red' : 'badge badge-green'}>
          {invoice.status === 'draft' ? '초안' : invoice.status === 'cancelled' ? '취소됨' : '발행 완료'}
        </span>
      </div>
      <div className="doc-frame">
        <article className={invoice.status === 'cancelled' ? 'doc-page is-void' : 'doc-page'}>
          {invoice.status === 'cancelled' && <p className="alert alert-error">취소된 인보이스예요. 입금하지 마세요.</p>}
          <p className="doc-eyebrow">{invoice.invoice_no ?? '초안'}</p>
          <h2 className="doc-title">인보이스</h2>
          <div className="doc-parties">
            <div>
              <span className="muted small">발행자</span>
              <strong>{snap ? snap.issuer.display_name || snap.issuer.name : '발행 시 확정'}</strong>
              {snap && (
                <>
                  {[snap.issuer.email, snap.issuer.phone].filter(Boolean).length > 0 ? (
                    <span className="muted small">{[snap.issuer.email, snap.issuer.phone].filter(Boolean).join(' · ')}</span>
                  ) : (
                    snap.issuer.contact && <span className="muted small">{snap.issuer.contact}</span>
                  )}
                </>
              )}
            </div>
            <div>
              <span className="muted small">청구 대상</span>
              <strong>{snap ? snap.client.name : invoice.client_name}</strong>
              <span className="muted small">{invoice.title}</span>
            </div>
          </div>
          <table className="doc-items">
            <tbody>
              {items.map((item, i) => (
                <tr key={i}>
                  <td>
                    <div className="doc-item-main">
                      <strong>{item.description}</strong>
                      {item.detail && <span className="muted small">{item.detail}</span>}
                      <span className="muted small">
                        수량 {quantity(item.quantity)} × 단가 {formatWon(item.unit_price)}
                      </span>
                    </div>
                  </td>
                  <td className="num">{formatWon(item.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {(invoice.tax_amount !== '0' || invoice.withholding_amount !== '0') && (
            <p className="muted small doc-adjust">
              공급가액 {formatWon(invoice.subtotal)}
              {invoice.tax_amount !== '0' && ` · 세액 ${formatWon(invoice.tax_amount)}`}
              {invoice.withholding_amount !== '0' && ` · 원천징수 −${formatWon(invoice.withholding_amount)}`}
            </p>
          )}
          <div className="doc-total">
            <strong>총 청구 금액</strong>
            <span className="mono-num">{formatWon(invoice.total)}</span>
          </div>
          <p className="muted small">지급 기한 {invoice.due_date ? formatFullDate(invoice.due_date) : '미정'}</p>
          {snap?.issuer.bank_name && (
            <p className="muted small">
              입금 계좌 {snap.issuer.bank_name} {snap.issuer.bank_account}
              {snap.issuer.bank_account_holder ? ` (예금주 ${snap.issuer.bank_account_holder})` : ''}
            </p>
          )}
          <p className="doc-foot">입금 계좌와 금액은 발행 시 확인한 정보로 표시됩니다. 세금계산서가 아닙니다.</p>
        </article>
      </div>
    </div>
  )
}

const ISSUER_FIELDS = [
  { name: 'issuer_name', label: '발행자명', type: 'text', maxLength: 100, required: true },
  { name: 'issuer_email', label: '발행자 이메일', type: 'email', maxLength: 200 },
  { name: 'issuer_phone', label: '발행자 전화번호', type: 'tel', maxLength: 50 },
  { name: 'bank_name', label: '입금 은행', type: 'text', maxLength: 50, required: true },
  { name: 'bank_account', label: '계좌번호', type: 'text', maxLength: 100, required: true },
  { name: 'bank_account_holder', label: '예금주 (선택)', type: 'text', maxLength: 100 },
] as const

/** 발행 전 점검표 (UX 문서 4장 A). 모두 통과해야 발행 버튼이 켜진다. */
function IssueDialog({ invoice, user, onClose }: { invoice: InvoiceDetail; user: User; onClose: () => void }) {
  const issue = useIssueInvoice(invoice.id)
  const updateIssuer = useUpdateMe()
  const [dueDateOverride, setDueDateOverride] = useState<string | null>(null)
  const dueDate = dueDateOverride ?? invoice.due_date ?? ''
  const issueRequest = useRef<{ payload: string; key: string } | null>(null)
  const [issuer, setIssuer] = useState(() => {
    const contact = user.issuer_contact ?? ''
    return {
      issuer_name: user.issuer_name ?? '',
      issuer_email: user.issuer_email ?? (contact.includes('@') ? contact : ''),
      issuer_phone: user.issuer_phone ?? (!contact.includes('@') ? contact : ''),
      bank_name: user.bank_name ?? '',
      bank_account: user.bank_account ?? '',
      bank_account_holder: user.bank_account_holder ?? '',
    }
  })

  const unconfirmed = invoice.items.filter((i) => i.basis_confirmation_required && !i.basis_confirmed_at)
  const issuerReady = invoiceIssuerReady(user)
  const issuerFormReady = invoiceIssuerReady({ ...issuer, issuer_contact: null })
  const positiveAmount = parseWonBigInt(invoice.total) > 0n &&
    invoice.items.some((item) => parseWonBigInt(item.amount) > 0n)
  const checks = [
    {
      ok: positiveAmount,
      label: '청구 금액 (1원 이상)',
      note: positiveAmount
        ? `${formatWon(invoice.total)} 청구`
        : '청구할 금액이 1원 이상이어야 하고, 1원 이상인 항목이 하나는 있어야 해요.',
    },
    {
      ok: Boolean(dueDate),
      label: '지급 기한',
      note: dueDate ? `${formatFullDate(dueDate)}까지 입금 요청` : '지급 기한을 정해 주세요.',
    },
    {
      ok: unconfirmed.length === 0,
      label: '지급 조건 확인',
      note: unconfirmed.length
        ? `아직 조건을 확인하지 않은 단계가 있어요: ${unconfirmed.map((i) => i.description).join(', ')}`
        : '청구한 지급 단계의 조건을 모두 확인했어요.',
    },
    {
      ok: issuerReady,
      label: '문서 발행 정보',
      note: `${user.issuer_display_name || user.issuer_name} · ${user.bank_name} ${user.bank_account ?? ''}${user.bank_account_holder ? ` (${user.bank_account_holder})` : ''}`,
    },
  ]
  const allPass = invoice.status === 'draft' && checks.every((c) => c.ok)

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!allPass || issue.isPending) return
    const body = { dueDate: dueDate || null, version: invoice.issue_version }
    const payload = JSON.stringify(body)
    if (issueRequest.current?.payload !== payload) {
      issueRequest.current = { payload, key: newIdempotencyKey() }
    }
    issue.mutate({ ...body, idempotencyKey: issueRequest.current.key }, { onSuccess: onClose })
  }

  const saveIssuer = (e: FormEvent) => {
    e.preventDefault()
    if (!issuerFormReady || updateIssuer.isPending) return
    updateIssuer.mutate({
      issuer_name: issuer.issuer_name.trim(),
      issuer_email: issuer.issuer_email.trim() || null,
      issuer_phone: issuer.issuer_phone.trim() || null,
      bank_name: issuer.bank_name.trim(),
      bank_account: issuer.bank_account.trim(),
      bank_account_holder: issuer.bank_account_holder.trim() || null,
    }, { onSuccess: () => showToast('발행 정보를 저장했어요.') })
  }

  return (
    <Dialog
      open
      onClose={onClose}
      title="인보이스 발행"
      busy={updateIssuer.isPending || issue.isPending}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={onClose} disabled={updateIssuer.isPending || issue.isPending}>
            취소
          </button>
          <button
            type="submit"
            form={issuerReady ? 'issue-form' : 'issue-issuer-form'}
            className="btn btn-primary"
            disabled={issuerReady ? !allPass || issue.isPending : !issuerFormReady || updateIssuer.isPending}
          >
            {issuerReady
              ? issue.isPending ? '발행 중…' : `${formatWon(invoice.total)} 발행`
              : updateIssuer.isPending ? '저장 중…' : '발행 정보 저장'}
          </button>
        </>
      }
    >
      <form id="issue-form" onSubmit={onSubmit} className="stack-sm" aria-busy={issue.isPending}>
        <p style={{ margin: 0 }}>
          발행하면 거래처·발행자 정보와 항목·금액이 이 시점 내용으로 고정되고 문서 번호가 붙어요. 이후에는 고칠 수 없고 취소 후 재발행만 할 수 있어요.
        </p>
        <TextField label="지급 기한" type="date" value={dueDate} onChange={(e) => setDueDateOverride(e.target.value)} />
        {issuerReady && (
          <ul className="issue-checklist" aria-label="발행 전 점검">
            {checks.map((c) => (
              <li key={c.label} className={c.ok ? 'is-ok' : 'is-missing'}>
                <span className="issue-check-mark" aria-hidden="true">
                  {c.ok ? '✓' : '!'}
                </span>
                <div>
                  <strong>{c.label}</strong>
                  <span className={c.ok ? 'muted small' : 'field-error small'}>
                    {c.note}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {issue.isError && (
          <div className="alert alert-error" role="alert">
            {isInvoiceConflict(issue.error)
              ? '초안이 변경되어 최신 금액을 다시 확인해 주세요'
              : messageOf(issue.error)}
            {issue.error instanceof ApiError && issue.error.code === 'over_billed' && Array.isArray(issue.error.details) && (
              <ul className="small">
                {(
                  issue.error.details as {
                    payment_term?: string
                    task?: string
                    extra_quote?: string
                    limit: string
                    already_billed: string
                  }[]
                ).map((d, idx) => (
                  <li key={d.payment_term ?? d.task ?? d.extra_quote ?? idx}>
                    {d.payment_term ?? d.task ?? d.extra_quote ?? '항목'}: 한도 {formatWon(d.limit)}, 이미 청구 {formatWon(d.already_billed)}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </form>
      {!issuerReady && (
        <form id="issue-issuer-form" onSubmit={saveIssuer} className="stack-sm" aria-busy={updateIssuer.isPending} style={{ marginTop: 20 }}>
          <div>
            <h3 className="card-title">문서 발행 정보</h3>
            <p className="field-hint">연락처는 이메일이나 전화번호 중 하나를 입력해 주세요. 저장한 정보는 다음 인보이스에도 사용돼요.</p>
          </div>
          <div className="form-grid">
            {ISSUER_FIELDS.map(({ name, label, type, maxLength, ...field }) => (
              <TextField
                key={name}
                label={label}
                type={type}
                maxLength={maxLength}
                autoComplete={name === 'bank_account' ? 'off' : undefined}
                value={issuer[name]}
                onChange={(e) => setIssuer((current) => ({ ...current, [name]: e.target.value }))}
                disabled={updateIssuer.isPending}
                {...field}
              />
            ))}
          </div>
          {updateIssuer.isError && <p className="field-error" role="alert">{messageOf(updateIssuer.error)}</p>}
        </form>
      )}
    </Dialog>
  )
}

function PaymentDialog({ invoice, pending, error, onSubmitPayment, onClose }: {
  invoice: InvoiceDetail
  pending: boolean
  error: unknown
  onSubmitPayment: (body: PaymentInput) => void
  onClose: () => void
}) {
  const todayKst = todayKstIso()
  const [defaultAmount] = useState(() => {
    const whole = parseWonBigInt(invoice.balance)
    return whole > 0n ? whole.toString() : ''
  })
  const [amount, setAmount] = useState(defaultAmount)
  const [paidOn, setPaidOn] = useState(todayKst)
  const [method, setMethod] = useState<PaymentInput['method']>('bank_transfer')
  const [memo, setMemo] = useState('')
  const [checked, setChecked] = useState(false)
  const amountError = invoiceAmountError(amount)
  const over = parseWonBigInt(amount) > parseWonBigInt(invoice.balance)
  const close = () => {
    if (pending) return
    if (confirmDiscard(amount !== defaultAmount || paidOn !== todayKst || method !== 'bank_transfer' || memo.trim() !== '')) onClose()
  }
  const valid = !amountError && parseWonBigInt(amount) > 0n && !over && Boolean(paidOn) && paidOn <= todayKst && checked

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!valid || pending) return
    onSubmitPayment({ amount, paid_on: paidOn, method, memo: memo.trim() || null })
  }

  return (
    <Dialog
      open
      onClose={close}
      title="입금 기록"
      busy={pending}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={close} disabled={pending}>
            취소
          </button>
          <button type="submit" form="payment-form" className="btn btn-primary" disabled={!valid || pending}>
            {pending ? '기록 중…' : '입금 기록'}
          </button>
        </>
      }
    >
      <form id="payment-form" onSubmit={onSubmit} className="form-grid" aria-busy={pending} noValidate>
        <TextField
          label="입금액 (원)"
          inputMode="numeric"
          autoComplete="off"
          value={amountError ? amount : groupDigits(amount)}
          onChange={(e) => setAmount(normalizeInvoiceAmount(e.target.value))}
          disabled={pending}
          error={amountError ?? (over ? `잔액 ${formatWon(invoice.balance)}보다 많이 기록할 수 없어요.` : undefined)}
          fieldClassName="span-2"
        />
        <TextField label="입금일" type="date" disabled={pending} value={paidOn} max={todayKst} onChange={(e) => setPaidOn(e.target.value)} />
        <SelectField
          label="입금 방법"
          disabled={pending}
          options={Object.entries(PAYMENT_METHOD_LABELS).map(([value, label]) => ({ value, label }))}
          value={method}
          onChange={(e) => {
            const value = e.target.value
            if (value === 'bank_transfer' || value === 'cash' || value === 'card' || value === 'other') setMethod(value)
          }}
        />
        <TextField label="메모 (선택)" disabled={pending} placeholder="예: 잔금 일부" value={memo} maxLength={300} onChange={(e) => setMemo(e.target.value)} fieldClassName="span-2" />
        <label className="checkbox span-2">
          <input type="checkbox" checked={checked} disabled={pending} onChange={(e) => setChecked(e.target.checked)} />
          통장 등에서 실제 입금을 확인했습니다
        </label>
        {Boolean(error) && (
          <div className="alert alert-error span-2" role="alert">
            {messageOf(error)}
          </div>
        )}
      </form>
    </Dialog>
  )
}

function ReasonDialog({
  title,
  description,
  confirmLabel,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  title: string
  description: string
  confirmLabel: string
  pending: boolean
  error: unknown
  onConfirm: (reason: string) => void
  onClose: () => void
}) {
  const [reason, setReason] = useState('')
  const close = () => {
    if (confirmDiscard(reason.trim() !== '')) onClose()
  }
  return (
    <Dialog
      open
      onClose={close}
      title={title}
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={close}>
            닫기
          </button>
          <button type="button" className="btn btn-danger" disabled={!reason.trim() || pending} onClick={() => onConfirm(reason.trim())}>
            {confirmLabel}
          </button>
        </>
      }
    >
      <p style={{ marginTop: 0 }}>{description}</p>
      <TextField label="사유" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} autoFocus />
      {Boolean(error) && (
        <div className="alert alert-error" role="alert" style={{ marginTop: 12 }}>
          {messageOf(error)}
        </div>
      )}
    </Dialog>
  )
}

type Modal = { kind: 'issue' } | { kind: 'payment' } | { kind: 'cancel' } | { kind: 'void'; paymentId: string } | null

function MessageCopyCard({ invoice }: { invoice: InvoiceDetail }) {
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null)
  const previewRef = useRef<HTMLTextAreaElement>(null)
  const snap = invoice.snapshot as Snapshot | null
  const client = snap?.client.name ?? invoice.client_name
  const issuer = snap?.issuer.display_name || snap?.issuer.name || '담당자'
  const bank = snap?.issuer.bank_name && snap?.issuer.bank_account ? `${snap.issuer.bank_name} ${snap.issuer.bank_account}` : '(계좌 정보)'
  const due = invoice.due_date ? formatFullDate(invoice.due_date) : '협의된 기한'
  const amount = formatWon(invoice.balance)
  const paidAmount = formatWon(invoice.paid_amount)
  const isPaid = invoice.payment_status === 'paid'
  const needsPayment = !isPaid && parseWonBigInt(invoice.balance) > 0n
  const isLate = Boolean(invoice.due_date && invoice.due_date < todayKstIso())
  const no = invoice.invoice_no ?? '인보이스'

  const templates = [
    {
      key: 'issue',
      label: '발행 안내',
      visible: !isPaid,
      text: `안녕하세요 ${client} 담당자님, ${issuer}입니다.\n\n'${invoice.title}' 인보이스(${no})를 전달드립니다.\n- 청구 금액: ${formatWon(invoice.total)}${invoice.payment_status === 'partial' ? `\n- 확인한 입금액: ${paidAmount}\n- 남은 금액: ${amount}` : ''}\n- 지급 기한: ${due}\n- 입금 계좌: ${bank}\n\n확인 부탁드립니다. 감사합니다!`,
    },
    {
      key: 'remind',
      label: '입금 리마인드',
      visible: needsPayment && !isLate,
      text: `안녕하세요 ${client} 담당자님, ${issuer}입니다.\n\n인보이스(${no})의 남은 금액을 안내드립니다.\n- 남은 금액: ${amount}\n- 지급 기한: ${due}\n- 입금 계좌: ${bank}\n\n확인 부탁드립니다. 감사합니다!`,
    },
    {
      key: 'overdue',
      label: '연체 정중 독촉',
      visible: needsPayment && isLate,
      text: `안녕하세요 ${client} 담당자님, ${issuer}입니다.\n\n인보이스(${no}, 잔액 ${amount})의 지급 기한(${due})이 지나 확인차 연락드립니다.\n- 입금 계좌: ${bank}\n\n정산 일정 확인 후 회신 부탁드리겠습니다. 감사합니다.`,
    },
    {
      key: 'thanks',
      label: '입금 감사 인사',
      visible: isPaid && parseWonBigInt(invoice.paid_amount) > 0n,
      text: `안녕하세요 ${client} 담당자님, ${issuer}입니다.\n\n인보이스(${no}, ${formatWon(invoice.total)}) 입금 정상 확인되었습니다.\n빠른 처리 감사드리며, 앞으로도 좋은 작업으로 보답하겠습니다!`,
    },
  ].filter(({ visible }) => visible)
  const selected = templates.find(({ key }) => key === selectedKey)

  const copy = async (text: string) => {
    const copied = await copyTextToClipboard(text)
    setCopyStatus(copied ? 'copied' : 'failed')
    if (!copied) {
      previewRef.current?.focus()
      previewRef.current?.select()
    }
  }

  if (templates.length === 0) return null

  return (
    <section className="card" aria-label="안내 메시지 복사">
      <h2 className="card-title">클라이언트 안내 메시지</h2>
      <p className="muted small" style={{ margin: '0 0 10px' }}>
        보낼 문구를 확인한 뒤 복사할 수 있어요.
      </p>
      <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
        {templates.map((t) => (
          <button
            key={t.key}
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setCopyStatus(null)
              setSelectedKey(t.key)
            }}
          >
            {t.label}
          </button>
        ))}
      </div>
      {selected && (
        <Dialog
          open
          onClose={() => setSelectedKey(null)}
          title={`${selected.label} 미리보기`}
          footer={(
            <>
              <span className="spacer" />
              <button type="button" className="btn btn-primary" onClick={() => void copy(selected.text)}>
                문구 복사
              </button>
            </>
          )}
        >
          <textarea ref={previewRef} className="input" aria-label="보낼 문구" value={selected.text} rows={10} readOnly />
          {copyStatus && (
            <p className={copyStatus === 'failed' ? 'field-error' : 'field-hint'} role="status">
              {copyStatus === 'copied' ? '문구를 복사했어요.' : '자동 복사가 안 됐어요. 선택된 문구를 직접 복사해 주세요.'}
            </p>
          )}
        </Dialog>
      )}
    </section>
  )
}

/** 11 인보이스 상세 */
export function InvoiceDetailPage() {
  const { invoiceId = '' } = useParams()
  const navigate = useNavigate()
  const invoice = useInvoice(invoiceId)
  const remove = useDeleteInvoice(invoiceId)
  const cancel = useCancelInvoice(invoiceId)
  const reissue = useReissueInvoice(invoiceId)
  const voidPayment = useVoidPayment(invoiceId)
  const record = useRecordPayment(invoiceId)
  const paymentPending = useRef(false)
  const paymentRequest = useRef<{ payload: string; key: string } | null>(null)
  const [modal, setModal] = useState<Modal>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const user = useOutletContext<User>()

  if (!invoice.data && invoice.isError && invoice.error instanceof ApiError && invoice.error.status === 404) return <NotFoundPage />
  if (invoice.isPending) return <Loading />
  if (!invoice.data) return <LoadError error={invoice.error} onRetry={() => void invoice.refetch()} />

  const inv = invoice.data
  const badge = invoiceBadge(inv)
  const snap = inv.snapshot as Snapshot | null
  const paidRatio = inv.total === '0' ? 0 : Number((BigInt(inv.paid_amount) * 100n) / BigInt(inv.total))
  const activePayments = inv.payments.filter((p) => !p.voided_at)
  const submitPayment = (body: PaymentInput) => {
    if (paymentPending.current || inv.status !== 'issued') return
    const payload = JSON.stringify([inv.id, body])
    if (paymentRequest.current?.payload !== payload) {
      paymentRequest.current = { payload, key: newIdempotencyKey() }
    }
    paymentPending.current = true
    void record.mutateAsync({ body, idempotencyKey: paymentRequest.current.key })
      .then(() => {
        paymentRequest.current = null
        setModal(null)
      }, () => undefined)
      .finally(() => { paymentPending.current = false })
  }

  return (
    <>
      <div className="page-head">
        <div>
          <p className="page-eyebrow">
            <Link to="/invoices">인보이스</Link>
          </p>
          <h1 className="page-title">{inv.invoice_no ?? '인보이스 초안'}</h1>
          <p className="page-desc">
            <Link to={`/projects/${inv.project_id}`}>{inv.project_name}</Link> · {inv.title}
            {inv.issue_date && ` · 발행일 ${formatFullDate(inv.issue_date)}`}
          </p>
        </div>
        <div className="head-actions">
          {inv.status === 'draft' && (
            <>
              <Link to={`/invoices/${inv.id}/edit`} className="btn btn-secondary">
                초안 수정
              </Link>
              <button type="button" className="btn btn-primary" onClick={() => setModal({ kind: 'issue' })}>
                발행
              </button>
            </>
          )}
          {inv.status !== 'draft' && (
            <a
              className="btn btn-secondary"
              href={invoicePdfUrl(inv.id, true)}
              download={inv.invoice_no ? `${inv.invoice_no}${inv.status === 'cancelled' ? '-취소' : ''}.pdf` : undefined}
            >
              인보이스 PDF
            </a>
          )}
          {inv.status === 'issued' && inv.balance !== '0' && (
            <button
              type="button"
              className="btn btn-primary"
              disabled={record.isPending || modal?.kind === 'payment'}
              onClick={() => {
                if (paymentPending.current) return
                record.reset()
                setModal({ kind: 'payment' })
              }}
            >
              + 입금 기록
            </button>
          )}
        </div>
      </div>

      {inv.status === 'draft' && !invoiceIssuerReady(user) && (
        <div className="notice notice-row" role="status" style={{ marginBottom: 20 }}>
          <p>
            발행 창에서 이름·연락처·입금 계좌를 입력할 수 있어요.
          </p>
        </div>
      )}
      {inv.status === 'cancelled' && (
        <div className="alert alert-error" role="status" style={{ marginBottom: 20 }}>
          {inv.cancelled_at && `${formatFullDate(localDateOf(inv.cancelled_at))}에 `}취소한 인보이스예요. 사유: {inv.cancel_reason}
          {inv.replaced_by_invoice_id && (
            <>
              {' '}
              <Link to={`/invoices/${inv.replaced_by_invoice_id}`} className="link-strong">
                재발행본 보기
              </Link>
            </>
          )}
        </div>
      )}
      {inv.replaces_invoice_id && (
        <p className="muted small" style={{ marginTop: -16 }}>
          <Link to={`/invoices/${inv.replaces_invoice_id}`}>취소된 인보이스</Link>를 다시 발행하기 위한 문서예요.
        </p>
      )}

      {inv.status === 'issued' && inv.payment_status === 'paid' && (
        <section className="flow-next-bar" style={{ marginBottom: 20 }} aria-label="입금 완료 후 다음 단계">
          <div className="flow-next-bar-text">
            <strong>입금이 모두 완료되었어요</strong>
            <span>이번 달 수입 집계를 확인하거나, 완료된 프로젝트를 포트폴리오로 정리해 보세요.</span>
          </div>
          <div className="head-actions">
            <Link to="/settlement" className="btn btn-secondary btn-sm">
              서류·정산 보기
            </Link>
            <Link to={`/portfolio?project=${inv.project_id}`} className="btn btn-primary btn-sm">
              포트폴리오로 정리
            </Link>
          </div>
        </section>
      )}

      <div className="contract-layout">
        <DocumentPreview invoice={inv} />

        <aside className="contract-side">
          {inv.status === 'issued' && <MessageCopyCard invoice={inv} />}
          <section className="card" aria-labelledby="balance-title">
            <div className="card-head">
              <h2 id="balance-title" className="card-title">
                청구 및 입금
              </h2>
              <span className={badge.className}>{badge.label}</span>
            </div>
            <dl className="amount-list invoice-amounts">
              <div>
                <dt>청구 금액</dt>
                <dd className="mono-num">{formatWon(inv.total)}</dd>
              </div>
              <div>
                <dt>누적 입금액</dt>
                <dd className="mono-num">{inv.status === 'draft' ? '—' : formatWon(inv.paid_amount)}</dd>
              </div>
              {inv.status === 'issued' && (
                <div className="amount-strong">
                  <dt>미수 잔액</dt>
                  <dd className="mono-num">{formatWon(inv.balance)}</dd>
                </div>
              )}
            </dl>
            <p className={inv.is_overdue ? 'field-error' : 'muted'}>
              지급 기한 {inv.due_date ? formatFullDate(inv.due_date) : '미정'}
              {inv.is_overdue && ' · 기한이 지났어요'}
            </p>
            {inv.status === 'issued' && <ProgressBar value={paidRatio} label="입금 비율" />}
          </section>

          {inv.status !== 'draft' && (
            <section className="card" aria-labelledby="payments-title">
              <h2 id="payments-title" className="card-title">
                입금 기록
              </h2>
              {inv.payments.length === 0 ? (
                <p className="muted" style={{ margin: 0 }}>
                  아직 기록한 입금이 없어요.
                </p>
              ) : (
                <ul className="payment-list">
                  {inv.payments.map((p) => (
                    <li key={p.id} className={p.voided_at ? 'is-voided' : undefined}>
                      <div className="between">
                        <strong>{formatWon(p.amount)}</strong>
                        <span className="muted small">{formatFullDate(p.paid_on)}</span>
                      </div>
                      <p className="muted small">
                        {PAYMENT_METHOD_LABELS[p.method] ?? p.method}
                        {p.memo && ` · ${p.memo}`}
                      </p>
                      {p.voided_at ? (
                        <p className="small field-error">취소됨: {p.void_reason}</p>
                      ) : (
                        <div className="payment-actions">
                          <a className="btn btn-secondary" href={receiptPdfUrl(p.id, true)}>
                            입금확인서 PDF
                          </a>
                          <button
                            type="button"
                            className="btn btn-danger-text"
                            onClick={() => {
                              voidPayment.reset()
                              setModal({ kind: 'void', paymentId: p.id })
                            }}
                          >
                            입금 취소
                          </button>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}

          <section className="card" aria-labelledby="basis-title">
            <h2 id="basis-title" className="card-title">
              청구 근거
            </h2>
            {snap?.contract && (
              <p className="muted small" style={{ marginTop: 0 }}>
                {snap.contract.title} · 계약 v{snap.contract.version_no}
              </p>
            )}
            <ul className="basis-list">
              {inv.items.map((item, i) => {
                const term = snap?.items[i]?.payment_term
                return (
                  <li key={item.id}>
                    <strong>{term ? `${term.requirement ? `${term.requirement} ` : ''}${term.label}` : item.description}</strong>
                    {item.basis_note && (
                      <span className={item.basis_confirmation_required && !item.basis_confirmed_at ? 'field-error' : 'basis-ok'}>
                        {item.basis_confirmed_at ? '✓ ' : item.basis_confirmation_required ? '확인 필요: ' : ''}
                        {item.basis_note}
                        {item.basis_confirmed_at && ` · 확인 ${formatMonthDay(localDateOf(item.basis_confirmed_at))}`}
                      </span>
                    )}
                  </li>
                )
              })}
            </ul>
          </section>

          <div className="notice">
            <p>입금확인서는 직접 확인한 입금 기록을 근거로 해요. 세금계산서 또는 법정 현금영수증이 아닙니다.</p>
          </div>

          <section className="card card-quiet">
            {inv.status === 'draft' && (
              <button
                type="button"
                className="btn btn-danger-text"
                disabled={remove.isPending}
                onClick={() =>
                  confirmDelete
                    ? remove.mutate(undefined, {
                        onSuccess: () => {
                          showToast('인보이스 초안을 삭제했어요.', { tone: 'info' })
                          navigate('/invoices', { replace: true })
                        },
                      })
                    : setConfirmDelete(true)
                }
              >
                {confirmDelete ? '정말 초안을 삭제할까요?' : '초안 삭제'}
              </button>
            )}
            {inv.status === 'issued' && (
              <button
                type="button"
                className="btn btn-danger-text"
                onClick={() => {
                  cancel.reset()
                  setModal({ kind: 'cancel' })
                }}
                disabled={activePayments.length > 0}
              >
                인보이스 취소
              </button>
            )}
            {inv.status === 'issued' && activePayments.length > 0 && <p className="muted small">입금 기록이 있으면 먼저 입금을 취소해야 인보이스를 취소할 수 있어요.</p>}
            {inv.status === 'cancelled' && !inv.replaced_by_invoice_id && (
              <button
                type="button"
                className="btn btn-secondary"
                disabled={reissue.isPending}
                onClick={() =>
                  reissue.mutate(undefined, {
                    onSuccess: (copy) => {
                      showToast('재발행 초안을 만들었어요.')
                      navigate(`/invoices/${copy.id}`)
                    },
                  })
                }
              >
                같은 내용으로 재발행 초안 만들기
              </button>
            )}
            {(remove.isError || reissue.isError) && <p className="field-error">{messageOf(remove.error ?? reissue.error)}</p>}
          </section>
        </aside>
      </div>

      {modal?.kind === 'issue' && <IssueDialog invoice={inv} user={user} onClose={() => setModal(null)} />}
      {modal?.kind === 'payment' && (
        <PaymentDialog
          invoice={inv}
          pending={record.isPending}
          error={record.error}
          onSubmitPayment={submitPayment}
          onClose={() => { if (!paymentPending.current) setModal(null) }}
        />
      )}
      {modal?.kind === 'cancel' && (
        <ReasonDialog
          title="인보이스 취소"
          description="취소한 인보이스는 기록으로 남고, 같은 지급 단계를 다시 청구할 수 있게 돼요."
          confirmLabel="인보이스 취소"
          pending={cancel.isPending}
          error={cancel.error}
          onConfirm={(reason) =>
            cancel.mutate(reason, {
              onSuccess: () => {
                showToast('인보이스를 취소했어요.', { tone: 'info' })
                setModal(null)
              },
            })
          }
          onClose={() => {
            cancel.reset()
            setModal(null)
          }}
        />
      )}
      {modal?.kind === 'void' && (
        <ReasonDialog
          title="입금 기록 취소"
          description="잘못 기록한 입금은 지우지 않고 취소 이력으로 남겨요. 이 입금으로 만든 입금확인서는 무효가 돼요."
          confirmLabel="입금 취소"
          pending={voidPayment.isPending}
          error={voidPayment.error}
          onConfirm={(reason) =>
            voidPayment.mutate(
              { paymentId: modal.paymentId, reason },
              {
                onSuccess: () => {
                  showToast('입금 기록을 취소했어요.', { tone: 'info' })
                  setModal(null)
                },
              },
            )
          }
          onClose={() => {
            voidPayment.reset()
            setModal(null)
          }}
        />
      )}
    </>
  )
}
