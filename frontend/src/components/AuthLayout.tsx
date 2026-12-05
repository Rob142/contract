import { Link, Outlet } from 'react-router'

import { LockIcon } from './icons'

/** 01 로그인 · 02 회원가입 공통 레이아웃. 태블릿 이하에서는 왼쪽 소개 영역을 숨긴다. */
export function AuthLayout() {
  return (
    <div className="auth">
      <aside className="auth-hero">
        <Link to="/login" className="logo">
          Freelance Hub
        </Link>

        <div className="auth-hero-body">
          <p className="auth-eyebrow">의뢰와 작업을 한곳에서</p>
          <h2 className="auth-headline">
            함께하는 일의
            <br />모든 흐름을
            <br />
            한곳에서.
          </h2>
          <p className="auth-lead">
            전문가를 찾고, 프로젝트를 관리하고,
            <br />
            결과물을 함께 확인하세요.
          </p>

          {/* 서비스 흐름을 보여주는 예시 카드 (실제 데이터 아님) */}
          <div className="flow-card" aria-hidden="true">
            <div className="flow-card-head">
              <div>
                <p className="flow-card-title">모노 스튜디오 브랜드 디자인</p>
                <p className="flow-card-sub">의뢰부터 결과물 확인까지</p>
              </div>
              <span className="badge badge-green">진행 중</span>
            </div>
            <ol className="flow-steps">
              <li>의뢰 접수</li>
              <li>→</li>
              <li>작업 진행</li>
              <li>→</li>
              <li className="is-current">결과물 확인</li>
            </ol>
            <div className="progress">
              <span style={{ width: '66%' }} />
            </div>
          </div>
        </div>

        <p className="auth-footnote">한 계정으로 의뢰와 작업을 모두 관리하세요</p>
      </aside>

      <main className="auth-main">
        <div className="auth-panel">
          <Link to="/login" className="logo auth-mobile-logo">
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
