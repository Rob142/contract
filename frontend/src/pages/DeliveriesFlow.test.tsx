// @vitest-environment jsdom
import { describe, expect, it, vi, afterEach, beforeEach } from 'vitest'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter, Outlet, Route, Routes } from 'react-router'
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { User } from '../api/auth'
import type { ClientProject } from '../api/clientService'
import type { DraftBoard, PhotoCatalog, SelectionState } from '../api/sharing'
import type { ProjectDetail, Task } from '../api/projects'
import { DraftBoardCard } from '../components/ProjectSharePanels'
import { ProjectDetailPage } from './ProjectDetailPage'

const user = {
  id: 'freelancer',
  name: '담당 프리랜서',
  email: 'f@example.test',
  job_type: 'design',
  preferred_mode: 'freelancer',
} as User

const project: ProjectDetail = {
  id: 'project',
  name: '납품 흐름 프로젝트',
  status: 'active',
  job_type: 'design',
  client: { id: 'client', name: '고객' },
  start_date: null,
  due_date: null,
  contract_amount: '100000',
  total_tasks: 0,
  done_tasks: 0,
  progress_pct: null,
  billed_amount: '0',
  paid_amount: '0',
  outstanding_amount: '0',
  has_contract: false,
  version: '2026-12-13T00:00:00Z',
  payment_terms: [],
  included_revisions: 2,
  revision_policy: 'rounds',
  contract_id: null,
}

const clientProject: ClientProject = {
  id: 'project',
  name: '납품 흐름 프로젝트',
  status: 'active',
  due_date: null,
  owner: true,
  workspace_id: 'workspace',
  workspace_name: '고객 회사',
  open_requests: 0,
  pending_chat: null,
  approver_id: 'client',
  can_manage: false,
  can_write: true,
  can_approve: false,
  can_finance: true,
  contract_amount: '100000',
  freelancer_name: '담당 프리랜서',
  tasks: [],
  deliveries: [],
  revisions: { included: 2, used: 0, remaining: 2 },
  invoices: [],
  extra_quotes: [],
}

/** 시안에 연결할 단계. 시안 보드의 단계 선택에 이 이름이 보여야 한다 */
const stage: Task = {
  id: 'stage-1',
  project_id: 'project',
  depends_on_task_id: null,
  title: '와이어프레임 정리',
  memo: null,
  label: null,
  status: 'doing',
  position: 0,
  due_date: null,
  completed_at: null,
  hours: null,
  hourly_rate: null,
  source: 'manual',
  source_note: null,
  shoot_offset_days: null,
  checklist: [],
  version: '2026-12-13T00:00:00Z',
}

const emptyBoard: DraftBoard = { drafts: [], choice: null, history: [] }
const noPhotoSources: PhotoCatalog = { files: [] }
const emptySelection: SelectionState = { included: 10, current: null, over: 0, history: [] }

/** 납품·검수 탭을 서버 렌더링해 마크업을 돌려준다. 시안 보드는 비어 있는 상태로 둔다 */
function deliveriesPage(jobType: string) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['projects', 'detail', 'project'], { ...project, job_type: jobType })
  qc.setQueryData(['projects', 'tasks', 'project'], [stage])
  qc.setQueryData(['client-service', '/projects/project'], clientProject)
  qc.setQueryData(['sharing', 'attachments', 'project', 'all'], [])
  qc.setQueryData(['sharing', 'drafts', 'project'], emptyBoard)
  qc.setQueryData(['projects', 'selection', 'project'], emptySelection)
  qc.setQueryData(['projects', 'photo-sources', 'project'], noPhotoSources)
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={['/projects/project?tab=deliveries']}>
        <Routes>
          <Route element={<Outlet context={user} />}>
            <Route path="projects/:projectId" element={<ProjectDetailPage />} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** 자료 종류 선택 영역만 잘라 낸다 (페이지의 다른 '시안' 문구와 섞이지 않게) */
function kindTabs(html: string) {
  return html.split('aria-label="자료 종류"')[1]?.split('</div>')[0] ?? ''
}

/** 시안 보드 카드만 잘라 낸다. 다음 카드(검수 요청) 앞까지가 시안 보드다 */
function draftArea(html: string) {
  const start = html.indexOf('시안 보드')
  const end = html.indexOf('aria-label="검수 요청"')
  expect(start, '시안 보드가 화면에 없어요').toBeGreaterThan(-1)
  expect(end, '시안 보드 뒤에 검수 요청이 없어요').toBeGreaterThan(start)
  return html.slice(start, end)
}

function position(html: string, marker: string) {
  const index = html.indexOf(marker)
  expect(index, `${marker}가 화면에 없어요`).toBeGreaterThan(-1)
  return index
}

describe('납품·검수 탭 일하는 순서', () => {
  it('디자인은 시안 보드 → 검수 요청 → 버전 → 자료·파일 순서로 보여 준다', () => {
    const html = deliveriesPage('design')
    const board = position(html, '시안 보드')
    const reviewRequest = position(html, 'aria-label="검수 요청"')
    const versions = position(html, '전달된 결과물이 없습니다')
    const attachments = position(html, '자료·파일')

    expect(board).toBeLessThan(reviewRequest)
    expect(reviewRequest).toBeLessThan(versions)
    expect(versions).toBeLessThan(attachments)
  })

  it('사진은 시안 보드 다음에 사진 셀렉이 온다', () => {
    const html = deliveriesPage('photography')
    expect(position(html, '시안 보드')).toBeLessThan(position(html, '사진 셀렉'))
  })

  it('다른 직군은 시안을 올리기 전에는 시안 보드를 띄우지 않는다', () => {
    const html = deliveriesPage('dev')
    expect(html).not.toContain('시안 보드')
    expect(html).toContain('자료·파일')
  })
})

describe('빈 보드에서 시안 바로 올리기', () => {
  it.each(['design', 'photography'])('%s 프로젝트는 빈 시안 보드에서 바로 올릴 수 있다', (jobType) => {
    const html = deliveriesPage(jobType)
    expect(html).toContain('올린 시안이 없어요.')
    expect(html).toContain('id="draft-title-input"')
    expect(html).toContain('+ 시안 올리기')
  })

  it('시안 보드가 있으면 자료·파일에서는 시안 종류를 빼서 올리는 곳을 하나로 둔다', () => {
    const tabs = kindTabs(deliveriesPage('design'))
    expect(tabs).toContain('>결과물</button>')
    expect(tabs).toContain('>증빙</button>')
    expect(tabs).toContain('>기타</button>')
    expect(tabs).not.toContain('>시안</button>')
  })

  it('시안 보드가 없는 직군은 자료·파일에서 시안을 계속 올릴 수 있다', () => {
    const tabs = kindTabs(deliveriesPage('dev'))
    expect(tabs).toContain('>시안</button>')
  })
})

describe('시안 보드에서 파일·링크·단계·캡션 받기', () => {
  it('시안은 파일과 외부 링크를 모두 받고, 단계와 캡션을 함께 저장한다', () => {
    const area = draftArea(deliveriesPage('design'))
    expect(area).toContain('id="draft-file"')
    expect(area).toContain('또는 https:// 외부 링크 붙여넣기')
    expect(area).toContain('링크 추가')
    expect(area).toContain('id="draft-task-select"')
    expect(area).toContain('와이어프레임 정리')
    expect(area).toContain('파일 설명(캡션)')
    expect(area).toContain('id="draft-memo"')
  })

  it('시안 파일 유형을 좁히지 않아 PSD·AI·ZIP 같은 원래 자료도 올릴 수 있다', () => {
    const area = draftArea(deliveriesPage('design'))
    expect(area).not.toContain('accept=')
  })

  it('파일은 고르는 즉시 올라간다고 알려 준다', () => {
    const area = draftArea(deliveriesPage('design'))
    expect(area).toContain('바로 올라가요')
  })
})

// ---------------------------------------------------------------- 실제 업로드 동작
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  notifyManager.setScheduler(queueMicrotask)
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  vi.unstubAllGlobals()
})

const flush = async () => {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
}

async function mountBoard(page: ReactNode) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  await act(async () => {
    root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>
          <Routes>
            <Route path="*" element={page} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
  })
  await flush()
  await flush()
}

/** 제목·캡션을 입력하거나 파일을 고른다 (React가 input/change 이벤트로 값을 받는다) */
async function typeInto(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  await act(async () => {
    setter?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

async function chooseFile(input: HTMLInputElement, file: File) {
  Object.defineProperty(input, 'files', { configurable: true, value: [file] })
  await act(async () => {
    input.dispatchEvent(new Event('change', { bubbles: true }))
  })
  await flush()
}

describe('시안 파일 업로드', () => {
  it('고르는 즉시 올리고, 실패하면 제목·단계·캡션을 그대로 남긴다', async () => {
    const uploads: FormData[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/projects/project/drafts')) return Response.json(emptyBoard)
        if (url.endsWith('/projects/project/attachments')) return Response.json([])
        if (url.endsWith('/projects/project/attachments/file')) {
          uploads.push(init?.body as FormData)
          return Response.json(
            { error: { code: 'file_type_not_allowed', message: 'this file type is not allowed' } },
            { status: 422 },
          )
        }
        return Response.json([], { status: 404 })
      }),
    )

    await mountBoard(<DraftBoardCard projectId="project" jobType="design" tasks={[stage]} />)

    const title = host.querySelector<HTMLInputElement>('#draft-title-input')!
    const memo = host.querySelector<HTMLInputElement>('#draft-memo')!
    const fileInput = host.querySelector<HTMLInputElement>('#draft-file')!
    await typeInto(title, 'A안 초안')
    await typeInto(memo, '첫 번째 시안')
    await chooseFile(fileInput, new File(['x'], 'draft.psd'))

    expect(uploads).toHaveLength(1)
    const upload = uploads[0]
    expect(upload).toBeDefined()
    expect(upload?.get('kind')).toBe('draft')
    expect(upload?.get('title')).toBe('A안 초안')
    expect(upload?.get('memo')).toBe('첫 번째 시안')
    expect(host.textContent).toContain('올릴 수 없는 파일 형식이에요')
    // 실패해도 입력은 남는다
    expect(host.querySelector<HTMLInputElement>('#draft-title-input')?.value).toBe('A안 초안')
    expect(host.querySelector<HTMLInputElement>('#draft-memo')?.value).toBe('첫 번째 시안')
  })

  it('올라간 뒤에만 입력을 비운다', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/projects/project/drafts')) return Response.json(emptyBoard)
        if (url.endsWith('/projects/project/attachments')) return Response.json([])
        if (url.endsWith('/projects/project/attachments/file')) return Response.json({ id: 'draft-1' }, { status: 201 })
        return Response.json([], { status: 404 })
      }),
    )

    await mountBoard(<DraftBoardCard projectId="project" jobType="design" tasks={[stage]} />)

    const title = host.querySelector<HTMLInputElement>('#draft-title-input')!
    const memo = host.querySelector<HTMLInputElement>('#draft-memo')!
    await typeInto(title, 'B안 초안')
    await typeInto(memo, '두 번째 시안')
    await chooseFile(host.querySelector<HTMLInputElement>('#draft-file')!, new File(['x'], 'draft.pdf'))
    await flush()

    expect(host.querySelector<HTMLInputElement>('#draft-title-input')?.value).toBe('')
    expect(host.querySelector<HTMLInputElement>('#draft-memo')?.value).toBe('')
  })

  it('외부 링크로 시안을 올려도 입력한 캡션을 memo로 함께 보낸다', async () => {
    const links: { url: string; body: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/projects/project/drafts')) return Response.json(emptyBoard)
        if (url.endsWith('/projects/project/attachments')) return Response.json([])
        if (url.endsWith('/projects/project/attachments/link')) {
          links.push({ url, body: JSON.parse(String(init?.body)) })
          return Response.json({ id: 'draft-link' }, { status: 201 })
        }
        return Response.json([], { status: 404 })
      }),
    )

    await mountBoard(<DraftBoardCard projectId="project" jobType="design" tasks={[stage]} />)

    await typeInto(host.querySelector<HTMLInputElement>('#draft-title-input')!, 'C안 링크')
    await typeInto(host.querySelector<HTMLInputElement>('#draft-memo')!, '피그마에서 확인해 주세요')
    await typeInto(host.querySelector<HTMLInputElement>('input[aria-label="링크"]')!, 'https://figma.com/file/abc')
    const addLink = [...host.querySelectorAll('button')].find((element) => element.textContent === '링크 추가')
    await act(async () => addLink?.click())
    await flush()

    expect(links).toHaveLength(1)
    expect(links[0]?.body).toEqual({
      title: 'C안 링크',
      url: 'https://figma.com/file/abc',
      kind: 'draft',
      task_id: null,
      memo: '피그마에서 확인해 주세요',
    })
    expect(host.querySelector<HTMLInputElement>('#draft-memo')?.value).toBe('')
    expect(host.querySelector<HTMLInputElement>('#draft-title-input')?.value).toBe('')
  })
})

// ---------------------------------------------------------------- 시안 삭제·선택 기록
function draftBoardPage(board: DraftBoard) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  qc.setQueryData(['sharing', 'drafts', 'project'], board)
  qc.setQueryData(['sharing', 'attachments', 'project', 'all'], [])
  return renderToStaticMarkup(
    <QueryClientProvider client={qc}>
      <MemoryRouter>
        <DraftBoardCard projectId="project" jobType="design" tasks={[]} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const pinnedDraft = {
  id: 'draft-pinned',
  title: 'A안 블루',
  url: null,
  has_file: true,
  is_image: true,
  task_id: null,
  created_at: '2026-12-13T00:00:00Z',
  pins: [
    {
      id: 'pin-1',
      attachment_id: 'draft-pinned',
      number: 1,
      x: 30,
      y: 40,
      body: '로고를 조금 키워 주세요',
      author_name: '고객',
      revision_request_id: null,
      revision_seq: null,
      resolved_at: null,
      created_at: '2026-12-13T01:00:00Z',
    },
  ],
}

describe('시안 삭제와 선택 기록', () => {
  it('핀 의견이 달린 시안은 삭제 버튼을 숨기고 이유를 알려 준다', () => {
    const html = draftBoardPage({ drafts: [pinnedDraft], choice: null, history: [] })
    expect(html).toContain('고객 핀 의견 1개가 있어 삭제할 수 없어요')
    expect(html).not.toContain('>삭제</button>')
  })

  it('핀이 없는 시안은 그대로 삭제할 수 있다', () => {
    const html = draftBoardPage({ drafts: [{ ...pinnedDraft, pins: [] }], choice: null, history: [] })
    expect(html).toContain('>삭제</button>')
    expect(html).not.toContain('삭제할 수 없어요')
  })

  it('지워진 시안을 골랐던 기록도 제목을 남기고 삭제됨으로 구분한다', () => {
    const html = draftBoardPage({
      drafts: [],
      choice: {
        id: 'choice-1',
        attachment_id: null,
        draft_title: 'A안 블루',
        chooser_name: '고객',
        note: null,
        created_at: '2026-12-13T02:00:00Z',
      },
      history: [
        {
          id: 'choice-2',
          attachment_id: null,
          draft_title: 'B안 그린',
          chooser_name: '고객',
          note: null,
          created_at: '2026-12-12T02:00:00Z',
        },
        {
          id: 'choice-3',
          attachment_id: 'draft-alive',
          draft_title: 'C안 그레이',
          chooser_name: '고객',
          note: null,
          created_at: '2026-12-11T02:00:00Z',
        },
      ],
    })
    expect(html).toContain('선택: A안 블루')
    expect(html).toContain('삭제된 시안')
    expect(html).toContain('시안 파일은 지워졌지만 선택한 제목과 기록은 남아 있어요.')
    expect(html).toContain('B안 그린')
    expect(html).toContain('C안 그레이')
    expect(html.split('삭제됨')).toHaveLength(2)
  })
})
