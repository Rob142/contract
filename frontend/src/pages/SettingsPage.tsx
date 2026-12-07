import { useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router'

import { useLlmStatus, useTestLlm } from '../api/analysis'
import { useEmailVerificationStatus, useRequestEmailVerification } from '../api/dealEngine'
import {
  useActivateLlmModel,
  useAddLlmModel,
  useChangePassword,
  useDeleteLlmModel,
  useDeleteResidentNumber,
  useReadResidentNumber,
  useUpdateMe,
  type JobType,
  type LlmMode,
  type User,
  type UserUpdate,
} from '../api/auth'
import { ApiError, fieldErrorsOf } from '../api/client'
import { messageOf } from '../api/messages'
import { SelectField, TextField } from '../components/Field'
import { avatarInitial, JOB_TYPE_LABELS } from '../lib/format'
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
  { id: 'ai', label: 'AI 설정' },
  { id: 'security', label: '보안' },
] as const

const JOB_OPTIONS = Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))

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
    <div className="resident-box" style={{ marginTop: 18 }}>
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
          <p className="field-hint">하이픈 없이 숫자 13자리(6자리 + 7자리)를 입력해 주세요.</p>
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
        서버에서 암호화해 저장하며, 전체 보기 요청은 브라우저에 캐시되지 않고 감사 로그에 기록됩니다.
      </p>
    </div>
  )
}

/** 12 내 정보와 설정 */
export function SettingsPage() {
  const user = useOutletContext<User>()
  const location = useLocation()
  const update = useUpdateMe()
  const llm = useLlmStatus()

  const initialTab = location.hash ? location.hash.replace('#', '') : 'profile'
  const [saved, setSaved] = useState(() => toForm(user))
  const [form, setForm] = useState(saved)
  const [prevUserMode, setPrevUserMode] = useState(user.default_llm_mode)
  if (prevUserMode !== user.default_llm_mode) {
    setPrevUserMode(user.default_llm_mode)
    const synced = syncDefaultLlmMode(prevUserMode, user.default_llm_mode, saved, form)
    setSaved(synced.saved)
    setForm(synced.form)
  }
  const [activeSection, setActiveSection] = useState<string>(
    SECTIONS.some((s) => s.id === initialTab) ? initialTab : 'profile',
  )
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
            <p className="page-eyebrow">나의 워크스페이스</p>
            <h1 className="page-title">내 정보와 설정</h1>
            <p className="page-desc">프로필, 문서 발행 정보, AI 모델을 관리하세요.</p>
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
            <a
              key={s.id}
              href={`#${s.id}`}
              className={activeSection === s.id ? 'active' : undefined}
              onClick={() => setActiveSection(s.id)}
            >
              {s.label}
            </a>
          ))}
        </nav>

        {update.isError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 24 }}>
            {messageOf(update.error)}
          </div>
        )}

        <div className="grid-2">
          <section id="profile" className="card settings-section" aria-labelledby="profile-title">
            <h2 id="profile-title" className="card-title">
              프로필
            </h2>
            <div className="profile-head">
              <span className="avatar avatar-lg">{avatarInitial(saved.name)}</span>
              <div>
                <strong>{saved.name}</strong>
                <span>{saved.job_type ? `기본 직업군 · ${JOB_TYPE_LABELS[saved.job_type]}` : '기본 직업군 미설정'}</span>
              </div>
            </div>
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
                label="기본 직업군"
                options={form.job_type ? JOB_OPTIONS : [{ value: '', label: '프리랜서 직업군 선택' }, ...JOB_OPTIONS]}
                value={form.job_type ?? ''}
                onChange={(e) => set('job_type', e.target.value as JobType)}
                hint="프리랜서로 일을 받을 때 적용할 직업군이에요. 클라이언트로만 이용한다면 비워둘 수 있어요."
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
                fieldClassName="span-2"
              />
            </div>
            <ResidentNumberSection user={user} />
            <p className="field-hint" style={{ margin: '16px 0 0' }}>
              발행된 인보이스에는 발행 시점의 정보가 유지됩니다.
            </p>
          </section>
        </div>

        <section
          id="ai"
          className="card settings-section"
          aria-labelledby="ai-title"
          style={{ marginTop: 24 }}
        >
          <div className="between" style={{ marginBottom: 16 }}>
            <h2 id="ai-title" className="card-title" style={{ margin: 0 }}>
              AI 설정
            </h2>
            <span className={llm.data?.commercial?.available ? 'badge badge-green badge-wrap' : 'badge badge-gray badge-wrap'}>
              AI 모델: {llm.data?.commercial?.available ? `${llm.data.commercial.model ?? '연결됨'}` : '미등록'}
            </span>
          </div>

          <div className="form-grid">
            <TextField
              label="기본 검토 직업군"
              value={form.job_type ? JOB_TYPE_LABELS[form.job_type] : '직업군 미선택'}
              readOnly
              hint="프로필의 기본 직업군을 따라요."
            />
          </div>
          <p className="field-hint" style={{ margin: '12px 0 0' }}>
            외부 AI 전송 전 이메일·전화번호·계좌번호는 자동으로 마스킹돼요.
          </p>
        </section>
      </form>

      <AiModelManagerSection user={user} />

      <SecuritySection />
    </div>
  )
}

/** AI 모델 추가 및 목록 관리 */
function AiModelManagerSection({ user }: { user: User }) {
  const addModel = useAddLlmModel()
  const activateModel = useActivateLlmModel()
  const deleteModel = useDeleteLlmModel()
  const testLlm = useTestLlm()

  const [apiBase, setApiBase] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')

  const canAdd = modelName.trim() !== '' && !addModel.isPending

  const resetModelFormFeedback = () => {
    if (!testLlm.isIdle) testLlm.reset()
    if (addModel.error) addModel.reset()
  }

  const onTest = () => {
    if (!modelName.trim()) return
    if (addModel.error) addModel.reset()
    testLlm.mutate({
      mode: 'commercial',
      model: modelName.trim(),
      api_base: apiBase.trim() || undefined,
      api_key: apiKey.trim() || undefined,
    })
  }

  const onAdd = (e: FormEvent) => {
    e.preventDefault()
    if (!canAdd) return
    if (!testLlm.isIdle) testLlm.reset()
    addModel.mutate(
      {
        mode: 'commercial',
        model: modelName.trim(),
        api_base: apiBase.trim() || null,
        api_key: apiKey.trim() || null,
      },
      {
        onSuccess: () => {
          setModelName('')
          setApiKey('')
          setApiBase('')
          testLlm.reset()
        },
      },
    )
  }

  const models = (user.llm_models ?? []).filter((m) => m.mode !== 'local')

  return (
    <section className="card settings-section" aria-labelledby="ai-models-title" style={{ marginTop: 24 }}>
      <h2 id="ai-models-title" className="card-title">
        모델 추가 및 관리
      </h2>
      <p className="field-hint" style={{ marginTop: 0, marginBottom: 16 }}>
        Model 이름과 API Key를 입력해 추가하세요. OpenAI, Gemini, Claude 등 공식 API는 Base URL을 비워 두면 자동으로 연결돼요.
      </p>

      <form onSubmit={onAdd} className="form-grid" noValidate style={{ marginBottom: 24 }}>
        <TextField
          label="Model (모델명)"
          placeholder="예: gpt-4o, gemini-2.5-flash, claude-sonnet-4-5"
          value={modelName}
          onChange={(e) => {
            setModelName(e.target.value)
            resetModelFormFeedback()
          }}
          maxLength={200}
        />
        <TextField
          label="API Key"
          type="password"
          autoComplete="new-password"
          placeholder="API Key 입력 (예: sk-..., AIza...)"
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value)
            resetModelFormFeedback()
          }}
          maxLength={500}
        />
        <div className="span-2">
          <TextField
            label="Base URL (선택 · 커스텀 게이트웨이)"
            placeholder="예: https://api.openai.com/v1 (공식 Gemini·OpenAI·Claude는 비워도 자동 연결)"
            value={apiBase}
            onChange={(e) => {
              setApiBase(e.target.value)
              resetModelFormFeedback()
            }}
            maxLength={500}
          />
        </div>

        <div className="span-2 between" style={{ marginTop: 4, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            {testLlm.isSuccess && (
              <div className="alert alert-success" role="status">
                {testLlm.data.message}
              </div>
            )}
            {testLlm.isError && (
              <div className="alert alert-error" role="alert">
                {messageOf(testLlm.error)}
              </div>
            )}
            {addModel.isError && (
              <div className="alert alert-error" role="alert">
                {messageOf(addModel.error)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!modelName.trim() || testLlm.isPending}
              onClick={onTest}
            >
              {testLlm.isPending ? '테스트 중…' : '연결 테스트'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canAdd}>
              {addModel.isPending ? '추가 중…' : '+ 모델 추가'}
            </button>
          </div>
        </div>
      </form>

      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 20 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>
          등록된 모델 ({models.length})
        </h3>
        {(activateModel.isError || deleteModel.isError) && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>
            {messageOf(activateModel.error ?? deleteModel.error)}
          </div>
        )}
        {models.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            아직 등록된 모델이 없어요. 위에서 사용할 모델을 추가해 주세요.
          </p>
        ) : (
          <ul className="row-list" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {models.map((item) => (
              <li
                key={item.id}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '14px 16px',
                  border: item.is_active ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  background: item.is_active ? 'var(--color-primary-soft)' : 'var(--color-surface)',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 220px', overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className="badge badge-gray">AI API</span>
                    <strong style={{ fontSize: 15 }}>{item.model}</strong>
                    {item.is_active && <span className="badge badge-green">사용 중</span>}
                  </div>
                  <span className="muted small">
                    Base URL: {item.api_base ?? '(공식 기본 엔드포인트)'} · API Key: {item.has_api_key ? '저장됨 (••••)' : '없음'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {!item.is_active && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={activateModel.isPending}
                      onClick={() => {
                        activateModel.reset()
                        deleteModel.reset()
                        activateModel.mutate(item.id)
                      }}
                    >
                      사용하기
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger-text btn-sm"
                    disabled={deleteModel.isPending}
                    onClick={() => {
                      activateModel.reset()
                      deleteModel.reset()
                      deleteModel.mutate(item.id)
                    }}
                  >
                    삭제
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="notice" style={{ marginTop: 20 }}>
        <p>상용 모델 전송은 분석할 때마다 확인합니다. API 키는 서버에만 보관되며 화면 응답이나 로그에 노출되지 않습니다.</p>
      </div>
    </section>
  )
}

function EmailVerificationCard() {
  const status = useEmailVerificationStatus()
  const request = useRequestEmailVerification()
  const [issuedPath, setIssuedPath] = useState('')

  return (
    <section className="card settings-section" aria-label="이메일 인증" style={{ marginTop: 24 }}>
      <div className="card-head">
        <h2 className="card-title">이메일 소유권 확인</h2>
        <span className={status.data?.email_verified ? 'de-pill de-pill-ok' : 'de-pill de-pill-warn'}>
          {status.data?.email_verified ? '인증 완료' : '미인증'}
        </span>
      </div>
      <p className="muted small" style={{ marginBottom: 14 }}>
        현재 계정 이메일(<strong>{status.data?.email ?? '확인 중'}</strong>)의 소유권을 확인하면 초대 수락과 프로젝트
        권한 부여를 더 안전하게 보호할 수 있습니다.
      </p>
      {!status.data?.email_verified && (
        <div className="row">
          <button
            type="button"
            className="btn btn-primary"
            disabled={request.isPending}
            onClick={() =>
              request.mutate(undefined, {
                onSuccess: (res) => {
                  if (res.verification_path) setIssuedPath(res.verification_path)
                },
              })
            }
          >
            {request.isPending ? '요청 중…' : '이메일 인증 요청'}
          </button>
          <Link to="/verify-email" className="btn btn-secondary">
            토큰 직접 입력
          </Link>
        </div>
      )}
      {request.error && <p className="alert alert-error" style={{ marginTop: 10 }}>{messageOf(request.error)}</p>}
      {issuedPath && (
        <p className="de-banner de-banner-ok" style={{ marginTop: 12 }}>
          인증 링크가 발급되었습니다.{' '}
          <Link to={issuedPath} className="link-strong">
            여기를 눌러 인증 완료하기 →
          </Link>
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
      <EmailVerificationCard />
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
