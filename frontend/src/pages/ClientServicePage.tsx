import { useEffect, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router'
import { CustomSelect } from '@/components/ui/custom-select'
import { getSessionRevision, useLogout, useMe } from '../api/auth'
import { ApiError } from '../api/client'
import { clientServiceKey, cs, useCS, type ClientProject, type Invitation, type InviteAcceptance, type Member, type Workspace } from '../api/clientService'
import { useInvitePreview, useWorkspaceRecovery } from '../api/dealEngine'
import { ActionForm, ErrorNotice, Input, Select, State, money, roles, str } from '../components/ClientServiceUI'
import { ConfirmDialog } from '../components/Dialog'
import { PersonalCalendar } from '../components/PersonalCalendar'
import { CollaborationInbox } from '../components/CollaborationInbox'
import { showToast } from '../lib/toast'
import {
  clearInviteReceipt,
  clearInviteResume,
  getTabWorkspace,
  inviteDestination,
  loadInviteReceipt,
  loadInviteResume,
  saveInviteReceipt,
  saveInviteResume,
  setTabWorkspace,
} from '../lib/workspaceContext'

import { ExpertsView, ProfileEditor } from './ExpertsView'
import { InquiriesView } from './InquiriesView'
import { ClientProjectView } from './ClientProjectView'
import { NotFoundPage } from './NotFoundPage'

export const newClientWorkspacePath = '/client?new=1'

const clientSections = ['experts', 'inquiries', 'dashboard', 'projects', 'team']

function NewClientWorkspaceForm({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  return (
    <ActionForm title="새 의뢰 공간 만들기" label="만들고 전문가 찾기" onSubmit={(data) => onCreate(str(data, 'name'))}>
      <Input label="기업·팀 또는 개인 이름" name="name" required />
    </ActionForm>
  )
}

export function ClientServicePage() {
  const { section, projectId } = useParams()
  const tab = projectId ? 'projects' : section ?? 'experts'
  if (!clientSections.includes(tab)) return <NotFoundPage />
  return <ClientWorkspaceSection tab={tab} projectId={projectId} />
}

function ClientWorkspaceSection({ tab, projectId }: { tab: string; projectId?: string }) {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const workspaces = useCS<Workspace[]>('/workspaces')
  const me = useMe()
  const meId = me.data?.id ?? ''
  const params = new URLSearchParams(location.search)
  const creatingWorkspace = params.get('new') === '1'
  const urlWid = params.get('workspace') ?? ''
  const resumeKey = params.get('resume') ?? ''
  const resume = resumeKey && meId ? loadInviteResume(resumeKey, meId) : null

  const linkedProject = useCS<ClientProject>(`/projects/${projectId}`, !!projectId)
  const wsList = workspaces.data ?? []
  const tabWid = getTabWorkspace(meId)

  const urlWidValid = urlWid ? wsList.some((w) => w.id === urlWid) : false
  const invalidExplicitWorkspace = Boolean(urlWid && !workspaces.isPending && !workspaces.error && !urlWidValid)

  const resolvedWid =
    (projectId ? linkedProject.data?.workspace_id : null) ??
    (urlWidValid ? urlWid : null) ??
    (tabWid && wsList.some((w) => w.id === tabWid) ? tabWid : null) ??
    (wsList.length === 1 ? wsList[0]?.id : null) ??
    ''
  const wid = invalidExplicitWorkspace ? '' : resolvedWid
  const current = wsList.find((w) => w.id === wid)
  const isExpertSearch = tab === 'experts'
  const expertId = params.get('expert')
  const workspacePath = (section: string, workspaceId: string) => {
    const search = new URLSearchParams({ workspace: workspaceId })
    if (section === 'experts' && expertId) search.set('expert', expertId)
    return `/client/${section}?${search}`
  }
  const needsWorkspaceChoice =
    !projectId && !urlWid && !wid && !workspaces.isPending && !workspaces.error && wsList.length > 1
  const canCreateWorkspace = workspaces.isSuccess && wsList.length === 0 && !invalidExplicitWorkspace && !resume

  const createExpertWorkspace = async (name: string) => {
    const revision = getSessionRevision()
    const workspace = await cs<Workspace>('POST', '/workspaces', { name })
    if (revision !== getSessionRevision()) return
    void queryClient.cancelQueries({ queryKey: clientServiceKey('/workspaces') })
    queryClient.setQueryData<Workspace[]>(clientServiceKey('/workspaces'), (existing) => [
      ...(existing ?? []).filter((item) => item.id !== workspace.id),
      workspace,
    ])
    if (meId) setTabWorkspace(meId, workspace.id)
    navigate(workspacePath('experts', workspace.id), { replace: true })
    void queryClient.invalidateQueries({ queryKey: clientServiceKey('/workspaces') })
  }

  useEffect(() => {
    if (!creatingWorkspace && meId && wid) setTabWorkspace(meId, wid)
  }, [creatingWorkspace, meId, wid])

  if (creatingWorkspace) return (
    <div className="cs-shell">
      <section className="cs-card cs-onboard">
        <NewClientWorkspaceForm onCreate={createExpertWorkspace} />
      </section>
    </div>
  )

  // Provider opening their own project via /client/projects/:id -> canonical provider route (C-T15)
  if (projectId && linkedProject.data?.owner) {
    const engine = params.get('engine')
    const search = engine ? `?${new URLSearchParams({ engine })}` : ''
    return <Navigate to={`/projects/${projectId}${search}`} replace />
  }

  return (
    <div className="cs-shell">
      <div className="cs-topline">
        <div>
          <h1>{isExpertSearch ? '전문가 찾기' : '클라이언트 작업 공간'}</h1>
        </div>
        {(!isExpertSearch || wsList.length > 0) && <label className="cs-workspace">
          작업 공간
          <CustomSelect
            size="sm"
            className="max-w-80"
            value={wid}
            onChange={(e) => {
              const nextWid = e.target.value
              if (!nextWid) return
              if (meId) setTabWorkspace(meId, nextWid)
              const targetTab = projectId ? 'projects' : tab
              navigate(workspacePath(targetTab, nextWid))
            }}
          >
            <option value="">작업 공간 선택</option>
            {wsList.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {roles.find((r) => r[0] === w.role)?.[1]}
              </option>
            ))}
          </CustomSelect>
        </label>}
      </div>
      <nav className="cs-tabs cs-workspace-tabs" aria-label="클라이언트 메뉴">
        {[
          ['experts', '전문가 찾기', tab === 'experts'],
          ['inquiries', '의뢰·견적', tab === 'inquiries'],
          ['dashboard', '진행 프로젝트', tab === 'dashboard' || tab === 'projects' || Boolean(projectId)],
          ['team', '작업 공간·팀 설정', tab === 'team'],
        ].map(([v, l, active]) => (
          <NavLink
            to={`/client/${v as string}${wid ? `?workspace=${encodeURIComponent(wid)}` : ''}`}
            key={v as string}
            className={() => (active ? 'active' : '')}
          >
            {l as string}
          </NavLink>
        ))}
      </nav>

      {workspaces.error && (
        <div className="cs-card">
          <ErrorNotice error={workspaces.error} />
          <p className="field-hint">작업 공간을 불러오지 못했습니다. 새 작업 공간을 만들기 전에 다시 시도해 주세요.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void workspaces.refetch()}>
            다시 시도
          </button>
        </div>
      )}

      {workspaces.isPending && <p role="status">작업 공간을 불러오는 중…</p>}

      {resumeKey && !resume && !workspaces.isPending && (
        <section className="cs-card" role="status">
          <h2>초대 복귀 정보가 만료되었습니다</h2>
          <p>보안을 위해 30분이 지나거나 계정이 바뀌면 초대 복귀 정보가 삭제됩니다. 원래 초대 링크를 다시 열어 주세요.</p>
          <Link to="/client" className="btn btn-secondary">
            내 작업 공간 보기
          </Link>
        </section>
      )}

      {resume && (
        <section className="cs-card cs-onboard" aria-label="초대 연결용 공간 만들기">
          <h2>초대 수락을 위한 작업 공간 만들기</h2>
          <p>
            새 작업 공간을 만든 뒤 원래 초대 화면으로 돌아가 <strong>초대 수락</strong>을 완료해야 프로젝트 연결이
            확정됩니다.
          </p>
          <ActionForm
            title="작업 공간 만들고 초대로 돌아오기"
            label="작업 공간 만들고 초대로 돌아가기"
            onSubmit={async (d) => {
              const w = await cs<Workspace>('POST', '/workspaces', { name: str(d, 'name') })
              clearInviteResume(resumeKey)
              if (meId) setTabWorkspace(meId, w.id)
              navigate(`/client/invite?token=${encodeURIComponent(resume.token)}&workspace=${encodeURIComponent(w.id)}`, {
                replace: true,
              })
            }}
          >
            <Input label="기업·팀 또는 개인 이름" name="name" required />
          </ActionForm>
          <div className="cs-actions">
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => {
                const token = resume.token
                clearInviteResume(resumeKey)
                navigate(`/client/invite?token=${encodeURIComponent(token)}`, { replace: true })
              }}
            >
              초대로 돌아가기
            </button>
          </div>
        </section>
      )}

      {invalidExplicitWorkspace && (
        <section className="cs-card" role="alert">
          <h2>이 링크를 열 수 없습니다</h2>
          <p>
            요청하신 작업 공간에 접근할 수 없거나 존재하지 않습니다. 초대받은 계정({me.data?.email ?? '현재 계정'})인지
            확인해 주세요.
          </p>
          <div className="cs-actions">
            <Link to="/client" className="btn btn-primary">
              내 작업 공간 보기
            </Link>
          </div>
        </section>
      )}

      {needsWorkspaceChoice && !resume && (
        <section className="cs-card">
          <h2>어느 작업 공간에서 일할까요?</h2>
          <div className="cs-grid">
            {wsList.map((w) => (
              <button
                key={w.id}
                type="button"
                className="cs-card"
                onClick={() => {
                  if (meId) setTabWorkspace(meId, w.id)
                  navigate(workspacePath(tab, w.id))
                }}
              >
                <strong>{w.name}</strong>
                <span>{roles.find((r) => r[0] === w.role)?.[1] ?? w.role}</span>
                <span className="cs-link">이 작업 공간 열기</span>
              </button>
            ))}
          </div>
          <Link to={newClientWorkspacePath} className="btn btn-secondary">+ 새 의뢰 공간 만들기</Link>
        </section>
      )}

      {!isExpertSearch && !workspaces.isPending && !workspaces.error && !wid && !projectId && !invalidExplicitWorkspace && !needsWorkspaceChoice && !resume && (
        <section className="cs-card cs-onboard">
          <h2>일을 맡길 작업 공간을 만드세요</h2>
          <p>기업·팀 이름 또는 개인 이름으로 시작할 수 있습니다. 초대받았다면 초대 링크를 열어 주세요.</p>
          <NewClientWorkspaceForm onCreate={createExpertWorkspace} />
        </section>
      )}
      {!invalidExplicitWorkspace && (!needsWorkspaceChoice || expertId) && isExpertSearch && (
        <ExpertsView
          wid={wid}
          canInquire={current?.role !== 'viewer'}
          workspaceChoices={needsWorkspaceChoice ? wsList.filter((workspace) => workspace.role !== 'viewer').map((workspace) => ({
            id: workspace.id, name: workspace.name, url: workspacePath('experts', workspace.id),
          })) : undefined}
          onCreateWorkspace={canCreateWorkspace ? createExpertWorkspace : undefined}
        />
      )}
      {!invalidExplicitWorkspace && tab === 'dashboard' && wid && <ClientDashboard wid={wid} />}
      {!invalidExplicitWorkspace && tab === 'projects' && !projectId && wid && <ClientDashboard wid={wid} listOnly />}
      {projectId && !invalidExplicitWorkspace && <ClientProjectView id={projectId} />}
      {!invalidExplicitWorkspace && tab === 'inquiries' && wid && (
        <InquiriesView key={wid} wid={wid} canWrite={current?.role !== 'viewer'} canAccept={current?.role === 'owner' || current?.role === 'admin'} />
      )}
      {!invalidExplicitWorkspace && tab === 'team' && wid && !resume && (
        <>
          {current?.role === 'owner' && <Link className="btn btn-secondary" to={`/plans?workspace=${wid}`}>기업 요금제 및 좌석</Link>}
          <TeamSettings key={wid} wid={wid} current={current!} meId={meId} />
        </>
      )}
    </div>
  )
}
export function ClientHome() {
  const { search } = useLocation()
  if (new URLSearchParams(search).get('new') === '1') return <ClientServicePage />
  return <ClientWorkspaceEntry />
}

function ClientWorkspaceEntry() {
  const workspaces = useCS<Workspace[]>('/workspaces')
  const me = useMe()
  const navigate = useNavigate()
  const meId = me.data?.id ?? ''
  const wsList = workspaces.data ?? []
  const tabWid = getTabWorkspace(meId)
  const preferredSingle =
    (tabWid && wsList.find((w) => w.id === tabWid)?.id) ?? (wsList.length === 1 ? (wsList[0]?.id ?? '') : '')
  const projects = useCS<ClientProject[]>(`/workspaces/${preferredSingle}/projects`, Boolean(preferredSingle))

  if (workspaces.isPending || (preferredSingle && projects.isPending)) {
    return <p role="status">이동할 화면을 확인하는 중…</p>
  }
  if (workspaces.error || projects.error) {
    return (
      <div className="cs-shell">
        <section className="cs-card">
          <ErrorNotice error={workspaces.error || projects.error} />
          <p className="field-hint">작업 공간을 불러오지 못했습니다. 잠시 후 다시 시도해 주세요.</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              void workspaces.refetch()
              if (preferredSingle) void projects.refetch()
            }}
          >
            다시 시도
          </button>
        </section>
      </div>
    )
  }
  if (wsList.length === 0) {
    return <Navigate to="/client/experts" replace />
  }
  if (preferredSingle) {
    const dest = projects.data?.some((p) => p.status === 'active') ? 'dashboard' : 'experts'
    return <Navigate to={`/client/${dest}?workspace=${encodeURIComponent(preferredSingle)}`} replace />
  }
  return (
    <div className="cs-shell">
      <section className="cs-card">
        <h1>어느 작업 공간에서 일할까요?</h1>
        <div className="cs-grid">
          {wsList.map((w) => (
            <button
              key={w.id}
              type="button"
              className="cs-card"
              onClick={() => {
                if (meId) setTabWorkspace(meId, w.id)
                navigate(`/client/dashboard?workspace=${encodeURIComponent(w.id)}`)
              }}
            >
              <strong>{w.name}</strong>
              <span>{roles.find((r) => r[0] === w.role)?.[1] ?? w.role}</span>
              <span className="cs-link">이 작업 공간 열기</span>
            </button>
          ))}
        </div>
        <Link to={newClientWorkspacePath} className="btn btn-secondary">+ 새 의뢰 공간 만들기</Link>
      </section>
    </div>
  )
}
function ClientDashboard({ wid, listOnly = false }: { wid: string; listOnly?: boolean }) {
  const projects = useCS<ClientProject[]>(`/workspaces/${wid}/projects`)
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Seoul',
  }).format(new Date())
  const data = projects.data ?? []
  const pending = data.flatMap((p) =>
    p.deliveries.filter((d) => d.current && d.state === 'pending').map((d) => ({ p, d })),
  )
  const tasks = data.flatMap((p) => p.tasks.filter((t) => t.status !== 'done' && t.due_date).map((t) => ({ p, t })))
  return (
    <>
      <div className="cs-section-head">
        <h2>{listOnly ? '우리 팀 프로젝트' : '지금 확인할 일'}</h2>
      </div>
      <ErrorNotice error={projects.error} />
      {projects.isPending && <p role="status">프로젝트를 불러오는 중…</p>}
      {!listOnly && (
        <>
          <div className="cs-grid">
            {data
              .filter((p) => p.pending_chat?.can_respond)
              .map((p) => (
                <Link key={p.id} className="cs-card" to={`/client/projects/${p.id}?workspace=${encodeURIComponent(wid)}&tab=conversation`}>
                  <strong>프리랜서의 실시간 대화 요청</strong>
                  <p>
                    {p.name} · {p.pending_chat?.topic}
                  </p>
                  <span className="cs-link">대화·자료에서 수락·거절</span>
                </Link>
              ))}
          </div>
          <div className="cs-kpis">
            <div>
              <strong>{data.filter((p) => p.status === 'active').length}</strong>
              <span>진행 중 프로젝트</span>
            </div>
            <div>
              <strong>{pending.length}</strong>
              <span>검수 대기 결과물</span>
            </div>
            <div>
              <strong>{tasks.filter(({ t }) => t.due_date! < today).length}</strong>
              <span>기한이 지난 공개 일정</span>
            </div>
          </div>
          <CollaborationInbox side="client" projectIds={data.map((project) => project.id)} />
          {tasks.some(({ t }) => t.label === '고객 자료') && (
            <section className="cs-card">
              <h3>우리 팀이 제공할 자료</h3>
              {tasks
                .filter(({ t }) => t.label === '고객 자료')
                .map(({ p, t }) => (
                  <Link key={t.id} to={`/client/projects/${p.id}?workspace=${encodeURIComponent(wid)}`} className="cs-task cs-material-link">
                    <strong>{t.title}</strong>
                    <span>
                      {t.due_date}까지 · {p.name}
                    </span>
                  </Link>
                ))}
            </section>
          )}
        </>
      )}
      <div className="cs-grid">
        {data.map((p) => (
          <Link key={p.id} to={`/client/projects/${p.id}?workspace=${encodeURIComponent(wid)}`} className="cs-card">
            <State value={p.status} />
            <h3>{p.name}</h3>
            <p>
              {p.freelancer_name} · {p.due_date ? `${p.due_date} 마감` : '마감일 미정'}
            </p>
            {p.can_finance && <p>계약 기준 금액 {money(p.contract_amount)}</p>}
            <span className="cs-link">프로젝트 열기</span>
          </Link>
        ))}
      </div>
      {!projects.isPending && !projects.error && !data.length && (
        <div className="cs-empty">
          <h3>아직 연결된 프로젝트가 없습니다</h3>
          <p>전문가에게 의뢰하거나 프리랜서가 보낸 프로젝트 연결 초대를 수락하세요.</p>
          <Link to={`/client/experts?workspace=${encodeURIComponent(wid)}`} className="btn btn-primary">
            전문가 찾기
          </Link>
          <Link to={`/client/team?workspace=${encodeURIComponent(wid)}`} className="btn btn-secondary">
            팀 설정 보기
          </Link>
        </div>
      )}
      {!listOnly && (
        <section className="cs-card">
          <h2>나만의 일정</h2>
          <PersonalCalendar
            today={today}
            clientProjects={data.map((p) => ({ id: p.id, name: p.name }))}
            projectEntries={[
              ...tasks.map(({ p, t }) => ({
                id: t.id,
                title: t.title,
                dueDate: t.due_date!,
                status: t.status,
                subtitle: p.name,
                href: `/client/projects/${p.id}`,
              })),
              ...pending
                .filter(({ d }) => d.due_date)
                .map(({ p, d }) => ({
                  id: d.id,
                  title: `검수 · ${d.title}`,
                  dueDate: d.due_date!,
                  subtitle: p.name,
                  href: `/client/projects/${p.id}`,
                })),
            ]}
          />
        </section>
      )}
    </>
  )
}
function TeamSettings({ wid, current, meId }: { wid: string; current: Workspace; meId: string }) {
  const members = useCS<Member[]>(`/workspaces/${wid}/members`)
  const manage = ['owner', 'admin'].includes(current.role)
  const invites = useCS<Invitation[]>(`/workspaces/${wid}/invitations`, manage)
  const [link, setLink] = useState('')
  const [removeTarget, setRemoveTarget] = useState<Member | null>(null)
  const [removing, setRemoving] = useState(false)
  const [removeErr, setRemoveErr] = useState('')
  return (
    <>
      <div className="cs-section-head">
        <h2>팀과 접근 권한</h2>
        <p>프로젝트별 참여자·승인자·금액 권한은 각 프로젝트에서 설정합니다.</p>
      </div>
      <ErrorNotice error={members.error} />
      <div className="cs-grid">
        <section className="cs-card">
          <h3>팀원</h3>
          {members.data?.map((m) => (
            <div className="cs-member" key={m.id}>
              <strong>
                {m.name}
                {m.id === meId && ' (나)'}
              </strong>
              <small>{m.email}</small>
              <span>{roles.find((r) => r[0] === m.role)?.[1]}</span>
              {manage && (m.role !== 'owner' || current.role === 'owner') && (
                <ActionForm
                  title={`${m.name} 역할 변경`}
                  label="역할 변경"
                  onSubmit={(d) =>
                    cs('PATCH', `/workspaces/${wid}/members/${m.id}`, {
                      role: str(d, 'role'),
                    })
                  }
                >
                  <Select
                    label="역할"
                    name="role"
                    value={m.role}
                    options={current.role === 'owner' ? roles : roles.filter((r) => r[0] !== 'owner')}
                  />
                </ActionForm>
              )}
              {(manage || m.id === meId) && (
                <div style={{ marginTop: 8 }}>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => {
                      setRemoveErr('')
                      setRemoveTarget(m)
                    }}
                  >
                    {m.id === meId ? '팀 나가기' : '팀에서 제외'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </section>
        {manage && (
          <section className="cs-card">
            <ActionForm
              title="팀원 초대"
              label="초대 링크 만들기"
              onSubmit={async (d) => {
                const i = await cs<Invitation>('POST', `/workspaces/${wid}/invitations`, {
                  email: str(d, 'email'),
                  role: str(d, 'role'),
                })
                setLink(`${location.origin}/client/invite?token=${encodeURIComponent(i.token!)}`)
              }}
            >
              <Input label="초대할 이메일" name="email" type="email" required />
              <Select label="팀 역할" name="role" options={roles.filter((r) => r[0] !== 'owner')} />
              <p className="cs-note">
                링크는 3일 후 만료되며, 해당 이메일 계정으로 한 번만 수락할 수 있습니다.
              </p>
            </ActionForm>
            {link && (
              <label className="cs-field">
                <span>초대 링크</span>
                <input className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
              </label>
            )}
            <ErrorNotice error={invites.error} />
            {invites.data?.map((i) => (
              <div className="cs-member" key={i.id}>
                <strong>{i.email}</strong>
                <span>
                  {i.used_at
                    ? '수락됨'
                    : i.revoked_at
                      ? '취소됨'
                      : new Date(i.expires_at) < new Date()
                        ? '만료됨'
                        : '수락 대기'}
                </span>
                {!i.used_at && !i.revoked_at && (
                  <ActionForm
                    title={`${i.email} 초대 취소`}
                    label="초대 취소"
                    onSubmit={() => cs('DELETE', `/invitations/${i.id}`)}
                  >
                    {null}
                  </ActionForm>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
      <ManagerRecoveryCard workspaceId={wid} members={members.data ?? []} canManage={manage} />
      <section className="cs-card">
        <ActionForm
          title="다른 작업 공간 만들기"
          onSubmit={async (d) => {
            await cs('POST', '/workspaces', { name: str(d, 'name') })
            showToast('새 작업 공간을 만들었어요.')
          }}
        >
          <Input label="이름" name="name" required />
        </ActionForm>
      </section>
      {removeErr && (
        <p className="field-error" role="alert">
          {removeErr}
        </p>
      )}
      <ConfirmDialog
        open={Boolean(removeTarget)}
        danger
        pending={removing}
        title={removeTarget?.id === meId ? '팀에서 나갈까요?' : '팀원을 제외할까요?'}
        message={`${removeTarget?.name ?? ''} 님의 이 작업 공간 접근 권한을 해제합니다. 연결된 프로젝트·파일 접근도 함께 종료됩니다.`}
        confirmLabel={removeTarget?.id === meId ? '팀 나가기' : '제외하기'}
        onClose={() => setRemoveTarget(null)}
        onConfirm={async () => {
          if (!removeTarget) return
          setRemoving(true)
          setRemoveErr('')
          try {
            await cs('DELETE', `/workspaces/${wid}/members/${removeTarget.id}`)
            await members.refetch()
            showToast(`${removeTarget.name} 님의 접근 권한을 해제했어요.`, { tone: 'info' })
            setRemoveTarget(null)
          } catch (e) {
            setRemoveErr(e instanceof ApiError ? e.message : '권한을 해제하지 못했어요.')
            setRemoveTarget(null)
          } finally {
            setRemoving(false)
          }
        }}
      />
    </>
  )
}
function ManagerRecoveryCard({
  workspaceId,
  members,
  canManage,
}: {
  workspaceId: string
  members: Member[]
  canManage: boolean
}) {
  const recovery = useWorkspaceRecovery(workspaceId, canManage)
  if (!canManage) return null
  const eligibleMembers = members.filter((m) => m.role !== 'viewer')
  const projects = recovery.data?.projects ?? []
  const requests = recovery.data?.requests ?? []
  const hasVacant = projects.some((p) => p.vacant)
  if (!hasVacant && requests.length === 0) return null

  return (
    <section className="cs-card" aria-label="담당자 변경 요청">
      <h3>담당자 변경 요청</h3>
      <p className="muted small">
        프로젝트 담당자가 변경된 경우 후임 담당자를 지정해 프리랜서 확인 후 권한을 이어받을 수 있습니다.
      </p>
      {projects.length === 0 ? (
        <p className="muted small">이 작업 공간에 연결된 프로젝트가 없습니다.</p>
      ) : (
        <ul className="de-list" style={{ marginTop: 12 }}>
          {projects.map((p) => (
            <li key={p.project_id} className="de-item">
              <div className="de-item-main">
                <div className="de-item-top">
                  <strong>{p.project_name}</strong>
                  <span className={p.vacant ? 'de-pill de-pill-danger' : 'de-pill de-pill-ok'}>
                    {p.vacant ? '담당자 없음' : `참여자 ${p.active_member_count}명`}
                  </span>
                </div>
              </div>
              {p.vacant && eligibleMembers.length > 0 && (
                <ActionForm
                  title={`${p.project_name} 후임 담당자 요청`}
                  label="변경 요청 보내기"
                  onSubmit={async (d) => {
                    await cs('POST', `/workspaces/${workspaceId}/projects/${p.project_id}/manager-recovery`, {
                      proposed_manager_id: str(d, 'proposed_manager_id'),
                      reason: str(d, 'reason'),
                    })
                    await recovery.refetch()
                  }}
                >
                  <Select
                    label="후임 담당자"
                    name="proposed_manager_id"
                    options={eligibleMembers.map((m) => [m.id, `${m.name} (${m.email})`] as [string, string])}
                  />
                  <Input label="사유" name="reason" placeholder="기존 담당자 변경/퇴사 사유" />
                </ActionForm>
              )}
            </li>
          ))}
        </ul>
      )}
      {requests.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <p className="muted small" style={{ marginBottom: 6 }}>최근 변경 요청 기록</p>
          <ul className="de-list">
            {requests.map((r) => (
              <li key={r.id} className="de-item">
                <span>
                  <strong>{r.project_name}</strong> → {r.proposed_manager_name}
                  {r.reason ? ` (${r.reason})` : ''}
                </span>
                <span className={r.status === 'approved' ? 'de-pill de-pill-ok' : 'de-pill de-pill-warn'}>
                  {r.status === 'approved' ? '승인됨' : r.status === 'rejected' ? '거절됨' : '승인 대기'}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}

export function ClientInvitePage() {
  const me = useMe()
  const meId = me.data?.id ?? ''
  const navigate = useNavigate()
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const token = params.get('token') ?? ''
  const preselectedWid = params.get('workspace') ?? ''
  const preview = useInvitePreview(token)
  const isReviewInvite = preview.data?.invite_kind === 'project_review'
  const workspaces = useCS<Workspace[]>('/workspaces', preview.data?.status === 'pending' && !isReviewInvite)
  const logout = useLogout()
  const [inlineCreate, setInlineCreate] = useState(false)
  const [selectedWid, setSelectedWid] = useState(preselectedWid)
  const [uncertainError, setUncertainError] = useState(false)
  const [acceptedLocationKey, setAcceptedLocationKey] = useState<string | null>(null)
  const unavailable = token.length < 8 || (
    preview.error instanceof ApiError && (preview.error.status === 404 || preview.error.status === 422)
  )
  useEffect(() => {
    if (unavailable) clearInviteReceipt()
  }, [unavailable, token])
  const managedWorkspaces = (workspaces.data ?? []).filter((w) => ['owner', 'admin'].includes(w.role))
  const defaultWid = managedWorkspaces.some((w) => w.id === selectedWid) ? selectedWid : ''

  if (unavailable) {
    return (
      <section className="cs-card cs-invite">
        <h1>이 초대를 열 수 없습니다</h1>
        <p role="alert">
          만료·취소되었거나 권한이 회수되었을 수 있습니다. 초대한 담당자에게 확인해 주세요.
        </p>
        <div className="cs-actions">
          <Link to="/client" className="btn btn-primary">내 작업 공간 보기</Link>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={logout.isPending}
            onClick={() => logout.mutate()}
          >
            다른 계정으로 로그인
          </button>
        </div>
        {logout.error && <ErrorNotice error={logout.error} />}
      </section>
    )
  }
  if (preview.isError) {
    return (
      <section className="cs-card cs-invite">
        <h1>초대 정보 확인</h1>
        <p role="alert">일시적인 오류가 발생해 초대 정보를 불러오지 못했습니다.</p>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={preview.fetchStatus !== 'idle'}
          onClick={() => void preview.refetch()}
        >
          다시 시도
        </button>
      </section>
    )
  }
  if (!preview.data) {
    return <section className="cs-card cs-invite" role="status">초대 정보를 확인하는 중…</section>
  }
  if (preview.data.status === 'already_accepted') {
    const { workspace_id, project_id, invite_kind } = preview.data
    return (
      <section className="cs-card cs-invite">
        <h1>이미 수락한 초대입니다</h1>
        <Link
          to={workspace_id ? inviteDestination(workspace_id, project_id ?? null, invite_kind) : '/client'}
          className="btn btn-primary"
        >
          {workspace_id && project_id && isReviewInvite
            ? '결과물·검수로 이동'
            : workspace_id ? '참여한 작업 공간으로 이동' : '내 작업 공간 보기'}
        </Link>
      </section>
    )
  }

  const receipt = acceptedLocationKey === location.key ? loadInviteReceipt(meId) : null
  if (receipt) {
    return (
      <section className="cs-card cs-invite">
        <h1>초대 수락을 완료했습니다</h1>
        <Link
          to={inviteDestination(receipt.workspaceId, receipt.projectId, preview.data.invite_kind)}
          className="btn btn-primary"
          replace
        >
          참여한 곳 다시 열기
        </Link>
      </section>
    )
  }

  return (
    <section className="cs-card cs-invite">
      <h1>
        {isReviewInvite
          ? `${preview.data.target_workspace_name} · ${preview.data.target_project_name} 검수 참여 초대`
          : '초대 수락'}
      </h1>
      {!isReviewInvite && (
        <p>
          초대받은 이메일 계정({me.data?.email ?? '현재 계정'})으로 로그인했는지 확인하세요. 프로젝트 연결 초대라면
          연결할 작업 공간을 선택하세요.
        </p>
      )}

      <div className="de-subcard" style={{ marginBlock: 14 }} aria-label="초대 사전 정보">
        {isReviewInvite ? (
          <>
            <p><strong>허용되는 권한</strong></p>
            <ul>
              {preview.data.granted_permissions?.can_comment && <li>의견 작성</li>}
              {preview.data.granted_permissions?.can_review && <li>납품 검수</li>}
            </ul>
            <p><strong>접근 제한</strong></p>
            <ul>
              <li>조건·비용 합의 불가</li>
              <li>금액·청구 열람 불가</li>
              <li>이 프로젝트에만 접근</li>
            </ul>
          </>
        ) : (
          <p style={{ margin: '4px 0' }}>
            <strong>{preview.data.inviter_name || '담당자'}</strong>님이{' '}
            <strong>
              {preview.data.target_project_name ?? preview.data.target_workspace_name ?? '작업 공간'}
            </strong>
            ({preview.data.invite_kind === 'project_connection' ? '프로젝트 연결' : '팀 합류'})으로 초대했습니다.
          </p>
        )}
        {preview.data.requires_email_verification && (
          <p className="de-block-reason">
            신규 수락 전 이메일 인증이 필요합니다.{' '}
            <Link to="/verify-email" className="link-strong">이메일 인증하기</Link>
          </p>
        )}
      </div>

      {uncertainError && (
        <div className="alert alert-error" role="alert">
          <p>
            처리 결과를 확인하지 못했습니다. 이미 수락되었을 수 있으니 내 작업 공간/프로젝트 목록을 확인하거나 다시 시도해
            주세요.
          </p>
          <Link to="/client" className="btn btn-secondary">
            내 작업 공간/프로젝트 보기
          </Link>
        </div>
      )}

      <ActionForm
        key={isReviewInvite ? token : `${token}:${defaultWid}:${managedWorkspaces.length}`}
        title="초대 확인"
        label={isReviewInvite ? '검수 참여 수락' : '초대 수락'}
        onSubmit={async (d) => {
          setUncertainError(false)
          let res: InviteAcceptance
          try {
            res = await cs<InviteAcceptance>(
              'POST',
              '/invitations/accept',
              {
                token,
                ...(!isReviewInvite && { workspace_id: str(d, 'wid') || null }),
                preview_revision: preview.data?.preview_revision,
              },
            )
          } catch (err) {
            if (err instanceof ApiError && err.status === 0) {
              setUncertainError(true)
            }
            if (err instanceof ApiError && (err.status === 404 || err.code === 'invitation_changed')) {
              void preview.refetch()
            }
            throw err
          }
          setTabWorkspace(meId, res.workspace_id)
          saveInviteReceipt(meId, res.workspace_id, res.project_id)
          setAcceptedLocationKey(location.key)
          await navigate(inviteDestination(res.workspace_id, res.project_id, res.invite_kind ?? preview.data?.invite_kind), { replace: true })
        }}
      >
        {!isReviewInvite && <Select
          label="프로젝트를 연결할 작업 공간"
          name="wid"
          value={defaultWid}
          options={[
            ['', '팀 초대인 경우 선택 불필요'],
            ...managedWorkspaces.map((w) => [w.id, w.name] as [string, string]),
          ]}
        />}
      </ActionForm>

      {!isReviewInvite && (!inlineCreate ? (
        <div className="cs-actions">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              const key = saveInviteResume(meId, token)
              if (key) {
                navigate(`/client/team?resume=${encodeURIComponent(key)}`)
              } else {
                setInlineCreate(true)
              }
            }}
          >
            작업 공간 만들고 초대로 돌아오기
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void workspaces.refetch()}
          >
            내 작업 공간 목록 새로고침
          </button>
        </div>
      ) : (
        <section className="cs-card">
          <ActionForm
            title="새 작업 공간 만들기"
            label="작업 공간 만들기"
            onSubmit={async (d) => {
              const w = await cs<Workspace>('POST', '/workspaces', { name: str(d, 'name') })
              setSelectedWid(w.id)
              setInlineCreate(false)
              void workspaces.refetch()
              void preview.refetch()
            }}
          >
            <Input label="기업·팀 또는 개인 이름" name="name" required />
          </ActionForm>
          <button type="button" className="btn btn-secondary" onClick={() => setInlineCreate(false)}>
            취소
          </button>
        </section>
      ))}
    </section>
  )
}
export { ProfileEditor }
