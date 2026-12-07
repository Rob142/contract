import { Link, Outlet, useSearchParams } from 'react-router'

import { LockIcon } from './icons'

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
          <p className="auth-eyebrow">나만의 AI 매니저</p>
          <h2 className="auth-headline">
            소속사는 없어도,
            <br />
            나만의 매니저는
            <br />
            있다.
          </h2>
          <p className="auth-lead">
            계약·진행·정산을 한곳에서 챙기고,
            <br />
            검증된 이력으로 다음 의뢰까지 이어 보세요.
          </p>

          {/* 서비스 흐름을 보여주는 예시 카드 (실제 데이터 아님) */}
          <div className="flow-card" aria-hidden="true">
            <div className="flow-card-head">
              <div>
                <p className="flow-card-title">모노 스튜디오 브랜드 디자인</p>
                <p className="flow-card-sub">계약부터 정산·포트폴리오까지</p>
              </div>
              <span className="badge badge-green">진행 중</span>
            </div>
            <ol className="flow-steps">
              <li>계약 검토</li>
              <li>→</li>
              <li>진행·공유</li>
              <li>→</li>
              <li className="is-current">정산·이력</li>
            </ol>
            <div className="progress">
              <span style={{ width: '72%' }} />
            </div>
          </div>
        </div>

        <p className="auth-footnote">한 계정으로 의뢰와 작업을 모두 관리하세요</p>
      </aside>

      <main className="auth-main">
        <div className="auth-panel">
          <Link to={loginHref} className="logo auth-mobile-logo">
            Freelance Hub
          </Link>
          <Outlet />
          <p className="auth-privacy">
            <LockIcon size={16} />
            일을 맡기거나 받을 때 같은 계정을 사용해요.
          </p>
        </div>
      </main>
    </div>
  )
}
