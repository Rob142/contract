import { useEffect, useRef, useState } from 'react'
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router'

import { useLogout, useUpdateMe, type User } from '../api/auth'
import { useCS, type InquiryAction, type Workspace } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { avatarInitial } from '../lib/format'
import { clearTabContext, getTabWorkspace, setTabWorkspace } from '../lib/workspaceContext'
import { ContractToast } from './Toast'
import { BoardIcon, ChevronDownIcon, FileIcon, HomeIcon, LedgerIcon, PortfolioIcon, ReceiptIcon } from './icons'

const NAV_ITEMS = [
  { to: '/dashboard', label: '대시보드', Icon: HomeIcon },
  { to: '/contracts', label: '계약서', Icon: FileIcon },
  { to: '/projects', label: '프로젝트', Icon: BoardIcon },
  { to: '/invoices', label: '인보이스', Icon: ReceiptIcon },
  { to: '/settlement', label: '서류·정산', Icon: LedgerIcon },
  { to: '/portfolio', label: '포트폴리오', Icon: PortfolioIcon },
] as const

const CLIENT_NAV_ITEMS = [
  { section: 'dashboard', label: '의뢰 대시보드' },
  { section: 'projects', label: '진행 프로젝트' },
  { section: 'inquiries', label: '의뢰·견적 관리' },
  { section: 'experts', label: '전문가 찾기' },
  { section: 'team', label: '팀·복구 설정' },
] as const

function UserMenu({ user }: { user: User }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const logout = useLogout()
  const navigate = useNavigate()
  const location = useLocation()

  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const handleLogout = () => {
    clearTabContext()
    logout.mutate(undefined, { onSettled: () => navigate('/login', { replace: true }) })
  }

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className="user-menu-button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className="avatar">{avatarInitial(user.name)}</span>
        <span className="user-menu-name">{user.name}</span>
        <ChevronDownIcon size={16} />
      </button>
      {open && (
        <div className="user-menu-list" role="menu">
          <Link to="/settings" role="menuitem" onClick={() => setOpen(false)}>
            내 정보와 설정
          </Link>
          <Link to="/verify-email" role="menuitem" onClick={() => setOpen(false)}>
            이메일 인증 확인
          </Link>
          <button type="button" role="menuitem" onClick={handleLogout} disabled={logout.isPending}>
            로그아웃
          </button>
        </div>
      )}
    </div>
  )
}

function ThemeToggle() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  )

  const toggle = () => {
    const next = theme === 'dark' ? 'light' : 'dark'
    document.documentElement.dataset.theme = next
    try {
      localStorage.setItem('fh-theme', next)
    } catch {
      /* ignore */
    }
    setTheme(next)
  }

  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={toggle}
      aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
      title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
    >
      <span aria-hidden="true">{theme === 'dark' ? '☀' : '☾'}</span>
      <span className="theme-toggle-label">{theme === 'dark' ? '라이트' : '다크'}</span>
    </button>
  )
}

function ActionQueueMenu({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const queue = useActionQueue(Boolean(userId))

  const [lastPath, setLastPath] = useState(location.pathname + location.search)
  if (lastPath !== location.pathname + location.search) {
    setLastPath(location.pathname + location.search)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const items = queue.data ?? []
  const overdueCount = items.filter((i) => i.is_overdue).length

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className={items.length > 0 ? 'btn btn-secondary fh-queue-btn has-items' : 'btn btn-secondary fh-queue-btn'}
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span>내 차례</span>
        <span className={overdueCount > 0 ? 'fh-queue-count is-urgent' : 'fh-queue-count'}>
          {items.length}
        </span>
      </button>
      {open && (
        <div className="user-menu-list fh-queue-popover" role="menu">
          <div className="fh-queue-head">
            <strong>통합 할 일 큐</strong>
            <span className="muted small">{items.length}건</span>
          </div>
          {items.length === 0 ? (
            <p className="muted small" style={{ padding: '10px 12px', margin: 0 }}>
              지금 내가 처리할 승인·자료·청구 항목이 없습니다.
            </p>
          ) : (
            items.slice(0, 8).map((item) => (
              <Link
                key={item.key}
                to={item.href}
                role="menuitem"
                className="fh-queue-row"
                onClick={() => setOpen(false)}
              >
                <div className="fh-queue-row-top">
                  <span className={item.side === 'client' ? 'de-pill de-pill-info' : 'de-pill de-pill-ok'}>
                    {item.side === 'client' ? '의뢰 공간' : '프리랜서'}
                  </span>
                  {item.is_overdue && <span className="de-pill de-pill-danger">기한 경과</span>}
                </div>
                <strong>{item.title}</strong>
                <span className="muted small">
                  {item.project_name} · {item.required_action}
                </span>
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function InquiryActionMenu({ userId }: { userId: string }) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const location = useLocation()
  const actions = useCS<InquiryAction[]>('/inquiry-actions', Boolean(userId))

  const [lastPath, setLastPath] = useState(location.pathname + location.search)
  if (lastPath !== location.pathname + location.search) {
    setLastPath(location.pathname + location.search)
    setOpen(false)
  }

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  const items = actions.data ?? []
  if (!actions.error && items.length === 0) return null

  return (
    <div className="user-menu" ref={ref}>
      <button
        type="button"
        className="btn btn-secondary"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        {actions.error ? '의뢰 보완함 (!)' : `의뢰 보완함 ${items.length}`}
      </button>
      {open && (
        <div className="user-menu-list" role="menu" style={{ minWidth: 280 }}>
          {actions.error ? (
            <button type="button" role="menuitem" onClick={() => void actions.refetch()}>
              보완함 다시 불러오기
            </button>
          ) : (
            items.map((item) => (
              <Link
                key={`${item.side}-${item.quote_id}`}
                to={item.view_url}
                role="menuitem"
                onClick={() => setOpen(false)}
              >
                <strong>{item.title}</strong> · v{item.quote_seq} ({item.counterparty_name}) — {item.next_action}
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  )
}

function UnifiedWorkspaceSwitcher({
  user,
  clientMode,
  activeWorkspaceId,
  workspaces,
  onSwitchMode,
}: {
  user: User
  clientMode: boolean
  activeWorkspaceId: string
  workspaces: Workspace[]
  onSwitchMode: (mode: 'freelancer' | 'client', targetPath: string) => void
}) {
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  const activeWs = workspaces.find((w) => w.id === activeWorkspaceId)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('pointerdown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [open])

  return (
    <div className="fh-ws-switcher" ref={ref}>
      <button
        type="button"
        className="fh-ws-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <span className={clientMode ? 'fh-ws-dot is-client' : 'fh-ws-dot'} aria-hidden="true">
          {clientMode ? '의' : '프'}
        </span>
        <span className="fh-ws-meta">
          <strong>{clientMode ? activeWs?.name ?? '클라이언트 공간' : '내 프리랜서 업무'}</strong>
          <small>{clientMode ? '의뢰 · 승인 공간' : user.name}</small>
        </span>
        <ChevronDownIcon size={16} />
      </button>

      {open && (
        <div className="fh-ws-menu" role="menu" aria-label="작업 공간 전환">
          <p className="fh-ws-group-label">개인 업무</p>
          <button
            type="button"
            role="menuitem"
            className={!clientMode ? 'fh-ws-option is-current' : 'fh-ws-option'}
            onClick={() => {
              setOpen(false)
              onSwitchMode('freelancer', '/dashboard')
            }}
          >
            <span>내 프리랜서 업무</span>
            {!clientMode && <span className="de-pill de-pill-ok">현재</span>}
          </button>

          <p className="fh-ws-group-label">소속 의뢰 공간 ({workspaces.length})</p>
          {workspaces.length === 0 ? (
            <button
              type="button"
              role="menuitem"
              className="fh-ws-option"
              onClick={() => {
                setOpen(false)
                onSwitchMode('client', '/client')
              }}
            >
              <span>+ 새 의뢰 공간 만들기</span>
            </button>
          ) : (
            workspaces.map((w) => {
              const isCur = clientMode && w.id === activeWorkspaceId
              return (
                <button
                  key={w.id}
                  type="button"
                  role="menuitem"
                  className={isCur ? 'fh-ws-option is-current' : 'fh-ws-option'}
                  onClick={() => {
                    setTabWorkspace(user.id, w.id)
                    setOpen(false)
                    onSwitchMode('client', `/client/dashboard?workspace=${encodeURIComponent(w.id)}`)
                  }}
                >
                  <span>{w.name}</span>
                  <small className="muted">{w.role}</small>
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}

export function AppLayout({ user }: { user: User }) {
  const location = useLocation()
  const navigate = useNavigate()
  const update = useUpdateMe()
  const [prefNotice, setPrefNotice] = useState('')
  const workspaces = useCS<Workspace[]>('/workspaces', Boolean(user.id))
  const wsList = workspaces.data ?? []

  const clientMode = location.pathname.startsWith('/client/') || location.pathname === '/client'
  const urlWid = new URLSearchParams(location.search).get('workspace') ?? ''
  const tabWorkspace = getTabWorkspace(user.id)
  const activeWorkspaceId = urlWid || tabWorkspace || wsList[0]?.id || ''
  const clientTarget = activeWorkspaceId
    ? `/client/dashboard?workspace=${encodeURIComponent(activeWorkspaceId)}`
    : '/client'

  const switchMode = (mode: 'freelancer' | 'client', target: string) => {
    setPrefNotice('')
    navigate(target)
    update.mutate(
      { preferred_mode: mode },
      {
        onError: () =>
          setPrefNotice('현재 화면으로 이동했습니다. 다음 접속용 기본 화면 기억은 저장하지 못했습니다.'),
      },
    )
  }

  return (
    <div className="fh-shell">
      {/* Notion-Clean Left Sidebar (Desktop) */}
      <aside className="fh-sidebar" aria-label="워크스페이스 사이드바">
        <div className="fh-sidebar-top">
          <Link to={clientMode ? clientTarget : '/dashboard'} className="logo fh-brand" aria-label="Freelance Hub 홈">
            <span className="fh-brand-mark" aria-hidden="true">FH</span>
            <span className="logo-full">Freelance Hub</span>
          </Link>
        </div>

        <UnifiedWorkspaceSwitcher
          user={user}
          clientMode={clientMode}
          activeWorkspaceId={activeWorkspaceId}
          workspaces={wsList}
          onSwitchMode={switchMode}
        />

        <nav className="fh-side-nav" aria-label="사이드바 주요 메뉴">
          {!clientMode ? (
            <>
              <p className="fh-side-label">업무 관리</p>
              {NAV_ITEMS.map(({ to, label, Icon }) => (
                <NavLink key={to} to={to} className="fh-side-link">
                  <Icon size={17} />
                  <span>{label}</span>
                </NavLink>
              ))}
              <p className="fh-side-label" style={{ marginTop: 14 }}>클라이언트 협업</p>
              <NavLink to="/client-requests" className="fh-side-link">
                <span>받은 의뢰</span>
              </NavLink>
              <NavLink to="/client-profile" className="fh-side-link">
                <span>공개 프로필</span>
              </NavLink>
            </>
          ) : (
            <>
              <p className="fh-side-label">의뢰 공간</p>
              {CLIENT_NAV_ITEMS.map(({ section, label }) => (
                <NavLink
                  key={section}
                  to={`/client/${section}${activeWorkspaceId ? `?workspace=${encodeURIComponent(activeWorkspaceId)}` : ''}`}
                  className="fh-side-link"
                >
                  <span>{label}</span>
                </NavLink>
              ))}
            </>
          )}
        </nav>

        <div className="fh-sidebar-foot">
          <NavLink to="/settings" className="fh-side-link">
            <span>내 정보와 설정</span>
          </NavLink>
        </div>
      </aside>

      <div className="fh-stage">
        <header className="app-header">
          <div className="app-header-inner">
            <Link to={clientMode ? clientTarget : '/dashboard'} className="logo fh-mobile-logo" aria-label="Freelance Hub 홈">
              <span className="logo-full">Freelance Hub</span>
              <span className="logo-short" aria-hidden="true">FH</span>
            </Link>
            <nav className="top-nav fh-compact-nav" aria-label="주요 메뉴">
              {(clientMode ? [] : NAV_ITEMS).map(({ to, label }) => (
                <NavLink key={to} to={to}>
                  {label}
                </NavLink>
              ))}
            </nav>
            <div className="header-right">
              <ActionQueueMenu userId={user.id} />
              <InquiryActionMenu userId={user.id} />
              <ThemeToggle />
              <button
                type="button"
                className="btn btn-secondary mode-switch"
                aria-label={clientMode ? '프리랜서 화면으로 전환' : '클라이언트 화면으로 전환'}
                disabled={update.isPending}
                onClick={() => {
                  const mode = clientMode ? 'freelancer' : 'client'
                  const target = mode === 'client' ? clientTarget : '/dashboard'
                  switchMode(mode, target)
                }}
              >
                <span className="mode-switch-full">{clientMode ? '프리랜서 화면으로' : '클라이언트 화면으로'}</span>
                <span className="mode-switch-short" aria-hidden="true">
                  {clientMode ? '프리랜서 화면' : '클라이언트 화면'}
                </span>
              </button>
              <UserMenu user={user} />
            </div>
          </div>
        </header>

        <main className={clientMode ? 'app-main client-main' : 'app-main'}>
          {prefNotice && (
            <p className="alert" role="status">
              {prefNotice}
            </p>
          )}
          <Outlet context={user} />
        </main>
      </div>

      {/* 모바일 하단 탭바 (640px 미만에서만 표시) */}
      {!clientMode && (
        <nav className="bottom-tabs" aria-label="주요 메뉴">
          {NAV_ITEMS.map(({ to, label, Icon }) => (
            <NavLink key={to} to={to}>
              <Icon size={22} />
              {label}
            </NavLink>
          ))}
        </nav>
      )}

      <ContractToast />
    </div>
  )
}
