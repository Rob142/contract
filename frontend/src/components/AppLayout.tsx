import { useEffect, useId, useRef, useState, type ComponentProps } from 'react'
import {
  Bell,
  Briefcase,
  ChevronUp,
  Ellipsis,
  FileText,
  FolderKanban,
  Inbox,
  LayoutDashboard,
  LogOut,
  MailCheck,
  PanelLeftClose,
  PanelLeftOpen,
  Receipt,
  Search,
  Settings,
  Users,
} from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'

import { useLogout, useUpdateMe, type User } from '../api/auth'
import { useCS, type InquiryAction, type Workspace } from '../api/clientService'
import { useActionQueue } from '../api/dealEngine'
import { useDashboard } from '../api/projects'
import { Badge } from '@/components/ui/badge'
import { CB_EXPO } from '@/components/ui/corbel-charts'
import { CustomSelect } from '@/components/ui/custom-select'
import { normalizeActionText, summarizeNotifications, type InboxRow } from '../lib/actionSummary'
import { useDemoPlan } from '../lib/demoPlan'
import { ProfileAvatar } from './ProfileAvatar'
import { cn } from '@/lib/utils'
import { clearTabContext, getTabWorkspace, setTabWorkspace } from '../lib/workspaceContext'
import { AiManagerWidget } from './AiManagerWidget'
import { ContractToast } from './Toast'

const FREELANCER_CORE_NAV = [
  { key: 'dashboard', to: '/dashboard', label: '대시보드', short: '오늘', Icon: LayoutDashboard, matches: ['/dashboard'] },
  { key: 'contracts', to: '/contracts', label: '계약서', short: '계약', Icon: FileText, matches: ['/contracts'] },
  { key: 'projects', to: '/projects', label: '프로젝트', short: '프로젝트', Icon: FolderKanban, matches: ['/projects'] },
  { key: 'invoices', to: '/invoices', label: '청구·정산', short: '정산', Icon: Receipt, matches: ['/invoices', '/settlement'] },
] as const

const FREELANCER_GROWTH_NAV = [
  { key: 'portfolio', to: '/portfolio', label: '포트폴리오·프로필', short: '포트폴리오', Icon: Briefcase, matches: ['/portfolio', '/client-profile'] },
  { key: 'requests', to: '/client-requests', label: '받은 의뢰', short: '의뢰', Icon: Inbox, matches: ['/client-requests'] },
] as const

const CLIENT_NAV_ITEMS = [
  { key: 'experts', section: 'experts', label: '전문가 찾기', short: '전문가', Icon: Search, matches: ['/client/experts'] },
  { key: 'inquiries', section: 'inquiries', label: '의뢰·견적', short: '의뢰', Icon: Inbox, matches: ['/client/inquiries'] },
  { key: 'dashboard', section: 'dashboard', label: '진행 프로젝트', short: '프로젝트', Icon: FolderKanban, matches: ['/client/dashboard', '/client/projects'] },
  { key: 'team', section: 'team', label: '공간·팀 설정', short: '팀 설정', Icon: Users, matches: ['/client/team'] },
] as const

const SIDEBAR_COLLAPSED_KEY = 'fh-sidebar-collapsed'
function loadSidebarCollapsed(): boolean {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === '1'
  } catch {
    return false
  }
}

function isPathActive(pathname: string, matches: readonly string[]) {
  return matches.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function menuItems(menu: HTMLDivElement | null) {
  return Array.from(menu?.querySelectorAll<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])') ?? [])
}

function useShellMenu() {
  const location = useLocation()
  const [openAt, setOpenAt] = useState<string | null>(null)
  const open = openAt === location.key
  if (openAt !== null && !open) setOpenAt(null)

  const id = useId()
  const wrapper = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menu = useRef<HTMLDivElement>(null)
  const close = () => setOpenAt(null)

  useEffect(() => {
    if (!open) return
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrapper.current?.contains(event.target)) setOpenAt(null)
    }
    document.addEventListener('pointerdown', onPointerDown)
    const firstItem = menuItems(menu.current)[0] ?? menu.current
    firstItem?.focus()
    return () => document.removeEventListener('pointerdown', onPointerDown)
  }, [open])

  const wrapperProps: ComponentProps<'div'> = {
    ref: wrapper,
    onBlur: (event) => {
      if (open && event.relatedTarget instanceof Node && !wrapper.current?.contains(event.relatedTarget)) close()
    },
    onKeyDown: (event) => {
      if (!open) return
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close()
        trigger.current?.focus()
        return
      }

      const items = menuItems(menu.current)
      if (!items.length) return
      const current = items.findIndex((item) => item === document.activeElement)
      let next: number
      switch (event.key) {
        case 'ArrowDown':
          next = (current + 1) % items.length
          break
        case 'ArrowUp':
          next = current <= 0 ? items.length - 1 : current - 1
          break
        case 'Home':
          next = 0
          break
        case 'End':
          next = items.length - 1
          break
        default:
          return
      }
      event.preventDefault()
      items[next]?.focus()
    },
  }
  const triggerProps = {
    ref: trigger,
    'aria-haspopup': 'menu',
    'aria-expanded': open,
    'aria-controls': open ? id : undefined,
    onClick: () => setOpenAt(open ? null : location.key),
  } satisfies ComponentProps<'button'>
  const menuProps = { ref: menu, id, role: 'menu', tabIndex: -1 }
  return { open, close, wrapperProps, triggerProps, menuProps }
}

const NOTIFICATION_LIMIT = 8

function useShellNotifications(userId: string, side: InquiryAction['side']) {
  const queue = useActionQueue(Boolean(userId))
  const inbox = useCS<InboxRow[]>('/inbox', Boolean(userId))
  const dashboard = useDashboard()
  const inquiries = useCS<InquiryAction[]>('/inquiry-actions', Boolean(userId))
  const queueItems = queue.data ?? []
  const summary = summarizeNotifications({
    side,
    queueItems,
    inboxRows: inbox.data ?? [],
    todos: dashboard.data?.todos ?? [],
    upcoming: dashboard.data?.upcoming ?? [],
    inquiryItems: inquiries.data ?? [],
  })
  // The summary keeps the queue entry when both sources report the same quote.
  const quoteActions = queueItems.filter((item) => item.side === side && item.category === 'inquiry_preparation')
  const quoteKeys = new Set(quoteActions.map((item) => `aq:${item.key}`))
  const dashboardActions = summary.actionItems.filter((item) => !quoteKeys.has(item.key))
  const rows = [
    ...summary.inquiryItems.map((item) => ({
      key: `inq:${item.quote_id}`,
      href: item.view_url,
      badgeClass: 'badge badge-green',
      badgeLabel: '의뢰·견적',
      title: normalizeActionText(item.title).replace(/\s*(?:·\s*)?\bv\d+\b/gi, '').trim() || '견적 확인',
      meta: [item.counterparty_name, item.next_action].filter(Boolean).join(' · '),
    })),
    ...summary.actionItems.map((item) => quoteKeys.has(item.key) ? {
      ...item,
      badgeLabel: '의뢰·견적',
      title: item.title.replace(/\s*(?:·\s*)?\bv\d+\b/gi, '').trim() || '견적 확인',
    } : item),
  ]

  return {
    rows,
    overdueCount: summary.overdueCount,
    invoiceActionCount: summary.invoiceActionCount,
    inquiryCount: summary.inquiryItems.length + new Set(quoteActions.map((item) => item.target_id)).size,
    dashboardCount: dashboardActions.length,
    dashboardUrgent: dashboardActions.some((item) => item.isOverdue),
    inquiryError: Boolean(inquiries.error),
    refetchInquiries: () => void inquiries.refetch(),
    totalCount: summary.totalCount,
  }
}

function NotificationBell({
  data,
  align = 'left',
}: {
  data: ReturnType<typeof useShellNotifications>
  align?: 'left' | 'right'
}) {
  const { open, close, wrapperProps, triggerProps, menuProps } = useShellMenu()
  const [expanded, setExpanded] = useState(false)
  if (!open && expanded) setExpanded(false)

  useEffect(() => {
    if (expanded) menuItems(menuProps.ref.current).filter((item) => item.tagName === 'A')[NOTIFICATION_LIMIT]?.focus()
  }, [expanded, menuProps.ref])

  return (
    <div className="fh-notif-wrap relative" {...wrapperProps}>
      <button
        type="button"
        className="fh-icon-btn relative grid h-8 w-8 place-items-center rounded-full text-[var(--cb-muted)] "
        aria-label={data.totalCount > 0 ? `알림 ${data.totalCount}건` : '알림'}
        title={data.totalCount > 0 ? `알림 ${data.totalCount}건` : '알림'}
        {...triggerProps}
      >
        <Bell size={16} strokeWidth={2} aria-hidden="true" />
        {data.totalCount > 0 && (
          <span
            className={cn(
              'fh-bell-dot absolute right-1.5 top-1.5 h-2 w-2 rounded-full',
              data.overdueCount > 0 ? 'is-urgent bg-[var(--cb-down)]' : 'bg-[var(--cb-pill)]',
            )}
            aria-hidden="true"
          />
        )}
      </button>

      {open && (
        <motion.div
          initial={{ opacity: 0, scale: 0.96, y: 4 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ duration: 0.18, ease: CB_EXPO }}
          className={cn(
            'fh-notif-popover overflow-hidden rounded-[22px] border border-[var(--cb-line)] bg-[var(--cb-float)] shadow-[var(--cb-shadow-pop)]',
            align === 'right' && 'is-right',
          )}
          aria-label="알림 목록"
          {...menuProps}
        >
          <div className="fh-queue-head flex items-center justify-between border-b border-[var(--cb-line)] px-4 py-3">
            <strong className="text-[13.5px] font-bold text-[var(--cb-text)]">알림</strong>
            <Badge tone="neutral" className="mono-num">{data.totalCount}건</Badge>
          </div>

          {data.inquiryError && (
            <button
              type="button"
              role="menuitem"
              tabIndex={-1}
              className="fh-notif-retry w-full px-4 py-2.5 text-left text-xs font-semibold"
              onClick={data.refetchInquiries}
            >
              의뢰 알림 다시 불러오기
            </button>
          )}

          {data.totalCount === 0 && !data.inquiryError ? (
            <p className="p-4 text-xs text-[var(--cb-faint)]">
              지금 확인할 알림이 없어요.
            </p>
          ) : (
            <div className="fh-notif-list divide-y divide-[var(--cb-line)]">
              {data.rows.slice(0, expanded ? data.rows.length : NOTIFICATION_LIMIT).map((item) => (
                <Link
                  key={item.key}
                  to={item.href}
                  role="menuitem"
                  tabIndex={-1}
                  className="fh-queue-row flex flex-col gap-1 px-4 py-3 no-underline transition-colors hover:bg-[var(--cb-well)]"
                  onClick={close}
                >
                  <div className="fh-queue-row-top">
                    <span className={item.badgeClass}>{item.badgeLabel}</span>
                  </div>
                  <strong className="text-[13px] font-semibold text-[var(--cb-text)]">{item.title}</strong>
                  {item.meta && <span className="text-xs text-[var(--cb-faint)]">{item.meta}</span>}
                </Link>
              ))}
              {!expanded && data.totalCount > NOTIFICATION_LIMIT && (
                <button type="button" role="menuitem" tabIndex={-1} className="fh-pop-item" onClick={() => setExpanded(true)}>
                  전체 보기
                </button>
              )}
            </div>
          )}
        </motion.div>
      )}
    </div>
  )
}

type ProfilePlans = { to: string; label?: string }

function ProfileMenu({
  menu,
  logout,
  onLogout,
  plans,
  mobile = false,
}: {
  menu: ReturnType<typeof useShellMenu>
  logout: ReturnType<typeof useLogout>
  onLogout: () => void
  plans: ProfilePlans
  mobile?: boolean
}) {
  const reduceMotion = useReducedMotion()
  if (!menu.open) return null

  return (
    <motion.div
      initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{ duration: reduceMotion ? 0 : 0.16, ease: CB_EXPO }}
      className={cn(
        'fh-profile-popover rounded-[20px] border border-[var(--cb-line)] bg-[var(--cb-float)] p-1.5 shadow-[var(--cb-shadow-pop)]',
        mobile && 'fh-mobile-profile-popover',
      )}
      aria-label="프로필 및 설정"
      {...menu.menuProps}
    >
      <Link to="/settings" role="menuitem" tabIndex={-1} className="fh-pop-item" onClick={menu.close}>
        <Settings size={15} strokeWidth={2} aria-hidden="true" />
        <span>내 정보와 설정</span>
      </Link>
      <Link to="/verify-email" role="menuitem" tabIndex={-1} className="fh-pop-item" onClick={menu.close}>
        <MailCheck size={15} strokeWidth={2} aria-hidden="true" />
        <span>이메일 인증 확인</span>
      </Link>
      {plans.label && (
        <Link to={plans.to} role="menuitem" tabIndex={-1} className="fh-pop-item" onClick={menu.close}>
          <Receipt size={15} strokeWidth={2} aria-hidden="true" />
          <span className="min-w-0">
            <span className="block">요금제 및 사용량</span>
            <small className="block text-[var(--cb-muted)]">{plans.label}</small>
          </span>
        </Link>
      )}
      <div className="my-1 h-px bg-[var(--cb-line)]" role="separator" />
      {logout.isError && (
        <p className="px-2.5 pt-1 text-xs text-[var(--cb-down)]" role="alert">로그아웃하지 못했어요.</p>
      )}
      <button
        type="button"
        role="menuitem"
        tabIndex={-1}
        className="fh-pop-item is-danger"
        onClick={onLogout}
        aria-disabled={logout.isPending}
      >
        <LogOut size={15} strokeWidth={2} aria-hidden="true" />
        <span>{logout.isPending ? '로그아웃 중' : logout.isError ? '다시 시도' : '로그아웃'}</span>
      </button>
    </motion.div>
  )
}

function useProfileLogout() {
  const logout = useLogout()
  const navigate = useNavigate()

  const handleLogout = async () => {
    if (logout.isPending) return
    try {
      // The session change can unmount this menu before per-call mutation callbacks fire.
      await logout.mutateAsync(undefined)
    } catch {
      return
    }
    clearTabContext()
    navigate('/login', { replace: true })
  }
  return { logout, handleLogout }
}

function SidebarProfileCard({ user, collapsed, plans }: { user: User; collapsed: boolean; plans: ProfilePlans }) {
  const menu = useShellMenu()
  const { logout, handleLogout } = useProfileLogout()

  return (
    <div className="fh-profile-wrap relative" {...menu.wrapperProps}>
      <button
        type="button"
        className="fh-profile-card flex w-full items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left"
        aria-label={`${user.name} 프로필 및 설정 메뉴${plans.label ? ` · ${plans.label}` : ''}`}
        title={collapsed ? [user.name, plans.label, '내 정보와 설정'].filter(Boolean).join(' · ') : undefined}
        {...menu.triggerProps}
      >
        <ProfileAvatar name={user.name} userId={user.id} className="fh-profile-avatar grid h-9 w-9 flex-none place-items-center rounded-full bg-[var(--cb-pill)] text-xs font-bold text-[var(--cb-on-pill)]" />
        <span className="fh-profile-meta min-w-0 flex-1">
          <span className="flex min-w-0 flex-wrap items-center gap-x-1.5">
            <strong className="block min-w-0 truncate text-[13px] font-semibold text-[var(--cb-text)]">{user.name}</strong>
            {plans.label && (
              <span className="w-fit rounded-full bg-[var(--cb-well)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--cb-muted)]">{plans.label}</span>
            )}
          </span>
          <small className="block truncate text-[11.5px] text-[var(--cb-faint)]">{user.email}</small>
        </span>
        <ChevronUp size={15} strokeWidth={2} className="fh-profile-chev text-[var(--cb-faint)]" aria-hidden="true" />
      </button>

      <ProfileMenu menu={menu} logout={logout} onLogout={handleLogout} plans={plans} />
    </div>
  )
}

function MobileUserMenu({ user, plans }: { user: User; plans: ProfilePlans }) {
  const menu = useShellMenu()
  const { logout, handleLogout } = useProfileLogout()

  return (
    <div className="fh-mobile-profile-wrap relative" {...menu.wrapperProps}>
      <button
        type="button"
        className="fh-mobile-avatar-btn grid h-9 w-9 place-items-center rounded-full"
        aria-label={`${user.name} 프로필 및 설정${plans.label ? ` · ${plans.label}` : ''}`}
        {...menu.triggerProps}
      >
        <ProfileAvatar name={user.name} userId={user.id} className="grid h-8 w-8 place-items-center rounded-full bg-[var(--cb-pill)] text-xs font-bold text-[var(--cb-on-pill)]" />
      </button>
      <ProfileMenu menu={menu} logout={logout} onLogout={handleLogout} plans={plans} mobile />
    </div>
  )
}

type NavBadge = { count: number; tone: 'urgent' | 'teal' | 'cobalt' }

function MobileTabBadge({ count, tone }: NavBadge) {
  return (
    <span className={`fh-btab-badge is-${tone} mono-num`} aria-label={`${count}건`}>
      {count > 9 ? '9+' : count}
    </span>
  )
}

function MobileTab({ to, label, Icon, active, badge }: {
  to: string
  label: string
  Icon: typeof LayoutDashboard
  active: boolean
  badge: NavBadge | null
}) {
  return (
    <Link to={to} className={cn('fh-btab', active && 'active')} aria-current={active ? 'page' : undefined}>
      <span className="fh-btab-ico"><Icon size={19} strokeWidth={1.9} aria-hidden="true" /></span>
      <span>{label}</span>
      {badge && <MobileTabBadge {...badge} />}
    </Link>
  )
}

function MobileMoreMenu({ inquiryCount }: { inquiryCount: number }) {
  const location = useLocation()
  const menu = useShellMenu()
  const active = FREELANCER_GROWTH_NAV.some(({ matches }) => isPathActive(location.pathname, matches))

  return (
    <div {...menu.wrapperProps}>
      <button
        type="button"
        className={cn('fh-btab fh-more-trigger', active && 'active')}
        aria-current={active ? 'page' : undefined}
        aria-label={inquiryCount > 0 ? `더보기, 받은 의뢰 ${inquiryCount}건` : '더보기'}
        {...menu.triggerProps}
      >
        <span className="fh-btab-ico"><Ellipsis size={19} strokeWidth={1.9} aria-hidden="true" /></span>
        <span>더보기</span>
        {inquiryCount > 0 && <MobileTabBadge count={inquiryCount} tone="teal" />}
      </button>
      {menu.open && (
        <div className="fh-profile-popover fh-more-popover" aria-label="더보기 메뉴" {...menu.menuProps}>
          {[...FREELANCER_GROWTH_NAV].reverse().map(({ key, to, label, Icon, matches }) => (
            <Link
              key={to}
              to={to}
              role="menuitem"
              tabIndex={-1}
              className="fh-pop-item"
              aria-current={isPathActive(location.pathname, matches) ? 'page' : undefined}
              onClick={menu.close}
            >
              <Icon size={15} strokeWidth={2} aria-hidden="true" />
              <span>{label}</span>
              {key === 'requests' && inquiryCount > 0 && (
                <Badge tone="good" className="ml-auto mono-num">{inquiryCount}건</Badge>
              )}
            </Link>
          ))}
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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(loadSidebarCollapsed)
  const toggleSidebar = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, next ? '1' : '0')
      } catch {
        /* ignore */
      }
      return next
    })
  }

  const workspaces = useCS<Workspace[]>('/workspaces', Boolean(user.id))
  const wsList = workspaces.data ?? []
  const search = new URLSearchParams(location.search)
  const urlWid = search.get('workspace') ?? ''
  const clientMode = location.pathname.startsWith('/client/') || location.pathname === '/client'
    || (location.pathname === '/plans' && Boolean(urlWid))
  const notif = useShellNotifications(user.id, clientMode ? 'client' : 'freelancer')
  const tabWorkspace = getTabWorkspace(user.id)
  const activeWorkspaceId = urlWid || tabWorkspace || wsList[0]?.id || ''
  const planWorkspaceId = clientMode ? activeWorkspaceId : ''
  const canViewPlan = !planWorkspaceId || wsList.some((workspace) => workspace.id === planWorkspaceId && workspace.role === 'owner')
  const demo = useDemoPlan(user.id, planWorkspaceId)
  const plans: ProfilePlans = {
    to: canViewPlan && planWorkspaceId ? `/plans?workspace=${encodeURIComponent(planWorkspaceId)}` : '/plans',
    label: canViewPlan ? demo.label : undefined,
  }
  const clientTarget = activeWorkspaceId
    ? `/client/experts?workspace=${encodeURIComponent(activeWorkspaceId)}`
    : '/client'

  const switchMode = (mode: 'freelancer' | 'client', target: string) => {
    setPrefNotice('')
    navigate(target)
    update.mutate(
      { preferred_mode: mode },
      {
        onError: () =>
          setPrefNotice('화면을 바꿨지만 기본 시작 화면 설정은 저장하지 못했어요.'),
      },
    )
  }

  const badgeForFreelancer = (key: string): NavBadge | null => {
    if (key === 'dashboard' && notif.dashboardCount > 0) {
      return { count: notif.dashboardCount, tone: notif.dashboardUrgent ? 'urgent' : 'cobalt' }
    }
    if (key === 'invoices' && notif.invoiceActionCount > 0) {
      return { count: notif.invoiceActionCount, tone: 'cobalt' }
    }
    if (key === 'requests' && notif.inquiryCount > 0) {
      return { count: notif.inquiryCount, tone: 'teal' }
    }
    return null
  }

  const badgeForClient = (key: string): NavBadge | null => {
    if (key === 'inquiries' && notif.inquiryCount > 0) {
      return { count: notif.inquiryCount, tone: 'teal' }
    }
    return null
  }

  const renderNavItem = ({
    to,
    label,
    Icon,
    matches,
    badge,
  }: {
    to: string
    label: string
    Icon: typeof LayoutDashboard
    matches: readonly string[]
    badge: NavBadge | null
  }) => {
    const active = isPathActive(location.pathname, matches)
    return (
      <Link
        key={to}
        to={to}
        title={label}
        aria-current={active ? 'page' : undefined}
        className={cn(
          'fh-side-link flex items-center rounded-full text-[13.5px] font-semibold no-underline transition-colors',
          sidebarCollapsed ? 'mx-auto h-10 w-10 justify-center p-0' : 'gap-2.5 px-3.5 py-2.5',
          active
            ? 'active bg-[var(--cb-pill)] text-[var(--cb-on-pill)]'
            : 'text-[var(--cb-muted)] hover:bg-[var(--cb-well)] hover:text-[var(--cb-text)]',
        )}
      >
        <Icon size={17} strokeWidth={1.9} className="flex-none" aria-hidden="true" />
        <span className="fh-side-link-text truncate">{label}</span>
        {badge && (
          <span
            className={cn(
              'fh-side-badge mono-num',
              `is-${badge.tone}`,
              sidebarCollapsed
                ? cn(
                    'absolute right-1.5 top-1.5 h-2 w-2 min-w-0 rounded-full p-0 text-[0px] leading-none',
                    badge.tone === 'urgent'
                      ? 'bg-[var(--cb-down)]'
                      : active
                        ? 'bg-[var(--cb-on-pill)]'
                        : 'bg-[var(--cb-pill)]',
                  )
                : cn(
                    'ml-auto inline-flex min-w-5 items-center justify-center rounded-full px-1.5 text-[11px] font-bold leading-5',
                    active
                      ? 'bg-white/20 text-[var(--cb-on-pill)]'
                      : badge.tone === 'urgent'
                        ? 'bg-[var(--cb-down-soft)] text-[var(--cb-down)]'
                        : 'bg-[var(--cb-well)] text-[var(--cb-text)]',
                  ),
            )}
            aria-label={`${badge.count}건`}
          >
            {sidebarCollapsed ? '' : badge.count}
          </span>
        )}
      </Link>
    )
  }

  return (
    <div className="fh-shell">
      {/* Desktop Self-Contained Left Sidebar (Tailwind + shadcn + Corbel Mono) */}
      <aside
        data-shadcn=""
        className={cn(
          'fh-sidebar border-r border-[var(--cb-line)] bg-[var(--color-sidebar)]',
          sidebarCollapsed && 'is-collapsed',
        )}
        aria-label="워크스페이스 사이드바"
      >
        <div className="fh-sidebar-top flex items-center justify-between gap-2 px-3.5 py-4">
          <Link
            to={clientMode ? clientTarget : '/dashboard'}
            className="logo fh-brand inline-flex min-w-0 items-center gap-2.5 no-underline"
            aria-label="Freelance Hub 홈"
            title="Freelance Hub"
          >
            <span
              className="fh-brand-mark grid h-9 w-9 flex-none place-items-center rounded-xl bg-[var(--cb-pill)] text-[13px] font-bold tracking-tight text-[var(--cb-on-pill)]"
              aria-hidden="true"
            >
              FH
            </span>
            <span className="logo-full truncate text-[15px] font-bold tracking-[-0.02em] text-[var(--cb-text)]">
              Freelance Hub
            </span>
          </Link>
          <div className="fh-sidebar-top-actions flex items-center gap-1">
            <NotificationBell data={notif} align="left" />
            <button
              type="button"
              className="fh-icon-btn grid h-8 w-8 place-items-center rounded-full text-[var(--cb-muted)] "
              onClick={toggleSidebar}
              aria-label={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
              title={sidebarCollapsed ? '사이드바 펼치기' : '사이드바 접기'}
            >
              {sidebarCollapsed ? (
                <PanelLeftOpen size={16} strokeWidth={2} aria-hidden="true" />
              ) : (
                <PanelLeftClose size={16} strokeWidth={2} aria-hidden="true" />
              )}
            </button>
          </div>
        </div>

        {/* Corbel Pill 2-Tab Role Switcher (프리랜서 | 클라이언트) */}
        <div className="fh-mode-wrap px-3 pb-3">
          {sidebarCollapsed ? (
            <button
              type="button"
              className={cn(
                'fh-mode-mini mx-auto grid h-9 w-9 place-items-center rounded-full bg-[var(--cb-well)] text-xs font-bold text-[var(--cb-text)]',
                clientMode && 'is-client',
              )}
              title={clientMode ? '프리랜서 모드로 전환' : '클라이언트 모드로 전환'}
              aria-label={clientMode ? '프리랜서 모드로 전환' : '클라이언트 모드로 전환'}
              disabled={update.isPending}
              onClick={() =>
                clientMode ? switchMode('freelancer', '/dashboard') : switchMode('client', clientTarget)
              }
            >
              {clientMode ? '클' : '프'}
            </button>
          ) : (
            <div
              className="fh-mode-seg relative grid grid-cols-2 rounded-full bg-[var(--cb-well)] p-[3px]"
              role="tablist"
              aria-label="이용 역할 전환"
            >
              <span
                className="pointer-events-none absolute inset-y-[3px] left-[3px] w-[calc(50%-3px)]"
                aria-hidden="true"
              >
                <motion.span
                  className="block h-full rounded-full bg-[var(--cb-glass-3)] shadow-[0_2px_8px_rgba(0,0,0,0.08)]"
                  initial={false}
                  animate={{ x: clientMode ? '100%' : '0%' }}
                  transition={{ duration: 0.35, ease: CB_EXPO }}
                />
              </span>
              <button
                type="button"
                role="tab"
                aria-selected={!clientMode}
                className={cn(
                  'fh-mode-btn relative z-[1] h-8 rounded-full text-[12.5px] font-semibold',
                  !clientMode ? 'is-active text-[var(--cb-text)]' : 'text-[var(--cb-muted)] hover:text-[var(--cb-text)]',
                )}
                disabled={update.isPending}
                onClick={() => {
                  if (clientMode) switchMode('freelancer', '/dashboard')
                }}
              >
                프리랜서
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={clientMode}
                className={cn(
                  'fh-mode-btn relative z-[1] h-8 rounded-full text-[12.5px] font-semibold',
                  clientMode ? 'is-active is-client text-[var(--cb-text)]' : 'text-[var(--cb-muted)] hover:text-[var(--cb-text)]',
                )}
                disabled={update.isPending}
                onClick={() => {
                  if (!clientMode) switchMode('client', clientTarget)
                }}
              >
                클라이언트
              </button>
            </div>
          )}

          {/* 클라이언트 탭일 때만 의뢰 공간(워크스페이스) 선택기 표시 */}
          {clientMode && !sidebarCollapsed && (
            <CustomSelect
              size="sm"
              className="mt-2.5"
              selectClassName="fh-ws-select"
              aria-label="클라이언트 의뢰 공간 선택"
              value={location.pathname === '/client' && search.get('new') === '1' ? '__new__' : activeWorkspaceId || '__new__'}
              onChange={async (e) => {
                const val = e.target.value
                if (val === '__new__') {
                  const { newClientWorkspacePath } = await import('../pages/ClientServicePage')
                  navigate(newClientWorkspacePath)
                  return
                }
                setTabWorkspace(user.id, val)
                navigate(`/client/experts?workspace=${encodeURIComponent(val)}`)
              }}
            >
              {wsList.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.name}
                </option>
              ))}
              <option value="__new__" data-select-action="">+ 새 의뢰 공간 만들기</option>
            </CustomSelect>
          )}
        </div>

        <nav className="fh-side-nav flex flex-1 flex-col gap-1 px-2.5 py-1" aria-label="사이드바 주요 메뉴">
          {!clientMode ? (
            <>
              {FREELANCER_CORE_NAV.map(({ key, to, label, Icon, matches }) =>
                renderNavItem({ to, label, Icon, matches, badge: badgeForFreelancer(key) }),
              )}
              <div className="fh-side-sep my-2 h-px bg-[var(--cb-line)]" aria-hidden="true" />
              {FREELANCER_GROWTH_NAV.map(({ key, to, label, Icon, matches }) =>
                renderNavItem({ to, label, Icon, matches, badge: badgeForFreelancer(key) }),
              )}
            </>
          ) : (
            CLIENT_NAV_ITEMS.map(({ key, section, label, Icon, matches }) =>
              renderNavItem({
                to: `/client/${section}${activeWorkspaceId ? `?workspace=${encodeURIComponent(activeWorkspaceId)}` : ''}`,
                label,
                Icon,
                matches,
                badge: badgeForClient(key),
              }),
            )
          )}
        </nav>

        <div className="fh-sidebar-foot border-t border-[var(--cb-line)] p-2.5">
          <SidebarProfileCard user={user} collapsed={sidebarCollapsed} plans={plans} />
        </div>
      </aside>

      <div className="fh-stage">
        {/* 모바일·태블릿 전용 슬림 상단 바 */}
        <header data-shadcn="" className="app-header fh-mobile-header">
          <div className="app-header-inner">
            <Link to={clientMode ? clientTarget : '/dashboard'} className="logo fh-brand inline-flex items-center gap-2 no-underline" aria-label="Freelance Hub 홈">
              <span className="fh-brand-mark grid h-8 w-8 place-items-center rounded-xl bg-[var(--cb-pill)] text-xs font-bold text-[var(--cb-on-pill)]" aria-hidden="true">FH</span>
              <span className="logo-full text-sm font-bold text-[var(--cb-text)]">Freelance Hub</span>
            </Link>
            <div className="header-right flex items-center gap-2">
              <button
                type="button"
                className={cn(
                  'fh-mobile-mode-pill h-8 rounded-full bg-[var(--cb-well)] px-3 text-xs font-semibold text-[var(--cb-text)]',
                  clientMode && 'is-client',
                )}
                disabled={update.isPending}
                onClick={() =>
                  clientMode ? switchMode('freelancer', '/dashboard') : switchMode('client', clientTarget)
                }
              >
                {clientMode ? '프리랜서로' : '클라이언트로'}
              </button>
              <NotificationBell data={notif} align="right" />
              <MobileUserMenu user={user} plans={plans} />
            </div>
          </div>
        </header>

        <main className={clientMode ? 'app-main client-main' : 'app-main'}>
          {prefNotice && (
            <p className="alert" role="status">
              {prefNotice}
            </p>
          )}
          {location.state?.defaultJobTypeSaveFailed === true && (
            <p className="alert" role="status">
              기본 직군을 저장하지 못했어요. <Link to="/settings#profile">설정에서 다시 저장하기</Link>
            </p>
          )}
          <Outlet context={user} />
        </main>
      </div>

      {/* 모바일·태블릿 고정 하단 탭 바 */}
      <nav
        data-shadcn=""
        className={clientMode ? 'fh-bottom-tabs is-4' : 'fh-bottom-tabs is-5'}
        aria-label="모바일 주요 메뉴"
      >
        {clientMode
          ? CLIENT_NAV_ITEMS.map(({ key, section, short, Icon, matches }) => (
              <MobileTab
                key={section}
                to={`/client/${section}${activeWorkspaceId ? `?workspace=${encodeURIComponent(activeWorkspaceId)}` : ''}`}
                label={short}
                Icon={Icon}
                active={isPathActive(location.pathname, matches)}
                badge={badgeForClient(key)}
              />
            ))
          : <>
              {FREELANCER_CORE_NAV.map(({ key, to, short, Icon, matches }) => (
                <MobileTab
                  key={to}
                  to={to}
                  label={short}
                  Icon={Icon}
                  active={isPathActive(location.pathname, matches)}
                  badge={badgeForFreelancer(key)}
                />
              ))}
              <MobileMoreMenu inquiryCount={notif.inquiryCount} />
            </>}
      </nav>

      <AiManagerWidget user={user} />
      <ContractToast />
    </div>
  )
}
