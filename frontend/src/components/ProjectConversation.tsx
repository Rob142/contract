import { useEffect, useState, type FormEvent } from 'react'
import { Link } from 'react-router'
import { ApiError } from '../api/client'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { clientServiceKey, cs, type ClientProject } from '../api/clientService'
import { ActionForm, Area, ErrorNotice, Input, State, str } from './ClientServiceUI'
import { AttachmentPhotoLink } from './ImageLightbox'

type Chat = {
  id: string
  topic: string
  state: string
  requester_name: string
  requested_by: string
  expires_at: string | null
  can_respond: boolean
  created_at: string
}
type Message = {
  id: string
  session_id: string | null
  actor_id: string
  actor_name: string
  actor_side: string
  body: string
  created_at: string
  task: { id: string; title: string; status: string; due_date: string | null } | null
  attachment: { id: string; title: string; has_file: boolean } | null
}
type Conversation = {
  current: Chat | null
  sessions: Chat[]
  messages: Message[]
  can_write: boolean
}
const CHAT_STATES: Record<string, string> = {
  pending: '수락 대기',
  active: '실시간 대화 중',
  closed: '종료',
  declined: '거절됨',
  expired: '만료됨',
}
function mergeConversation(latest: Conversation, other?: Conversation): Conversation {
  if (!other) return latest
  const messages = new Map([...other.messages, ...latest.messages].map((message) => [message.id, message]))
  return {
    ...latest,
    messages: [...messages.values()].sort((a, b) =>
      Date.parse(a.created_at) - Date.parse(b.created_at) || a.id.localeCompare(b.id),
    ),
  }
}

export function ProjectConversation({ project }: { project: ClientProject }) {
  const path = `/projects/${project.id}/conversation`
  const key = clientServiceKey(path)
  const qc = useQueryClient()
  const [connection, setConnection] = useState('연결 중')
  const [accessEnded, setAccessEnded] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [requestReset, setRequestReset] = useState(0)
  const [chatReset, setChatReset] = useState(0)
  const conversation = useQuery({
    queryKey: key,
    enabled: !accessEnded,
    retry: false,
    refetchInterval: 10_000,
    queryFn: async () => {
      const before = qc.getQueryData<Conversation>(key)
      const incoming = await cs<Conversation>('GET', path)
      const latest = qc.getQueryData<Conversation>(key)
      // A stream update during the request owns the current chat state.
      return latest && latest !== before ? mergeConversation(latest, incoming) : mergeConversation(incoming, latest)
    },
  })
  const refetch = conversation.refetch
  useEffect(() => {
    const cacheKey = clientServiceKey(path)
    const source = new EventSource(`/api/v1/client-service${path}/events`)
    let active = true
    const end = () => {
      active = false
      source.close()
      setAccessEnded(true)
      qc.removeQueries({ queryKey: cacheKey })
    }
    source.onopen = () => setConnection('실시간 연결됨')
    source.onmessage = (event) => {
      if (!active) return
      try {
        const data = JSON.parse(event.data) as Conversation
        qc.setQueryData<Conversation>(cacheKey, (current) => mergeConversation(data, current))
        setConnection('실시간 연결됨')
      } catch {
        setConnection('메시지 갱신 오류 · 재연결 필요')
      }
    }
    source.onerror = () => {
      if (!active) return
      setConnection('연결 끊김 · 재연결 중')
      void refetch({ cancelRefetch: false }).then(({ error: err }) => {
        if (active && err instanceof ApiError && [401, 404].includes(err.status)) end()
      })
    }
    source.addEventListener('access-ended', end)
    return () => {
      active = false
      source.removeEventListener('access-ended', end)
      source.close()
    }
  }, [path, qc, refetch])
  if (accessEnded)
    return (
      <p className="alert alert-error" role="alert">
        로그인이 만료되었거나 프로젝트 접근 권한이 해제되었습니다. 다시 로그인하거나 담당자에게 확인하세요.
      </p>
    )
  if (conversation.isPending) return <p role="status">대화와 요청사항을 불러오는 중…</p>
  if (conversation.error && !conversation.data) return <ErrorNotice error={conversation.error} />
  const data = conversation.data
  if (!data) return null
  const chat = data.current
  const requests = data.messages.filter((m) => !m.session_id)
  const inSession = data.messages.filter((m) => m.session_id === chat?.id)
  const send = async (body: string, session_id: string | null) => {
    setError(null)
    const value = await cs<Conversation>('POST', `/projects/${project.id}/messages`, { body, session_id })
    qc.setQueryData<Conversation>(key, (current) => mergeConversation(value, current))
  }
  return (
    <div className="cs-conversation">
      <p className="cs-note">
        평소 메시지는 요청사항으로 남습니다. 상대방이 수락하면 실시간 대화가 열립니다.
      </p>
      <ErrorNotice error={error} />
      <section className="cs-card">
        <div className="cs-section-head">
          <h3>실시간 대화</h3>
          {(chat?.state === 'active' || connection.includes('오류') || connection.includes('끊김')) && (
            <span className="cs-connection" role="status">
              {connection}
            </span>
          )}
        </div>
        {!project.workspace_id && (
          <p className="cs-note">
            아직 클라이언트가 연결되지 않았습니다. 참여자 탭에서 연결 초대를 보내고 수락받으면 양쪽이 함께 대화할 수
            있습니다.
          </p>
        )}
        {!chat && (
          <>
            <p>열린 실시간 대화가 없습니다.</p>
            {data.can_write && !!project.workspace_id && (
              <ActionForm
                title="상대방에게 실시간 대화 요청"
                label="실시간 대화 요청 보내기"
                onSubmit={async (form) => {
                  const result = await cs<Conversation>('POST', `/projects/${project.id}/chat-sessions`, {
                    body: String(form.get('topic') ?? '').trim(),
                  })
                  qc.setQueryData<Conversation>(key, (current) => mergeConversation(result, current))
                }}
              >
                <Area label="대화 주제·가능한 시간" name="topic" required />
                <p className="field-hint">
                  요청은 24시간 후 만료됩니다. 상대방이 수락하기 전에는 채팅을 보낼 수 없습니다.
                </p>
              </ActionForm>
            )}
          </>
        )}
        {chat?.state === 'pending' && (
          <div className="cs-chat-invitation">
            <span className="cs-state">수락 대기</span>
            <h4>{chat.requester_name} 님이 실시간 대화를 요청했습니다</h4>
            <p className="cs-pre">{chat.topic}</p>
            <p className="field-hint">
              {chat.expires_at && `${new Date(chat.expires_at).toLocaleString('ko-KR')}까지 수락 가능`}
            </p>
            {data.can_write && (
              <div className="cs-actions">
                {chat.can_respond ? (
                  <>
                    <ActionForm
                      title="대화 요청 수락"
                      label="수락하고 채팅 시작"
                      onSubmit={() =>
                        cs('POST', `/projects/${project.id}/chat-sessions/${chat.id}`, { action: 'accept' })
                      }
                    >
                      {null}
                    </ActionForm>
                    <ActionForm
                      title="대화 요청 거절"
                      label="이번 요청 거절"
                      onSubmit={() =>
                        cs('POST', `/projects/${project.id}/chat-sessions/${chat.id}`, { action: 'decline' })
                      }
                    >
                      {null}
                    </ActionForm>
                  </>
                ) : (
                  <ActionForm
                    title="대화 요청 취소"
                    label="요청 취소"
                    onSubmit={() => cs('POST', `/projects/${project.id}/chat-sessions/${chat.id}`, { action: 'close' })}
                  >
                    {null}
                  </ActionForm>
                )}
              </div>
            )}
          </div>
        )}
        {chat?.state === 'active' && (
          <>
            <div className="cs-chat-banner">
              <span className="cs-state cs-state-approved">실시간 대화 중</span>
              <strong>{chat.topic}</strong>
              {chat.expires_at && <small>{new Date(chat.expires_at).toLocaleTimeString('ko-KR')} 자동 종료</small>}
            </div>
            <MessageList project={project} messages={inSession} live />
            {data.can_write && (
              <ActionForm
                key={`chat-${chatReset}`}
                title="채팅 메시지"
                label="채팅 전송"
                onSubmit={async (form) => {
                  await send(String(form.get('body') ?? '').trim(), chat.id)
                  setChatReset((n) => n + 1)
                }}
              >
                <Area label="채팅 내용" name="body" required />
                <small>Enter는 줄바꿈입니다. 전송 버튼으로 보내세요.</small>
              </ActionForm>
            )}
            {data.can_write && (
              <ActionForm
                title="실시간 대화 종료"
                label="대화 종료"
                onSubmit={() => cs('POST', `/projects/${project.id}/chat-sessions/${chat.id}`, { action: 'close' })}
              >
                <small>종료 후에도 대화 기록은 남습니다.</small>
              </ActionForm>
            )}
          </>
        )}
        <details className="cs-chat-history">
          <summary>
            이전 실시간 대화 기록 ({data.sessions.filter((s) => !['active', 'pending'].includes(s.state)).length})
          </summary>
          {data.sessions
            .filter((s) => !['active', 'pending'].includes(s.state))
            .reverse()
            .map((s) => (
              <section className="cs-quote" key={s.id}>
                <h4>
                  {s.topic} · {CHAT_STATES[s.state]}
                </h4>
                <p>
                  {s.requester_name} 요청 · {new Date(s.created_at).toLocaleString('ko-KR')}
                </p>
                <MessageList project={project} messages={data.messages.filter((m) => m.session_id === s.id)} />
              </section>
            ))}
        </details>
      </section>
      <section className="cs-card">
        <h3>요청사항</h3>
        <p>업무 요청이나 질문을 남길 수 있습니다. 공식 수정 요청은 '납품·검수'에서 보내 주세요.</p>
        <MessageList project={project} messages={requests} />
        {data.can_write && (
          <ActionForm
            key={`request-${requestReset}`}
            title="요청사항 남기기"
            label="요청사항 등록"
            onSubmit={async (form) => {
              await send(String(form.get('body') ?? '').trim(), null)
              setRequestReset((n) => n + 1)
            }}
          >
            <Area label="요청사항·자료 전달 안내" name="body" required />
          </ActionForm>
        )}
      </section>
      {data.can_write && <MaterialUpload projectId={project.id} />}
      <section className="cs-card">
        <h3>제출된 결과물</h3>
        {project.deliveries
          .filter((d) => d.current)
          .flatMap((d) =>
            d.payload.attachments.map((a) => {
              const fileUrl = `/api/v1/client-service/projects/${project.id}/attachments/${a.id}/file`
              return (
                <p key={`${d.id}-${a.id}`}>
                  <AttachmentPhotoLink attachment={a} fileUrl={fileUrl} previewUrl={`${fileUrl}?preview=true`}>
                    {a.url ? (
                      <a href={a.url} target="_blank" rel="noopener noreferrer">{a.title} ↗</a>
                    ) : a.has_file ? (
                      <a href={fileUrl}>{a.title}</a>
                    ) : (
                      a.title
                    )}
                  </AttachmentPhotoLink>
                  <small> · {d.title} v{d.seq}</small>
                </p>
              )
            }),
          )}
        {!project.deliveries.length && <p>아직 전달된 자료가 없습니다. 프리랜서가 제출한 자료만 표시됩니다.</p>}
      </section>
    </div>
  )
}
function MessageList({
  messages,
  live = false,
  project,
}: {
  messages: Message[]
  live?: boolean
  project: ClientProject
}) {
  return (
    <div
      className="cs-message-list"
      role={live ? 'log' : undefined}
      aria-label={live ? '실시간 채팅 기록' : '메시지 기록'}
      aria-live={live ? 'polite' : undefined}
      aria-relevant="additions text"
    >
      {messages.map((m) => {
        const attachment = m.attachment
        const fileUrl = attachment && `/api/v1/client-service/projects/${project.id}/attachments/${attachment.id}/file`
        return (
          <article className={`cs-message cs-message-${m.actor_side}`} key={m.id}>
            <div>
              <strong>{m.actor_name}</strong>
              <span>{m.actor_side === 'client' ? '클라이언트' : '프리랜서'}</span>
              <time dateTime={m.created_at}>{new Date(m.created_at).toLocaleString('ko-KR')}</time>
            </div>
            <p className="cs-pre">{m.body}</p>
            {attachment && fileUrl && (
              <p>
                <AttachmentPhotoLink attachment={attachment} fileUrl={fileUrl} previewUrl={`${fileUrl}?preview=true`}>
                  <a href={fileUrl}>{attachment.title} 자료 다운로드</a>
                </AttachmentPhotoLink>
              </p>
            )}
            {m.task && (
              <p>
                <State value={m.task.status} /> 연결된 작업: {m.task.title} · {m.task.due_date ?? '기한 미정'}
                {project.owner && <Link to={`/projects/${project.id}?tab=kanban&task=${m.task.id}`}> 작업 열기</Link>}
              </p>
            )}
            {project.owner && !m.session_id && !m.task && (
              <details>
                <summary>이 요청을 작업으로 등록</summary>
                <ActionForm
                  title="요청사항을 작업으로 연결"
                  label="작업 등록"
                  onSubmit={(d) =>
                    cs('POST', `/projects/${project.id}/messages/${m.id}/task`, {
                      title: str(d, 'title'),
                      due_date: str(d, 'due_date') || null,
                    })
                  }
                >
                  <Input label="작업 제목" name="title" value={m.body.slice(0, 150)} required />
                  <Input label="합의한 마감일 (선택)" name="due_date" type="date" />
                  <p className="field-hint">
                    작업 등록이 추가 비용이나 계약 변경의 승인을 뜻하지는 않습니다. 등록한 작업의 진행 상태는 상대방도
                    확인합니다.
                  </p>
                </ActionForm>
              </details>
            )}
          </article>
        )
      })}
      {!messages.length && <p className="field-hint">아직 메시지가 없습니다.</p>}
    </div>
  )
}

function MaterialUpload({ projectId }: { projectId: string }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [saved, setSaved] = useState(false)
  const qc = useQueryClient()
  async function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const body = new FormData(form)
    setPending(true)
    setError(null)
    setSaved(false)
    try {
      const response = await fetch(`/api/v1/client-service/projects/${projectId}/materials`, {
        method: 'POST',
        credentials: 'same-origin',
        body,
      })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error?.message ?? '자료를 전달하지 못했습니다.')
      qc.setQueryData<Conversation>(clientServiceKey(`/projects/${projectId}/conversation`), (current) =>
        mergeConversation(data, current),
      )
      await qc.invalidateQueries({ queryKey: ['sharing', 'attachments', projectId] })
      await qc.invalidateQueries({ queryKey: ['client-service'] })
      form.reset()
      setSaved(true)
    } catch (err) {
      setError(err)
    } finally {
      setPending(false)
    }
  }
  return (
    <section className="cs-card">
      <form className="cs-form" aria-label="상대방에게 자료 전달" onSubmit={(e) => void upload(e)}>
        <h3>상대방에게 자료 전달</h3>
        <label className="cs-field">
          <span>전달할 파일 *</span>
          <input name="file" type="file" required className="input" />
        </label>
        <Area label="자료 설명 (선택)" name="note" />
        <p className="field-hint">
          전달한 파일은 요청사항에 기록됩니다. 최종 결과물은 납품·검수에서 제출하세요.
        </p>
        <ErrorNotice error={error} />
        <button className="btn btn-primary" disabled={pending} type="submit">
          {pending ? '전달 중…' : '자료 전달'}
        </button>
        {saved && <p role="status">자료를 전달했습니다. 상대방의 요청사항에도 표시됩니다.</p>}
      </form>
    </section>
  )
}
