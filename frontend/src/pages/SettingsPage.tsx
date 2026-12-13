import { useState, type FormEvent } from 'react'
import { Moon, Sun } from 'lucide-react'
import { Link, useLocation, useOutletContext } from 'react-router'

import { useAiCredits, useEmailVerificationStatus, useRequestEmailVerification } from '../api/dealEngine'
import {
  useChangePassword,
  useDeleteResidentNumber,
  useReadResidentNumber,
  useUpdateMe,
  type JobType,
  type LlmMode,
  type User,
  type UserUpdate,
} from '../api/auth'
import { api, ApiError, fieldErrorsOf } from '../api/client'
import { messageOf } from '../api/messages'
import { SelectField, TextField } from '../components/Field'
import { JOB_TYPE_LABELS } from '../lib/format'
import { ProfileAvatar, refreshProfileAvatar } from '../components/ProfileAvatar'
import { useDemoPlan } from '../lib/demoPlan'
import { syncDefaultLlmMode } from '../lib/settingsSync'
import { showToast } from '../lib/toast'

type FormState = {
  name: string
  job_type: JobType | null
  default_llm_mode: LlmMode
  issuer_name: string
  issuer_display_name: string
  issuer_email: string
  issuer_phone: string
  bank_name: string
  bank_account: string
  bank_account_holder: string
  profile_urls: string[]
}

const OPTIONAL_TEXT_FIELDS = [
  'issuer_name',
  'issuer_display_name',
  'issuer_email',
  'issuer_phone',
  'bank_name',
  'bank_account',
  'bank_account_holder',
] as const

function validProfileUrl(value: string): boolean {
  const url = value.trim()
  if (!url || url.length > 2048 || /\s/.test(url)) return false
  try {
    const parsed = new URL(url)
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && !parsed.username && !parsed.password
  } catch {
    return false
  }
}

const SECTIONS = [
  { id: 'profile', label: '프로필' },
  { id: 'issuer', label: '문서 발행 정보' },
  { id: 'ai', label: 'AI 크레딧' },
  { id: 'security', label: '보안' },
] as const

const JOB_OPTIONS = Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))

function ProfilePhotoControls() {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')

  async function upload(file: File) {
    if (!['image/jpeg', 'image/png'].includes(file.type) || file.size > 2 * 1024 * 1024) {
      setError('2MB 이하의 JPG 또는 PNG 사진을 선택해 주세요.')
      return
    }
    setPending(true)
    setError('')
    try {
      const body = new FormData()
      body.append('file', file)
      await api<void>('PUT', '/users/me/avatar', body)
      refreshProfileAvatar()
      showToast('프로필 사진을 저장했어요.')
    } catch {
      setError('사진을 저장하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setPending(false)
    }
  }

  async function remove() {
    setPending(true)
    setError('')
    try {
      await api<void>('DELETE', '/users/me/avatar')
      refreshProfileAvatar()
      showToast('프로필 사진을 삭제했어요.')
    } catch {
      setError('사진을 삭제하지 못했어요. 다시 시도해 주세요.')
    } finally {
      setPending(false)
    }
  }

  return (
    <div className="profile-photo-controls">
      <label className="btn btn-secondary btn-sm focus-within:outline-2 focus-within:outline-offset-2">
        사진 선택
        <input type="file" accept="image/jpeg,image/png" disabled={pending} className="profile-photo-input" onChange={(event) => {
          const file = event.currentTarget.files?.[0]
          event.currentTarget.value = ''
          if (file) void upload(file)
        }} />
      </label>
      <button type="button" className="btn btn-secondary btn-sm" disabled={pending} onClick={() => void remove()}>사진 삭제</button>
      <span className="field-hint">JPG 또는 PNG · 최대 2MB</span>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

function toForm(user: User): FormState {
  const fallbackContact = user.issuer_contact ?? ''
  const email = user.issuer_email ?? (fallbackContact.includes('@') ? fallbackContact : '')
  const phone = user.issuer_phone ?? (fallbackContact && !fallbackContact.includes('@') ? fallbackContact : '')
  return {
    name: user.name,
    job_type: user.job_type,
    default_llm_mode: user.default_llm_mode,
    issuer_name: user.issuer_name ?? '',
    issuer_display_name: user.issuer_display_name ?? '',
    issuer_email: email,
    issuer_phone: phone,
    bank_name: user.bank_name ?? '',
    bank_account: user.bank_account ?? '',
    bank_account_holder: user.bank_account_holder ?? '',
    profile_urls: [...(user.profile_urls ?? [])],
  }
}

/** 바뀐 필드만 보낸다. 빈 문자열은 선택 항목이면 null(비움)로 보낸다. */
function diff(form: FormState, saved: FormState): UserUpdate {
  const changes: UserUpdate = {}
  if (form.name.trim() !== saved.name) changes.name = form.name.trim()
  if (form.job_type && form.job_type !== saved.job_type) changes.job_type = form.job_type
  if (form.default_llm_mode !== saved.default_llm_mode) changes.default_llm_mode = form.default_llm_mode
  for (const key of OPTIONAL_TEXT_FIELDS) {
    const value = form[key].trim()
    if (value !== saved[key]) changes[key] = value === '' ? null : value
  }
  const cleanUrls = form.profile_urls.map((u) => u.trim()).filter((u) => u !== '')
  const savedUrls = saved.profile_urls.map((u) => u.trim()).filter((u) => u !== '')
  if (JSON.stringify(cleanUrls) !== JSON.stringify(savedUrls)) {
    changes.profile_urls = cleanUrls
  }
  return changes
}

function ResidentNumberSection({ user }: { user: User }) {
  const update = useUpdateMe()
  const readRrn = useReadResidentNumber()
  const deleteRrn = useDeleteResidentNumber()
  const [editing, setEditing] = useState(false)
  const [first, setFirst] = useState('')
  const [last, setLast] = useState('')
  const [revealed, setRevealed] = useState<string | null>(null)
  const [statusNote, setStatusNote] = useState('')

  const masked = user.has_resident_number
    ? user.resident_first_six && user.resident_seventh
      ? `${user.resident_first_six} - ${user.resident_seventh}******`
      : '암호화 보관 중'
    : '미등록'

  const formattedRevealed = revealed && revealed.length === 13 ? `${revealed.slice(0, 6)} - ${revealed.slice(6)}` : revealed

  const onRevealToggle = () => {
    if (revealed) {
      setRevealed(null)
      return
    }
    setStatusNote('')
    readRrn.mutate(undefined, {
      onSuccess: (res) => setRevealed(res.resident_number),
    })
  }

  const onSave = () => {
    if (first.length !== 6 || last.length !== 7) return
    setStatusNote('')
    update.mutate(
      { resident_number: `${first}${last}` },
      {
        onSuccess: () => {
          setEditing(false)
          setFirst('')
          setLast('')
          setRevealed(null)
          setStatusNote('암호화해 안전하게 저장했어요.')
        },
      },
    )
  }

  const onDelete = () => {
    setStatusNote('')
    deleteRrn.mutate(undefined, {
      onSuccess: () => {
        setEditing(false)
        setRevealed(null)
        setStatusNote('저장된 주민등록번호를 삭제했어요.')
      },
    })
  }

  return (
    <div className="resident-box" style={{ marginTop: 16 }}>
      <div className="between" style={{ gap: 8, marginBottom: 6 }}>
        <span className="field-label" style={{ margin: 0 }}>
          주민등록번호 (암호화 보관 · 선택)
        </span>
        <span className={user.has_resident_number ? 'badge badge-green' : 'badge badge-gray'}>
          {user.has_resident_number ? '암호화 저장됨' : '미등록'}
        </span>
      </div>
      {!editing ? (
        <div className="row" style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <code className="resident-value">{formattedRevealed ?? masked}</code>
          {user.has_resident_number && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onRevealToggle}
              disabled={readRrn.isPending}
            >
              {readRrn.isPending ? '불러오는 중…' : revealed ? '숨기기' : '전체 보기'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              setEditing(true)
              setRevealed(null)
              setStatusNote('')
            }}
          >
            {user.has_resident_number ? '변경' : '등록'}
          </button>
          {user.has_resident_number && (
            <button
              type="button"
              className="btn btn-danger-text btn-sm"
              onClick={onDelete}
              disabled={deleteRrn.isPending}
            >
              삭제
            </button>
          )}
        </div>
      ) : (
        <div className="stack-xs" style={{ marginTop: 6 }}>
          <div className="row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <input
              className="input input-sm"
              style={{ width: 110 }}
              inputMode="numeric"
              aria-label="주민등록번호 앞 6자리"
              placeholder="앞 6자리"
              maxLength={6}
              value={first}
              onChange={(e) => setFirst(e.target.value.replace(/\D/g, '').slice(0, 6))}
            />
            <span aria-hidden="true">-</span>
            <input
              className="input input-sm"
              style={{ width: 120 }}
              type="password"
              inputMode="numeric"
              aria-label="주민등록번호 뒤 7자리"
              placeholder="뒤 7자리"
              maxLength={7}
              value={last}
              onChange={(e) => setLast(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
            <button
              type="button"
              className="btn btn-primary btn-sm"
              disabled={first.length !== 6 || last.length !== 7 || update.isPending}
              onClick={onSave}
            >
              {update.isPending ? '저장 중…' : '암호화 저장'}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => {
                setEditing(false)
                setFirst('')
                setLast('')
              }}
            >
              취소
            </button>
          </div>
        </div>
      )}
      {statusNote && (
        <p className="field-hint" role="status" style={{ marginTop: 6 }}>
          {statusNote}
        </p>
      )}
      {(readRrn.isError || update.isError || deleteRrn.isError) && (
        <p className="field-error" role="alert" style={{ marginTop: 6 }}>
          {messageOf(readRrn.error ?? update.error ?? deleteRrn.error)}
        </p>
      )}
      <p className="field-hint" style={{ marginTop: 6 }}>
        원천징수 등 정산 서류 발행용으로 암호화해 보관해요.
      </p>
    </div>
  )
}

function ThemeSelectorCard() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    typeof document !== 'undefined' && document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )

  const apply = (next: 'light' | 'dark') => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = next
    }
    try {
      localStorage.setItem('fh-theme', next)
    } catch {
      /* ignore */
    }
    setTheme(next)
  }

  return (
    <div className="settings-theme-row" role="group" aria-label="화면 테마 선택">
      <strong>화면 테마</strong>
      <div className="period-segmented settings-theme-seg">
        <button
          type="button"
          className={theme === 'light' ? 'period-tab is-active' : 'period-tab'}
          aria-pressed={theme === 'light'}
          onClick={() => apply('light')}
        >
          <Sun size={14} strokeWidth={2} aria-hidden="true" />
          <span>라이트</span>
        </button>
        <button
          type="button"
          className={theme === 'dark' ? 'period-tab is-active' : 'period-tab'}
          aria-pressed={theme === 'dark'}
          onClick={() => apply('dark')}
        >
          <Moon size={14} strokeWidth={2} aria-hidden="true" />
          <span>다크</span>
        </button>
      </div>
    </div>
  )
}

/** 12 내 정보와 설정 */
export function SettingsPage() {
  const user = useOutletContext<User>()
  const demo = useDemoPlan(user.id)
  const location = useLocation()
  const update = useUpdateMe()

  const requestedSection = location.hash.replace('#', '')
  const activeSection = SECTIONS.some((section) => section.id === requestedSection) ? requestedSection : 'profile'
  const [saved, setSaved] = useState(() => toForm(user))
  const [form, setForm] = useState(saved)
  const [prevUserMode, setPrevUserMode] = useState(user.default_llm_mode)
  if (prevUserMode !== user.default_llm_mode) {
    setPrevUserMode(user.default_llm_mode)
    const synced = syncDefaultLlmMode(prevUserMode, user.default_llm_mode, saved, form)
    setSaved(synced.saved)
    setForm(synced.form)
  }
  const [justSaved, setJustSaved] = useState(false)

  const changes = diff(form, saved)
  const dirty = Object.keys(changes).length > 0
  const nameMissing = form.name.trim() === ''
  const invalidUrl = form.profile_urls.some((u) => u.trim() !== '' && !validProfileUrl(u))
  const serverFieldErrors = fieldErrorsOf(update.error)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    setJustSaved(false)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!dirty || nameMissing || invalidUrl) return
    update.mutate(changes, {
      onSuccess: (next) => {
        const fresh = toForm(next)
        setSaved(fresh)
        setForm(fresh)
        setJustSaved(true)
        showToast('설정을 저장했어요.')
      },
    })
  }

  return (
    <div className="settings-page">
      <form onSubmit={onSubmit} noValidate>
        <div className="page-head">
          <div>
            <h1 className="page-title">내 정보와 설정</h1>
          </div>
          <div className="save-bar">
            <span className="save-status" role="status">
              {update.isError ? '' : justSaved ? '저장했어요.' : dirty ? '저장하지 않은 변경사항이 있어요.' : ''}
            </span>
            <button type="submit" className="btn btn-primary" disabled={!dirty || nameMissing || invalidUrl || update.isPending}>
              {update.isPending ? '저장 중…' : '변경사항 저장'}
            </button>
          </div>
        </div>

        <nav className="settings-tabs" aria-label="설정 섹션">
          {SECTIONS.map((s) => (
            <Link
              key={s.id}
              to={{ hash: `#${s.id}` }}
              className={activeSection === s.id ? 'active' : undefined}
              aria-current={activeSection === s.id ? 'page' : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>

        {update.isError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 24 }}>
            {messageOf(update.error)}
          </div>
        )}

        <div>
          {activeSection === 'profile' && (
          <section id="profile" className="card settings-section" aria-labelledby="profile-title">
            <h2 id="profile-title" className="card-title">
              프로필
            </h2>
            <div className="profile-head">
              <ProfileAvatar name={saved.name} userId={user.id} className="avatar-lg" />
              <div>
                <strong>{saved.name}</strong>
                <div className="profile-head-plan">
                  <span>{demo.label}</span>
                  <Link className="profile-head-plan-link" to="/plans">요금제 및 사용량</Link>
                </div>
                <span className="profile-head-job">{saved.job_type ? `기본 직군 · ${JOB_TYPE_LABELS[saved.job_type]}` : '기본 직군 미설정'}</span>
              </div>
            </div>
            <ProfilePhotoControls />
            <ThemeSelectorCard />
            <div className="form-grid">
              <TextField
                label="이름"
                autoComplete="name"
                value={form.name}
                onChange={(e) => set('name', e.target.value)}
                maxLength={50}
                error={nameMissing ? '이름을 입력해 주세요.' : serverFieldErrors.name}
              />
              <SelectField
                label="기본 직군"
                options={form.job_type ? JOB_OPTIONS : [{ value: '', label: '프리랜서 직군 선택' }, ...JOB_OPTIONS]}
                value={form.job_type ?? ''}
                onChange={(e) => set('job_type', e.target.value as JobType)}
                hint="프리랜서로 일을 받을 때 적용할 직군이에요. 클라이언트로만 이용한다면 비워둘 수 있어요."
              />
              <TextField
                label="이메일"
                type="email"
                value={user.email}
                readOnly
                fieldClassName="span-2"
                hint="로그인에 쓰는 이메일은 바꿀 수 없어요."
              />
            </div>
            <div className="profile-urls">
              {form.profile_urls.map((url, idx) => (
                <div className="profile-url-row" key={idx}>
                  <TextField
                    label={`프로필 URL ${idx + 1}`}
                    type="url"
                    placeholder="https://example.com"
                    value={url}
                    maxLength={2048}
                    error={url.trim() !== '' && !validProfileUrl(url) ? 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.' : undefined}
                    onChange={(e) => {
                      const next = [...form.profile_urls]
                      next[idx] = e.target.value
                      set('profile_urls', next)
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-danger-text"
                    aria-label={`프로필 URL ${idx + 1} 삭제`}
                    onClick={() => set('profile_urls', form.profile_urls.filter((_, i) => i !== idx))}
                  >
                    삭제
                  </button>
                </div>
              ))}
              {form.profile_urls.length < 10 && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => set('profile_urls', [...form.profile_urls, ''])}
                >
                  + 프로필 URL 추가
                </button>
              )}
            </div>
          </section>
          )}

          {activeSection === 'issuer' && (
          <section id="issuer" className="card settings-section" aria-labelledby="issuer-title">
            <h2 id="issuer-title" className="card-title">
              문서 발행 정보
            </h2>
            <div className="form-grid">
              <TextField
                label="발행자명"
                value={form.issuer_name}
                onChange={(e) => set('issuer_name', e.target.value)}
                maxLength={100}
              />
              <TextField
                label="표시 이름 또는 상호"
                value={form.issuer_display_name}
                onChange={(e) => set('issuer_display_name', e.target.value)}
                maxLength={100}
              />
              <TextField
                label="발행자 이메일"
                type="email"
                placeholder="name@example.com"
                value={form.issuer_email}
                onChange={(e) => set('issuer_email', e.target.value)}
                maxLength={200}
              />
              <TextField
                label="발행자 전화번호"
                type="tel"
                placeholder="010-1234-5678"
                value={form.issuer_phone}
                onChange={(e) => set('issuer_phone', e.target.value)}
                maxLength={50}
              />
              <div className="settings-bank-fields span-2">
                <TextField
                  label="입금 은행"
                  value={form.bank_name}
                  onChange={(e) => set('bank_name', e.target.value)}
                  maxLength={50}
                />
                <TextField
                  label="계좌번호"
                  autoComplete="off"
                  value={form.bank_account}
                  onChange={(e) => set('bank_account', e.target.value)}
                  maxLength={100}
                />
                <TextField
                  label="예금주"
                  value={form.bank_account_holder}
                  onChange={(e) => set('bank_account_holder', e.target.value)}
                  maxLength={100}
                />
              </div>
            </div>
            <ResidentNumberSection user={user} />
            <p className="field-hint" style={{ margin: '16px 0 0' }}>
              발행된 인보이스에는 발행 시점의 정보가 유지됩니다.
            </p>
          </section>
          )}
        </div>
      </form>

      {activeSection === 'profile' && <EmailVerificationCard />}
      {activeSection === 'ai' && <AiCreditsSection />}
      {activeSection === 'security' && <SecuritySection />}
    </div>
  )
}

function formatLedgerTime(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return iso.slice(0, 10)
  const mm = String(dt.getMonth() + 1).padStart(2, '0')
  const dd = String(dt.getDate()).padStart(2, '0')
  const hh = String(dt.getHours()).padStart(2, '0')
  const mi = String(dt.getMinutes()).padStart(2, '0')
  return `${mm}.${dd} ${hh}:${mi}`
}

/** 서비스 제공 AI 크레딧 현황 및 사용 원장 */
function AiCreditsSection() {
  const credits = useAiCredits()

  const data = credits.isSuccess ? credits.data : undefined
  const costs = data?.costs
  const hasCredits = Boolean(data?.has_server_ai && data.balance > 0)
  const statusLabel = !data?.has_server_ai
    ? '서비스 AI 미연결'
    : hasCredits ? '공자 AI 활성' : '남은 크레딧 없음'

  return (
    <section
      id="ai"
      className="card settings-section"
      aria-labelledby="ai-title"
      style={{ marginTop: 24 }}
    >
      <div className="between" style={{ marginBottom: 16 }}>
        <h2 id="ai-title" className="card-title" style={{ margin: 0 }}>
          AI 크레딧
        </h2>
        {data && (
          <span className={hasCredits ? 'badge badge-green badge-wrap' : 'badge badge-gray badge-wrap'}>
            {statusLabel}
          </span>
        )}
      </div>
      <Link className="link-strong mb-3 inline-block" to="/plans?view=credits">크레딧 충전·요금제 비교</Link>
      <div className="ai-credit-card">
        <div className="ai-credit-hero">
          {data && (
            <div className="ai-credit-balance-wrap">
              <div>
                <span className="muted small">잔여 크레딧</span>
                <div className="ai-credit-figure">
                  <strong>{data.balance}</strong>
                  <span>/ {data.initial_grant} 크레딧</span>
                </div>
              </div>
            </div>
          )}
          {credits.isPending && <p role="status">잔액 확인 중…</p>}
          {credits.isError && (
            <div role="alert" className="stack-sm">
              <span>크레딧 잔액을 불러오지 못했어요</span>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void credits.refetch()}>
                다시 확인
              </button>
            </div>
          )}
          <div className="ai-credit-costs" aria-label="기능별 크레딧 차감 기준">
            <span>공자 질문 {costs?.ai_chat ?? 1}크레딧</span>
            <span>요구서 할 일 추출 {costs?.extract_brief ?? 2}크레딧</span>
            <span>프로젝트 AI 초안 {costs?.project_draft ?? 2}크레딧</span>
            <span>계약 조건 검토 {costs?.contract_analysis ?? 3}크레딧</span>
          </div>
        </div>
        {data && (
          <div
            className="ai-credit-bar"
            role="progressbar"
            aria-label="잔여 크레딧"
            aria-valuenow={data.balance}
            aria-valuemin={0}
            aria-valuemax={Math.max(data.balance, data.initial_grant)}
          >
            <div
              className="ai-credit-bar-fill"
              style={{ width: `${Math.min(100, Math.round((data.balance / Math.max(1, data.initial_grant)) * 100))}%` }}
            />
          </div>
        )}
        <p className="field-hint" style={{ margin: '12px 0 0' }}>
          크레딧을 다 써도 기본 일정·정산 조회는 무료로 계속 쓸 수 있어요.
        </p>
      </div>

      {data && (
        <div className="ai-ledger-block">
          <h3 className="ai-ledger-title">최근 사용 내역</h3>
          {data.ledger.length === 0 ? (
            <p className="muted small" style={{ margin: 0 }}>
              아직 크레딧 변동 기록이 없어요. AI 매니저에게 질문하거나 요구서를 분석하면 내역이 여기에 기록돼요.
            </p>
          ) : (
            <ul className="ai-ledger-list">
              {data.ledger.slice(0, 12).map((row) => (
                <li key={row.id} className="ai-ledger-row">
                  <div className="ai-ledger-main">
                    <strong>{row.label}</strong>
                    <span className="muted small">
                      {row.note} · {formatLedgerTime(row.created_at)}
                    </span>
                  </div>
                  <div className="ai-ledger-right">
                    <span className={row.delta > 0 ? 'ai-ledger-delta is-plus' : 'ai-ledger-delta'}>
                      {row.delta > 0 ? `+${row.delta}` : row.delta}
                    </span>
                    <span className="muted small">잔여 {row.balance_after}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}

function EmailVerificationCard() {
  const status = useEmailVerificationStatus()
  const request = useRequestEmailVerification()
  const issuedPath = request.data?.verification_path

  return (
    <section className="card settings-section" aria-label="이메일 인증" style={{ marginTop: 24 }}>
      <div className="card-head">
        <h2 className="card-title">이메일 인증</h2>
        <span className={status.data?.email_verified ? 'de-pill de-pill-ok' : 'de-pill de-pill-warn'}>
          {status.data?.email_verified ? '인증 완료' : '미인증'}
        </span>
      </div>
      <p className="muted small" style={{ marginBottom: 12 }}>
        현재 계정 이메일(<strong>{status.data?.email ?? '확인 중'}</strong>)을 인증하면 초대 수락과 프로젝트 권한
        관리에 사용할 수 있어요.
      </p>
      {!status.data?.email_verified && (
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={request.isPending}
            onClick={() => request.mutate()}
          >
            {request.isPending ? '요청 중…' : '이메일 인증 요청'}
          </button>
          <Link to="/verify-email" className="btn btn-secondary">
            인증 코드 직접 입력
          </Link>
        </div>
      )}
      {request.error && <p className="alert alert-error" style={{ marginTop: 12 }}>{messageOf(request.error)}</p>}
      {request.isSuccess && !request.data.already_verified && (
        <p className="de-banner de-banner-ok" role="status" style={{ marginTop: 12 }}>
          {issuedPath ? (
            <>
              인증 링크가 발급되었어요.{' '}
              <Link to={issuedPath} className="link-strong">
                이메일 인증 완료하기
              </Link>
            </>
          ) : '인증 메일을 보냈어요. 메일함을 확인해 주세요.'}
        </p>
      )}
    </section>
  )
}

/** 설정의 "보안": 비밀번호 변경. 바꾸면 다른 기기의 세션은 로그아웃된다. */
function SecuritySection() {
  const change = useChangePassword()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [done, setDone] = useState(false)

  const tooShort = next !== '' && next.length < 8
  const mismatch = confirmPw !== '' && next !== confirmPw
  const code = change.error instanceof ApiError ? change.error.code : null
  const canSubmit = current !== '' && next.length >= 8 && next === confirmPw && !change.isPending
  const resetPasswordState = () => {
    setDone(false)
    if (change.error) change.reset()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    change.mutate(
      { current_password: current, new_password: next },
      {
        onSuccess: () => {
          setDone(true)
          setCurrent('')
          setNext('')
          setConfirmPw('')
        },
      },
    )
  }

  return (
    <>
      <section id="security" className="card settings-section" aria-labelledby="security-title" style={{ marginTop: 24 }}>
      <h2 id="security-title" className="card-title">
        보안
      </h2>
      <form onSubmit={submit} className="form-grid" noValidate>
        <TextField
          label="현재 비밀번호"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value)
            resetPasswordState()
          }}
          fieldClassName="span-2"
          error={code === 'wrong_password' ? '현재 비밀번호가 올바르지 않아요.' : undefined}
        />
        <TextField
          label="새 비밀번호"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value)
            resetPasswordState()
          }}
          error={tooShort ? '8자 이상으로 입력해 주세요.' : code === 'same_password' ? '지금 쓰는 비밀번호와 같아요.' : undefined}
        />
        <TextField
          label="새 비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={confirmPw}
          onChange={(e) => {
            setConfirmPw(e.target.value)
            resetPasswordState()
          }}
          error={mismatch ? '새 비밀번호와 같지 않아요.' : undefined}
        />
        <div className="security-actions span-2">
          <span className="save-status" role="status">
            {change.isError && code !== 'wrong_password' && code !== 'same_password'
              ? messageOf(change.error)
              : done
                ? '비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.'
                : ''}
          </span>
          <button type="submit" className="btn btn-secondary" disabled={!canSubmit}>
            {change.isPending ? '변경 중…' : '비밀번호 변경'}
          </button>
        </div>
      </form>
      <p className="field-hint" style={{ margin: '16px 0 0' }}>
        비밀번호를 바꾸면 다른 브라우저·기기에서는 다시 로그인해야 해요.
      </p>
    </section>
    </>
  )
}
