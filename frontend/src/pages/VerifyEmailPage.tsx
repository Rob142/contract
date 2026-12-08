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
  const canConfirm = status.isSuccess && !confirm.isPending && Boolean(token.trim())

  return (
    <section className="card" style={{ maxWidth: 560, margin: '32px auto' }}>
      <h1 className="page-title" style={{ fontSize: 22 }}>이메일 인증</h1>
      {status.isError ? (
        <div>
          <p role="alert">이메일 인증 상태를 불러오지 못했어요. {messageOf(status.error)}</p>
          <button type="button" className="btn btn-secondary" disabled={status.isFetching} onClick={() => void status.refetch()}>
            다시 시도
          </button>
        </div>
      ) : status.isPending ? (
        <p role="status">이메일 인증 상태를 확인하고 있어요…</p>
      ) : (
        <p className="muted" style={{ marginTop: 8 }}>
          현재 로그인한 계정(<strong>{status.data?.email}</strong>)이 맞는지 확인한 뒤 인증을 완료해 주세요.
        </p>
      )}

      {(status.isSuccess && status.data.email_verified) || done ? (
        <div className="notice" role="status" style={{ marginTop: 16 }}>
          <p>이메일 인증을 마쳤어요.</p>
          <Link to="/settings" className="btn btn-primary" style={{ marginTop: 12 }}>
            내 정보와 설정으로 돌아가기
          </Link>
        </div>
      ) : (
        <form
          className="stack"
          style={{ marginTop: 16, display: 'grid', gap: 16 }}
          onSubmit={(e) => {
            e.preventDefault()
            if (!canConfirm) return
            confirm.mutate(token.trim(), {
              onSuccess: () => setDone(true),
            })
          }}
        >
          <label className="field">
            <span className="field-label">인증 코드</span>
            <input
              className="input"
              value={token}
              onChange={(e) => setToken(e.target.value)}
              required
            />
          </label>
          {confirm.error && (
            <p className="alert alert-error" role="alert">
              {messageOf(confirm.error)}
            </p>
          )}
          <div className="row">
            <button type="submit" className="btn btn-primary" disabled={!canConfirm}>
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
