import { useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router'
import { cs, useCS } from '../api/clientService'
import { LoadError } from './ui'

type Action = {
  project_id: string
  project_name: string
  event_id: string
  kind: 'conversation' | 'deliveries' | 'schedule' | 'professional' | 'tasks'
  title: string
  detail: string
  bucket: 'mine' | 'waiting'
  side: 'freelancer' | 'client'
}

const kinds: Record<Action['kind'], string> = {
  conversation: '대화',
  deliveries: '검수',
  schedule: '일정',
  professional: '자료',
  tasks: '고객 자료',
}

const tabFor = (kind: Action['kind']) =>
  kind === 'tasks' ? 'schedule' : kind === 'professional' ? 'professional' : kind

export function CollaborationInbox({ side = 'freelancer', projectIds }: {
  side?: Action['side']
  projectIds?: string[]
}) {
  const inbox = useCS<Action[]>('/inbox')
  const notification = useCS<{ email_enabled: boolean; email_available: boolean }>('/notification-settings')
  const history = useCS<{ sent_count: number; latest: { project_name: string; title: string; sent_at: string }[] }>('/notification-history')
  const queryClient = useQueryClient()
  const [savingNotification, setSavingNotification] = useState(false)
  const [notificationError, setNotificationError] = useState('')
  const [bucket, setBucket] = useState<Action['bucket']>('mine')
  const [kind, setKind] = useState<Action['kind'] | 'all'>('all')
  const [project, setProject] = useState('all')
  const rows = (inbox.data ?? []).filter((item) => item.side === side && (!projectIds || projectIds.includes(item.project_id)))
  const projects = [...new Map(rows.map((item) => [item.project_id, item.project_name])).entries()]
  const activeProject = projects.some(([id]) => id === project) ? project : 'all'
  const visible = rows.filter((item) => item.bucket === bucket && (kind === 'all' || item.kind === kind) && (activeProject === 'all' || item.project_id === activeProject))
  const mine = rows.filter((item) => item.bucket === 'mine').length
  const waiting = rows.filter((item) => item.bucket === 'waiting').length
  const changeNotification = async (enabled: boolean) => {
    setSavingNotification(true)
    setNotificationError('')
    try {
      await cs('PUT', '/notification-settings', { email_enabled: enabled })
      await queryClient.invalidateQueries({ queryKey: ['client-service', '/notification-settings'] })
    } catch {
      setNotificationError('알림 설정을 저장하지 못했습니다. 다시 시도해 주세요.')
    } finally {
      setSavingNotification(false)
    }
  }
  return (
    <section id="workflow-inbox" className="card" aria-label="프로젝트 요청함">
      <div className="card-head">
        <h2 className="card-title">프로젝트 요청함</h2>
        <span className="muted small">내 차례 {mine}건 · 상대방 차례 {waiting}건</span>
      </div>
      <p className="field-hint">검수·자료·일정·대화를 실제 요청 상태에서 가져옵니다. 열람만으로 처리 완료되지 않습니다.</p>
      {notification.data && (
        <div className="field-hint">
          <label>
            <input
              type="checkbox"
              checked={notification.data.email_enabled}
              disabled={!notification.data.email_available || savingNotification}
              onChange={(event) => void changeNotification(event.target.checked)}
            />{' '}내가 처리할 요청 이메일 받기
          </label>
          {!notification.data.email_available && <span> · 이메일 알림 준비 중</span>}
          {notification.data.email_available && history.data && <span> · 발송 이력 {history.data.sent_count}건</span>}
          {notificationError && <p role="alert">{notificationError}</p>}
        </div>
      )}
      <div className="cs-actions" role="group" aria-label="요청 상태">
        <button type="button" className={bucket === 'mine' ? 'btn btn-primary' : 'btn btn-secondary'} aria-pressed={bucket === 'mine'} onClick={() => setBucket('mine')}>내가 처리할 일 {mine}</button>
        <button type="button" className={bucket === 'waiting' ? 'btn btn-primary' : 'btn btn-secondary'} aria-pressed={bucket === 'waiting'} onClick={() => setBucket('waiting')}>상대방 응답 대기 {waiting}</button>
      </div>
      <div className="cs-actions">
        <label className="cs-field">종류
          <select className="input" value={kind} onChange={(event) => setKind(event.target.value as Action['kind'] | 'all')}>
            <option value="all">전체 종류</option>
            {Object.entries(kinds).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
          </select>
        </label>
        <label className="cs-field">프로젝트
          <select className="input" value={activeProject} onChange={(event) => setProject(event.target.value)}>
            <option value="all">전체 프로젝트</option>
            {projects.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
      </div>
      {inbox.isPending && <p role="status">프로젝트 요청을 불러오는 중…</p>}
      {inbox.error && <LoadError error={inbox.error} onRetry={() => void inbox.refetch()} />}
      <div className="cs-grid">
        {visible.map((item) => (
          <Link
            className="cs-card"
            key={`${item.kind}-${item.event_id}`}
            to={`/${side === 'client' ? 'client/projects' : 'projects'}/${item.project_id}?tab=${tabFor(item.kind)}`}
          >
            <strong>{item.title}</strong>
            <p>{item.project_name} · {kinds[item.kind]}</p>
            <p>{item.detail}</p>
            <span className="cs-link">{bucket === 'mine' ? '원본에서 처리하기 →' : '진행 상태 보기 →'}</span>
          </Link>
        ))}
      </div>
      {!inbox.isPending && !inbox.error && visible.length === 0 && <p className="field-hint">이 조건에 해당하는 요청이 없습니다.</p>}
    </section>
  )
}
