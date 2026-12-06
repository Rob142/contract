import { useEffect, useState } from 'react'
import { Link, Navigate, NavLink, useLocation, useNavigate, useParams } from 'react-router'
import { useMe } from '../api/auth'
import { ApiError } from '../api/client'
import { cs, useCS, type ClientProject, type Invitation, type Member, type Workspace } from '../api/clientService'
import { useInvitePreview, useWorkspaceRecovery } from '../api/dealEngine'
import { ActionForm, ErrorNotice, Input, Select, State, money, roles, str } from '../components/ClientServiceUI'
import { PersonalCalendar } from '../components/PersonalCalendar'
import { CollaborationInbox } from '../components/CollaborationInbox'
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

export function ClientServicePage() {
  const location = useLocation()
  const { projectId } = useParams()
  const navigate = useNavigate()
  const workspaces = useCS<Workspace[]>('/workspaces')
  const me = useMe()
  const meId = me.data?.id ?? ''
  const params = new URLSearchParams(location.search)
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
  const tab = location.pathname.split('/')[2] ?? 'experts'
  const needsWorkspaceChoice =
    !projectId && !urlWid && !wid && !workspaces.isPending && !workspaces.error && wsList.length > 1

  useEffect(() => {
    if (meId && wid) setTabWorkspace(meId, wid)
  }, [meId, wid])

  // Provider opening their own project via /client/projects/:id -> canonical provider route (C-T15)
  if (projectId && linkedProject.data?.owner) {
    return <Navigate to={`/projects/${projectId}`} replace />
  }

  return (
    <div className="cs-shell">
      <div className="cs-topline">
        <div>
          <p className="cs-eyebrow">클라이언트 작업 공간</p>
          <h1>함께 만드는 다음 프로젝트</h1>
        </div>
        <label className="cs-workspace">
          워크스페이스
          <select
            className="input"
            value={wid}
            onChange={(e) => {
              const nextWid = e.target.value
              if (!nextWid) return
              if (meId) setTabWorkspace(meId, nextWid)
              const targetTab = projectId ? 'projects' : tab
              navigate(`/client/${targetTab}?workspace=${encodeURIComponent(nextWid)}`)
            }}
          >
            <option value="">워크스페이스 선택</option>
            {wsList.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name} · {roles.find((r) => r[0] === w.role)?.[1]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <nav className="cs-tabs" aria-label="클라이언트 메뉴">
        {[
          ['experts', '전문가 찾기'],
          ['inquiries', '의뢰 관리'],
          ['dashboard', '대시보드'],
          ['projects', '프로젝트'],
          ['team', '팀 설정'],
        ].map(([v, l]) => (
          <NavLink to={`/client/${v}${wid ? `?workspace=${encodeURIComponent(wid)}` : ''}`} key={v}>
            {l}
          </NavLink>
        ))}
      </nav>

      {workspaces.error && (
        <div className="cs-card">
          <ErrorNotice error={workspaces.error} />
          <p className="field-hint">작업 공간을 불러오지 못했습니다. 새 공간을 만들기 전에 다시 시도해 주세요.</p>
          <button type="button" className="btn btn-secondary" onClick={() => void workspaces.refetch()}>
            다시 시도
          </button>
        </div>
      )}

      {workspaces.isPending && <p role="status">워크스페이스를 불러오는 중…</p>}

      {resumeKey && !resume && !workspaces.isPending && (
        <section className="cs-card" role="status">
          <h2>초대 복귀 정보가 만료되었습니다</h2>
          <p>보안을 위해 30분이 지나거나 계정이 바뀌면 초대 복귀 정보가 삭제됩니다. 원래 초대 링크를 다시 열어 주세요.</p>
          <Link to="/client" className="btn btn-secondary">
            내 공간 보기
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
            label="공간 만들고 초대로 돌아가기"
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
          <p>여러 작업 공간에 소속되어 있습니다. 작업할 공간을 선택해 주세요.</p>
          <div className="cs-grid">
            {wsList.map((w) => (
              <button
                key={w.id}
                type="button"
                className="cs-card"
                onClick={() => {
                  if (meId) setTabWorkspace(meId, w.id)
                  navigate(`/client/${tab}?workspace=${encodeURIComponent(w.id)}`)
                }}
              >
                <strong>{w.name}</strong>
                <span>{roles.find((r) => r[0] === w.role)?.[1] ?? w.role}</span>
                <span className="cs-link">이 공간 열기 →</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {!workspaces.isPending && !workspaces.error && !wid && !projectId && !invalidExplicitWorkspace && !needsWorkspaceChoice && !resume && (
        <section className="cs-card cs-onboard">
          <h2>일을 맡길 공간을 만드세요</h2>
          <p>기업·팀 이름 또는 개인 이름으로 시작할 수 있습니다. 초대받았다면 초대 링크를 열어 주세요.</p>
          <ActionForm
            title="워크스페이스 만들기"
            label="만들고 전문가 찾기"
            onSubmit={async (d) => {
              const w = await cs<Workspace>('POST', '/workspaces', {
                name: str(d, 'name'),
              })
              if (meId) setTabWorkspace(meId, w.id)
              navigate(`/client/experts?workspace=${encodeURIComponent(w.id)}`)
            }}
          >
            <Input label="기업·팀 또는 개인 이름" name="name" required />
          </ActionForm>
        </section>
      )}
      {!invalidExplicitWorkspace && !needsWorkspaceChoice && tab === 'experts' && (
        <ExpertsView wid={wid} canInquire={current?.role !== 'viewer'} />
      )}
      {!invalidExplicitWorkspace && tab === 'dashboard' && wid && <ClientDashboard wid={wid} />}
      {!invalidExplicitWorkspace && tab === 'projects' && !projectId && wid && <ClientDashboard wid={wid} listOnly />}
      {projectId && !invalidExplicitWorkspace && <ClientProjectView id={projectId} />}
      {!invalidExplicitWorkspace && tab === 'inquiries' && wid && (
        <InquiriesView wid={wid} canAccept={current?.role === 'owner' || current?.role === 'admin'} />
      )}
      {!invalidExplicitWorkspace && tab === 'team' && wid && !resume && (
        <TeamSettings wid={wid} current={current!} meId={meId} />
      )}
    </div>
  )
}
export function ClientHome() {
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
        <p>소속된 작업 공간 중 이동할 공간을 선택해 주세요.</p>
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
              <span className="cs-link">이 공간 열기 →</span>
            </button>
          ))}
        </div>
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
        <p>초대받은 프로젝트만 표시됩니다. 작업 완료와 결과물 승인은 별개입니다.</p>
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
                  <span className="cs-link">대화·자료에서 수락·거절 →</span>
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
            <span className="cs-link">프로젝트 열기 →</span>
          </Link>
        ))}
      </div>
      {!projects.isPending && !projects.error && !data.length && (
        <div className="cs-empty">
          <h3>아직 연결된 프로젝트가 없습니다</h3>
          <p>
            전문가에게 의뢰하거나 프리랜서가 보낸 프로젝트 연결 초대를 수락하세요. 관리자는 참여 권한 없이 프로젝트를 볼
            수 없습니다.
          </p>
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
  return (
    <>
      <div className="cs-section-head">
        <h2>팀과 접근 권한</h2>
        <p>관리자도 초대된 프로젝트만 열람합니다. 프로젝트별 참여자·승인자·금액 권한은 해당 프로젝트에서 설정합니다.</p>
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
                <ActionForm
                  title={`${m.name} 참여 해제`}
                  label={m.id === meId ? '팀 나가기' : '팀에서 제외'}
                  onSubmit={async () => {
                    if (!window.confirm(`${m.name} 님의 이 팀 접근 권한을 해제할까요?`)) return
                    await cs('DELETE', `/workspaces/${wid}/members/${m.id}`)
                  }}
                >
                  <p className="field-hint">
                    해제하면 프로젝트·파일 접근도 종료됩니다. 마지막 소유자는 나갈 수 없습니다.
                  </p>
                </ActionForm>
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
                이메일 발송 미연결 · 링크는 3일 후 만료되며, 해당 이메일 계정으로 한 번만 수락할 수 있습니다.
              </p>
            </ActionForm>
            {link && (
              <label className="cs-field">
                <span>초대 링크 · 지금 복사해서 전달하세요</span>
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
                    <small>기존 링크 사용을 막습니다.</small>
                  </ActionForm>
                )}
              </div>
            ))}
          </section>
        )}
      </div>
      <section className="cs-card">
        <ManagerRecoveryCard workspaceId={wid} members={members.data ?? []} canManage={manage} />
      </section>
      <section className="cs-card">
        <ActionForm
          title="다른 워크스페이스 만들기"
          onSubmit={(d) => cs('POST', '/workspaces', { name: str(d, 'name') })}
        >
          <Input label="이름" name="name" required />
        </ActionForm>
      </section>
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

  return (
    <div aria-label="담당자 공백 복구">
      <h3>담당자 공백 복구 (내용 비공개 메타데이터)</h3>
      <p className="muted small">
        프로젝트 담당자가 퇴사·이탈하더라도 워크스페이스 관리자에게 프로젝트 내용은 자동 공개되지 않습니다.
        후임 담당자를 추천해 프리랜서 승인 후 권한을 복구할 수 있습니다.
      </p>
      {projects.length === 0 ? (
        <p className="muted small">이 워크스페이스에 연결된 프로젝트가 없습니다.</p>
      ) : (
        <ul className="de-list" style={{ marginTop: 12 }}>
          {projects.map((p) => (
            <li key={p.project_id} className="de-item">
              <div className="de-item-main">
                <div className="de-item-top">
                  <strong>{p.project_name}</strong>
                  <span className={p.vacant ? 'de-pill de-pill-danger' : 'de-pill de-pill-ok'}>
                    {p.vacant ? '담당자 공백' : `참여자 ${p.active_member_count}명`}
                  </span>
                </div>
              </div>
              {p.vacant && eligibleMembers.length > 0 && (
                <ActionForm
                  title={`${p.project_name} 후임 담당자 요청`}
                  label="복구 요청"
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
          <p className="muted small" style={{ marginBottom: 6 }}>최근 복구 요청 기록</p>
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
    </div>
  )
}

export function ClientInvitePage() {
  const workspaces = useCS<Workspace[]>('/workspaces')
  const me = useMe()
  const meId = me.data?.id ?? ''
  const navigate = useNavigate()
  const location = useLocation()
  const params = new URLSearchParams(location.search)
  const token = params.get('token') ?? ''
  const preselectedWid = params.get('workspace') ?? ''
  const preview = useInvitePreview(token)
  const [inlineCreate, setInlineCreate] = useState(false)
  const [selectedWid, setSelectedWid] = useState(preselectedWid)
  const [uncertainError, setUncertainError] = useState(false)
  const receipt = meId ? loadInviteReceipt(meId) : null
  const managedWorkspaces = (workspaces.data ?? []).filter((w) => ['owner', 'admin'].includes(w.role))
  const defaultWid = managedWorkspaces.some((w) => w.id === selectedWid) ? selectedWid : ''

  return (
    <section className="cs-card cs-invite">
      <h1>초대 수락</h1>
      <p>
        초대받은 이메일 계정({me.data?.email ?? '현재 계정'})으로 로그인했는지 확인하세요. 프로젝트 연결 초대라면
        연결할 워크스페이스를 선택하세요.
      </p>

      {preview.data && preview.data.status === 'pending' && (
        <div className="de-subcard" style={{ marginBlock: 14 }} aria-label="초대 사전 정보">
          <p className="de-eyebrow">초대 사전 확인 (수락 전 요약)</p>
          <p style={{ margin: '4px 0' }}>
            <strong>{preview.data.inviter_name || '담당자'}</strong>님이{' '}
            <strong>
              {preview.data.target_project_name ?? preview.data.target_workspace_name ?? '협업 공간'}
            </strong>
            ({preview.data.invite_kind === 'project_connection' ? '프로젝트 연결' : '팀 합류'})으로 초대했습니다.
          </p>
          {preview.data.requires_email_verification && (
            <p className="de-block-reason">
              신규 수락 전 이메일 인증이 필요합니다.{' '}
              <Link to="/verify-email" className="link-strong">이메일 인증하기 →</Link>
            </p>
          )}
        </div>
      )}

      {preview.data && preview.data.status === 'already_accepted' && (
        <div className="cs-note" role="status" style={{ marginBlock: 14 }}>
          이미 수락한 초대입니다.{' '}
          {preview.data.workspace_id && (
            <Link
              to={inviteDestination(preview.data.workspace_id, preview.data.project_id ?? null)}
              className="link-strong"
            >
              참여한 공간으로 이동 →
            </Link>
          )}
        </div>
      )}

      {receipt && (
        <div className="cs-card" role="status">
          <p>직전에 수락한 초대가 있습니다. 화면 이동이 끊겼다면 바로 이동할 수 있습니다.</p>
          <div className="cs-actions">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const dest = inviteDestination(receipt.workspaceId, receipt.projectId)
                clearInviteReceipt()
                navigate(dest, { replace: true })
              }}
            >
              참여한 곳 다시 열기
            </button>
          </div>
        </div>
      )}

      {uncertainError && (
        <div className="alert alert-error" role="alert">
          <p>
            처리 결과를 확인하지 못했습니다. 이미 수락되었을 수 있으니 내 공간/프로젝트 목록을 확인하거나 다시 시도해
            주세요.
          </p>
          <Link to="/client" className="btn btn-secondary">
            내 공간/프로젝트 보기
          </Link>
        </div>
      )}

      <ActionForm
        key={`${defaultWid}:${managedWorkspaces.length}`}
        title="초대 확인"
        label="초대 수락"
        onSubmit={async (d) => {
          setUncertainError(false)
          try {
            const res = await cs<{ workspace_id: string; project_id: string | null }>(
              'POST',
              '/invitations/accept',
              {
                token,
                workspace_id: str(d, 'wid') || null,
              },
            )
            if (meId) {
              setTabWorkspace(meId, res.workspace_id)
              saveInviteReceipt(meId, res.workspace_id, res.project_id)
            }
            navigate(inviteDestination(res.workspace_id, res.project_id), { replace: true })
          } catch (err) {
            if (err instanceof ApiError && err.status === 0) {
              setUncertainError(true)
            }
            throw err
          }
        }}
      >
        <Select
          label="프로젝트를 연결할 워크스페이스"
          name="wid"
          value={defaultWid}
          options={[
            ['', '팀 초대인 경우 선택 불필요'],
            ...managedWorkspaces.map((w) => [w.id, w.name] as [string, string]),
          ]}
        />
      </ActionForm>

      {!inlineCreate ? (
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
            공간 만들고 초대로 돌아오기
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void workspaces.refetch()}
          >
            내 공간 목록 새로고침
          </button>
        </div>
      ) : (
        <section className="cs-card">
          <ActionForm
            title="새 작업 공간 만들기 (초대 화면 유지)"
            label="공간 만들기"
            onSubmit={async (d) => {
              const w = await cs<Workspace>('POST', '/workspaces', { name: str(d, 'name') })
              setSelectedWid(w.id)
              setInlineCreate(false)
            }}
          >
            <Input label="기업·팀 또는 개인 이름" name="name" required />
            <p className="field-hint">공간을 만든 뒤 위에서 선택한 상태로 초대 수락을 눌러 주세요.</p>
          </ActionForm>
          <button type="button" className="btn btn-secondary" onClick={() => setInlineCreate(false)}>
            취소
          </button>
        </section>
      )}
    </section>
  )
}
export { ProfileEditor }
