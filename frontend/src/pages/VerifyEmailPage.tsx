import { useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { useConfirmEmailVerification, useEmailVerificationStatus } from '../api/dealEngine'
import { messageOf } from '../api/messages'

export function VerifyEmailPage() {
  const [params] = useSearchParams()
  const urlToken = params.get('token') ?? ''
  const [token, setToken] = useState(urlToken)
  const status = useEmailVerificationStatus()
  const confirm = useConfirmEmailVerification()
  const [done, setDone] = useState(false)

  return (
    <section className="card" style={{ maxWidth: 560, margin: '32px auto' }}>
      <p className="page-eyebrow">보안 · 이메일 확인</p>
      <h1 className="page-title" style={{ fontSize: 22 }}>이메일 소유권 확인</h1>
      <p className="muted" style={{ marginTop: 8 }}>
        이메일 링크를 열기만 해서는 자동 인증되지 않습니다. 현재 로그인한 계정(
        <strong>{status.data?.email ?? '확인 중'}</strong>)이 맞는지 확인한 뒤 아래 버튼을 눌러 인증을 완료해 주세요.
      </p>

      {status.data?.email_verified || done ? (
        <div className="notice" role="status" style={{ marginTop: 16 }}>
          <p>이메일 인증이 완료되었습니다. 이제 초대 수락과 프로젝트 권한 부여를 안전하게 진행할 수 있습니다.</p>
          <Link to="/settings" className="btn btn-primary" style={{ marginTop: 10 }}>
            내 정보와 설정으로 돌아가기
          </Link>
        </div>
      ) : (
        <form
          className="stack"
          style={{ marginTop: 18, display: 'grid', gap: 14 }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!token.trim()) return
            confirm.mutate(token.trim(), {
              onSuccess: () => setDone(true),
            })
          }}
        >
          <label className="field">
            <span className="field-label">인증 토큰</span>
            <input
              className="input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              placeholder="이메일에서 받은 인증 토큰을 입력해 주세요"
              required
            />
          </label>
          {confirm.error && (
            <p className="alert alert-error" role="alert">
              {messageOf(confirm.error)}
            </p>
          )}
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={confirm.isPending || !token.trim()}>
              {confirm.isPending ? '확인 중…' : '이메일 인증 완료하기'}
            </button>
            <Link to="/settings" className="btn btn-secondary">
              취소
            </Link>
          </div>
        </form>
      )}
    </section>
  )
}
