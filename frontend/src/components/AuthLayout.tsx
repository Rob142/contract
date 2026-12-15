import { Link, Outlet, useSearchParams } from 'react-router'

/** 01 로그인 · 02 회원가입 공통 레이아웃. 태블릿 이하에서는 왼쪽 소개 영역을 숨긴다. */
export function AuthLayout() {
  const [searchParams] = useSearchParams()
  const next = searchParams.get('next')
  const loginHref = next ? `/login?${new URLSearchParams({ next })}` : '/login'

  return (
    <div className="auth">
      <aside className="auth-hero">
        <Link to={loginHref} className="logo">
          Freelance Hub
        </Link>

        <div className="auth-hero-body">
          <h2 className="auth-headline">
            소속사는 없어도,
            <br />
            나만의 매니저는
            <br />
            있다.
          </h2>
          <p className="auth-lead">
            계약 검토부터 일정 공유, 정산과 포트폴리오까지
            <br />
            한 계정으로 이어서 관리하세요.
          </p>

          <div className="flow-card" aria-hidden="true">
            <div className="flow-card-head">
              <p className="flow-card-title">모노 스튜디오 브랜드 디자인</p>
            </div>
            <ol className="flow-steps flow-steps-grid">
              <li>계약 검토</li>
              <li>진행·공유</li>
              <li className="is-current">정산·이력</li>
            </ol>
            <div className="progress">
              <span style={{ width: '72%' }} />
            </div>
          </div>
        </div>

        <p className="auth-footnote">가입 즉시 기본 AI 크레딧 30이 제공돼요</p>
      </aside>

      <main className="auth-main">
        <div className="auth-panel">
          <Link to={loginHref} className="logo auth-mobile-logo">
            Freelance Hub
          </Link>
          <aside className="auth-eval-notice" role="note" aria-label="관계자 외 이용 제한 안내">
            <strong className="auth-eval-notice-title">
              관계자 외 이용 제한 안내 (한양대학교 과제 평가용)
            </strong>
            <p className="auth-eval-notice-body">
              본 사이트는 실제 서비스가 아닌 한양대학교 과제 평가 전용 시연 환경입니다. 관계자 외 무단 접속 및 이용을
              금하며, 이로 인해 AI API 비용이 발생할 경우 법적 책임을 물을 수 있습니다.
            </p>
          </aside>
          <Outlet />
          <p className="auth-privacy">
            일을 맡기거나 받을 때 같은 계정을 사용해요.
          </p>
        </div>
      </main>
    </div>
  )
}
