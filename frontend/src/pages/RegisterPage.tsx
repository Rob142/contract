import { useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'

import { useRegister } from '../api/auth'
import { ApiError, fieldErrorsOf } from '../api/client'
import { messageOf } from '../api/messages'
import { Dialog } from '../components/Dialog'
import { TextField } from '../components/Field'

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const PASSWORD_MIN = 8

const SIGNUP_DOCUMENTS = {
  terms: {
    title: '이용약관',
    sections: [
      ['서비스 이용', 'Freelance Hub에서 프로젝트, 계약서, 일정과 정산을 관리할 수 있어요. 계정에는 본인의 이메일을 사용하고 비밀번호를 공유하지 마세요.'],
      ['파일과 진행 링크', '공유할 권한이 있는 자료만 올려 주세요. 비회원 공유 링크를 받은 사람은 링크에 공개된 프로젝트 정보와 결과물을 볼 수 있어요.'],
      ['계약과 정산 확인', 'AI 검토와 초안은 업무를 돕기 위한 자료예요. 계약 조건과 청구 내역은 확인한 뒤 적용해 주세요. 실제 입금은 입금 내역을 확인하고 직접 기록해 주세요.'],
    ],
  },
  privacy: {
    title: '개인정보 수집·이용 안내',
    sections: [
      ['가입할 때 받는 정보', '이름, 이메일, 비밀번호와 동의 시점을 받습니다. 비밀번호는 원문 대신 검증에 필요한 값으로 저장합니다.'],
      ['이용 목적', '계정 생성, 로그인, 이메일 인증, 초대 확인과 계정 보호에 이용합니다. 계약서나 거래처 정보는 해당 기능을 사용할 때 별도로 입력합니다.'],
      ['보관', '가입 정보는 계정을 유지하는 동안 서비스가 설치된 환경에 보관됩니다. 삭제 절차와 구체적인 보관 기간은 해당 서비스 운영자에게 문의해 주세요.'],
      ['동의 선택', '개인정보 수집·이용에 동의하지 않을 수 있습니다. 동의하지 않으면 새 계정을 만들 수 없습니다.'],
    ],
  },
}

// 서버 검증 메시지(영문) 대신 쓰는 필드별 안내
const FIELD_MESSAGES: Record<string, string> = {
  name: '이름을 입력해 주세요.',
  email: '올바른 이메일 형식이 아니에요.',
  password: `비밀번호는 ${PASSWORD_MIN}자 이상이어야 해요.`,
  mode: '이용할 화면을 선택해 주세요.',
}

/** 02 회원가입. 가입하면 바로 로그인되고 GuestOnly가 원래 목적지나 선택한 시작 화면으로 보낸다. */
export function RegisterPage() {
  const register = useRegister()
  const [searchParams] = useSearchParams()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [mode, setMode] = useState<'freelancer' | 'client' | 'later' | ''>('')
  const [agreeTerms, setAgreeTerms] = useState(false)
  const [agreePrivacy, setAgreePrivacy] = useState(false)
  const [openDocument, setOpenDocument] = useState<keyof typeof SIGNUP_DOCUMENTS | null>(null)
  const signupDocument = openDocument ? SIGNUP_DOCUMENTS[openDocument] : null
  const agree = agreeTerms && agreePrivacy
  const [touched, setTouched] = useState(false)

  const clientErrors: Record<string, string> = {}
  if (!name.trim()) clientErrors.name = FIELD_MESSAGES.name!
  if (!EMAIL_RE.test(email.trim())) clientErrors.email = FIELD_MESSAGES.email!
  if (password.length < PASSWORD_MIN) clientErrors.password = FIELD_MESSAGES.password!
  if (!mode) clientErrors.mode = FIELD_MESSAGES.mode!

  const serverErrors = Object.fromEntries(
    Object.keys(fieldErrorsOf(register.error)).map((field) => [field, FIELD_MESSAGES[field] ?? '값을 확인해 주세요.']),
  )
  const errors = touched ? { ...serverErrors, ...clientErrors } : serverErrors
  const emailTaken = register.error instanceof ApiError && register.error.code === 'email_taken'
  const formError = register.isError && Object.keys(serverErrors).length === 0 ? messageOf(register.error) : null

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (!mode || Object.keys(clientErrors).length > 0 || !agree) return
    register.mutate({
      name: name.trim(),
      email: email.trim(),
      password,
      job_type: null,
      agree_terms: agree,
      preferred_mode: mode === 'client' ? 'client' : 'freelancer',
    })
  }

  const loginHref = searchParams.get('next') ? `/login?${searchParams.toString()}` : '/login'

  return (
    <form className="auth-form" onSubmit={onSubmit} noValidate>
      <div className="auth-form-head">
        <h1>회원가입</h1>
      </div>

      <fieldset className="consent-group auth-role-group">
        <legend>먼저 어떤 일을 하시겠어요? *</legend>
        <div className="auth-role-list">
          <label className={mode === 'freelancer' ? 'auth-role-card is-selected' : 'auth-role-card'}>
            <input
              type="radio"
              name="mode"
              checked={mode === 'freelancer'}
              onChange={() => setMode('freelancer')}
              aria-invalid={(touched && !mode) || undefined}
            />
            <span>일을 받기 · 내 프리랜서 업무 시작</span>
          </label>
          <label className={mode === 'client' ? 'auth-role-card is-selected' : 'auth-role-card'}>
            <input
              type="radio"
              name="mode"
              checked={mode === 'client'}
              onChange={() => setMode('client')}
              aria-invalid={(touched && !mode) || undefined}
            />
            <span>일을 맡기기 · 의뢰 공간에서 시작</span>
          </label>
          <label className={mode === 'later' ? 'auth-role-card is-selected' : 'auth-role-card'}>
            <input
              type="radio"
              name="mode"
              checked={mode === 'later'}
              onChange={() => setMode('later')}
              aria-describedby="register-later-hint"
              aria-invalid={(touched && !mode) || undefined}
            />
            <span>나중에 선택</span>
          </label>
        </div>
        <p id="register-later-hint" className="field-hint">
          초대 링크가 있으면 가입 후 초대 화면으로 돌아가요. 일반 가입은 홈 대시보드에서 시작하며, 언제든 프리랜서 업무나 의뢰 공간을 선택할 수 있어요.
        </p>
        {errors.mode && (
          <p className="field-error" role="alert">
            {errors.mode}
          </p>
        )}
      </fieldset>

      <TextField
        label="이름"
        autoComplete="name"
        value={name}
        onChange={(e) => setName(e.target.value)}
        maxLength={50}
        error={errors.name}
      />
      <TextField
        label="이메일"
        type="email"
        inputMode="email"
        autoComplete="email"
        placeholder="name@example.com"
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        error={errors.email}
      />
      <TextField
        label="비밀번호"
        type="password"
        autoComplete="new-password"
        placeholder={`${PASSWORD_MIN}자 이상 입력하세요`}
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        maxLength={128}
        error={errors.password}
      />

      <fieldset className="consent-group auth-consent-box">
        <legend>필수 동의</legend>
        <label className="checkbox auth-consent-all">
          <input
            type="checkbox"
            checked={agree}
            onChange={(e) => {
              const checked = e.target.checked
              setAgreeTerms(checked)
              setAgreePrivacy(checked)
            }}
          />
          <strong>필수 항목 모두 동의</strong>
        </label>
        <div className="auth-consent-row">
          <label className="checkbox">
            <input
              name="agree_terms"
              type="checkbox"
              required
              checked={agreeTerms}
              onChange={(e) => setAgreeTerms(e.target.checked)}
              aria-invalid={(touched && !agreeTerms) || undefined}
            />
            [필수] 이용약관 동의
          </label>
          <button type="button" className="link-strong" onClick={() => setOpenDocument('terms')}>
            이용약관 보기
          </button>
        </div>
        <div className="auth-consent-row">
          <label className="checkbox">
            <input
              name="agree_privacy"
              type="checkbox"
              required
              checked={agreePrivacy}
              onChange={(e) => setAgreePrivacy(e.target.checked)}
              aria-invalid={(touched && !agreePrivacy) || undefined}
            />
            [필수] 개인정보 수집·이용 동의
          </label>
          <button type="button" className="link-strong" onClick={() => setOpenDocument('privacy')}>
            수집·이용 안내 보기
          </button>
        </div>
        {touched && !agree && (
          <p className="field-error" role="alert">
            필수 항목 두 가지에 각각 동의해 주세요.
          </p>
        )}
      </fieldset>

      {signupDocument && (
        <Dialog open title={signupDocument.title} onClose={() => setOpenDocument(null)}>
          <div className="stack">
            {signupDocument.sections.map(([heading, description]) => (
              <section key={heading}>
                <h3 className="card-title">{heading}</h3>
                <p>{description}</p>
              </section>
            ))}
          </div>
        </Dialog>
      )}

      {formError && (
        <div className="alert alert-error" role="alert">
          {formError}
          {emailTaken && (
            <>
              {' '}
              <Link to={loginHref} className="link-strong">
                로그인하기
              </Link>
            </>
          )}
        </div>
      )}

      <button type="submit" className="btn btn-primary btn-block" disabled={register.isPending}>
        {register.isPending ? '만드는 중…' : '계정 만들기'}
      </button>

      <p className="auth-switch">
        이미 계정이 있으신가요?
        <Link to={loginHref} className="link-strong">
          로그인
        </Link>
      </p>
    </form>
  )
}
