// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Outlet, Route, Routes, useLocation } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { keys, type ProjectList, type ProjectSummary } from '../api/projects'
import { sharingKeys, type Portfolio, type PortfolioDraft } from '../api/sharing'
import { todayIso } from '../lib/format'
import { PortfolioPage } from './PortfolioPage'
import { ProjectsPage } from './ProjectsPage'

const design: ProjectSummary = {
  id: 'design', name: '브랜드 디자인', job_type: 'design', status: 'active',
  client: { id: 'client', name: '고객사' }, start_date: todayIso(), due_date: null,
  contract_amount: '100000', total_tasks: 0, done_tasks: 0, progress_pct: null,
  billed_amount: '50000', paid_amount: '0', outstanding_amount: '50000',
  has_contract: false, version: '2026-12-01T10:00:00Z',
}
const dev: ProjectSummary = {
  ...design, id: 'dev', name: '웹사이트 개발', job_type: 'dev',
  contract_amount: '200000', billed_amount: '80000', outstanding_amount: '80000',
}

let qc: QueryClient
let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  notifyManager.setScheduler(queueMicrotask)
  qc = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  qc.clear()
  host.remove()
  vi.unstubAllGlobals()
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
})

function SearchValue() {
  return <output aria-label="검색 조건">{useLocation().search}</output>
}

async function render(page: ReactNode, url: string) {
  await act(async () => root.render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[url]}>
        <SearchValue />
        <Routes>
          <Route element={<Outlet context={{ job_type: 'design' }} />}>
            <Route path="*" element={page} />
          </Route>
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

function seedPortfolio(items: ProjectSummary[]) {
  qc.setQueryData(sharingKeys.portfolio, { items: [] })
  qc.setQueryData([...keys.projectList('all'), 'portfolio-picker'], {
    pages: [{ items, next_cursor: null }],
    pageParams: [''],
  })
}

function seedProjects() {
  const completed: ProjectSummary = { ...design, id: 'completed', name: '완료한 디자인', status: 'completed' }
  const counts = { all: 4, active: 3, completed: 1, archived: 0 }
  qc.setQueryData<ProjectList>(keys.projectList('active'), {
    items: [design, dev, { ...dev, id: 'dev-2', name: '앱 개발' }], next_cursor: null, counts,
  })
  qc.setQueryData<ProjectList>(keys.projectList('completed'), {
    items: [completed], next_cursor: null, counts,
  })
}

function jobFilter() {
  const select = host.querySelector<HTMLSelectElement>('select[aria-label="직군 필터"]')
  if (!select) throw new Error('직군 필터가 없어요.')
  return select
}

async function selectJob(value: string) {
  const select = jobFilter()
  await act(async () => {
    select.value = value
    select.dispatchEvent(new Event('change', { bubbles: true }))
  })
}

function kpi(label: string) {
  return [...host.querySelectorAll('h2')].find((title) => title.textContent === label)?.parentElement?.textContent
}

it('포트폴리오가 비어 있으면 안내 카드 안에 세 단계와 프로젝트 목록 링크를 보여준다', async () => {
  seedPortfolio([])
  await render(<PortfolioPage />, '/portfolio')
  const card = host.querySelector('section.card[aria-labelledby="portfolio-empty-title"]')
  expect(card?.querySelector('h2')?.textContent).toBe('아직 만든 포트폴리오 카드가 없어요.')
  expect([...card!.querySelectorAll('ol h3')].map((step) => step.textContent)).toEqual([
    '프로젝트 선택', '결과물·한마디 연결', '공개 프로필 노출',
  ])
  const link = card!.querySelector('a.btn-secondary')
  expect(link?.textContent).toBe('프로젝트 보기')
  expect(link?.getAttribute('href')).toBe('/projects')
  expect(card!.querySelector('button')).toBeNull()
})

it('프로젝트를 키보드로 선택하고 사진 캡션을 만들어 다시 열고 수정한다', async () => {
  seedPortfolio([design])
  const photo = { attachment_id: 'photo', title: '로고 시안', has_file: true, is_photo: true, url: null, caption: '첨부 설명' }
  const pdf = { ...photo, attachment_id: 'pdf', title: '가이드', is_photo: false, caption: null }
  const draft: PortfolioDraft = {
    project_id: design.id, project_completed: false, title: design.name, description: null,
    job_type: design.job_type, period_start: null, period_end: null, assets: [photo, pdf], quote_candidates: [],
  }
  let item: Portfolio = {
    id: 'card', project_id: design.id, title: draft.title, description: null, job_type: draft.job_type,
    period_start: null, period_end: null, status: 'draft', visibility: 'private', show_client_name: false,
    client_name: '고객사', share_slug: null, cover_attachment_id: null, feedback_consent_at: null,
    assets: [], quotes: [], version: '2026-12-01T10:00:00Z',
  }
  const fetchMock = vi.fn<typeof fetch>(async (path, init) => {
    if (path === '/api/v1/projects/design/portfolio-draft') return Response.json(draft)
    if (init?.method === 'POST' || init?.method === 'PATCH') {
      const body = JSON.parse(String(init.body))
      item = {
        ...item,
        assets: draft.assets.filter((asset) => body.asset_ids.includes(asset.attachment_id))
          .map((asset) => ({ ...asset, caption: body.asset_captions[asset.attachment_id] ?? asset.caption })),
      }
      return Response.json(item)
    }
    if (path === '/api/v1/portfolio') return Response.json({ items: [item] })
    throw new Error(`예상하지 않은 요청 ${path}`)
  })
  vi.stubGlobal('fetch', fetchMock)
  const showModal = vi.fn(function (this: HTMLDialogElement) { this.open = true })
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: showModal })
  Object.defineProperty(HTMLDialogElement.prototype, 'close', {
    configurable: true, value(this: HTMLDialogElement) { this.open = false },
  })
  try {
    await render(<PortfolioPage />, '/portfolio')

    const card = host.querySelector('section.card[aria-labelledby="portfolio-empty-title"]')
    const action = () => card?.querySelector('button')
    expect(action()?.textContent).toBe('프로젝트 선택')
    await act(async () => action()?.click())
    const picker = host.querySelector<HTMLButtonElement>('[role="combobox"][aria-label="카드로 만들 프로젝트"]')!
    expect(document.activeElement).toBe(picker)

    for (const key of ['ArrowDown', 'ArrowDown', 'Enter']) {
      await act(async () => picker.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true })))
    }
    expect(action()?.textContent).toBe('카드 초안 만들기')
    await act(async () => action()?.click())
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/projects/design/portfolio-draft', expect.objectContaining({ method: 'POST' }))
    expect(host.querySelector('dialog[open] h2')?.textContent).toBe('포트폴리오 카드 초안')

    const captionInput = () => host.querySelector<HTMLInputElement>('input[aria-label="로고 시안 사진 캡션"]')
    const press = async (label: string) => {
      const button = [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)
      expect(button, label).toBeDefined()
      await act(async () => button!.click())
    }
    const typeCaption = async (value: string) => {
      const field = captionInput()!
      await act(async () => {
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field, value)
        field.dispatchEvent(new Event('input', { bubbles: true }))
      })
    }
    expect(captionInput()).toBeNull()
    await act(async () => host.querySelector<HTMLInputElement>('dialog input[type="checkbox"]')!.click())
    expect(captionInput()?.value).toBe('첨부 설명')
    expect(captionInput()?.maxLength).toBe(300)
    expect(host.querySelector('input[aria-label="가이드 사진 캡션"]')).toBeNull()
    await typeCaption('초안에 저장한 캡션')
    await press('초안 저장')
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/portfolio', expect.objectContaining({
      method: 'POST',
      body: expect.stringContaining('"asset_ids":["photo"],"asset_captions":{"photo":"초안에 저장한 캡션"}'),
    }))
    await act(async () => host.querySelector<HTMLButtonElement>('button.pf-card')!.click())
    expect(captionInput()?.value).toBe('초안에 저장한 캡션')
    await typeCaption('수정한 캡션')
    await press('결과물 저장')
    expect(fetchMock).toHaveBeenCalledWith('/api/v1/portfolio/card', expect.objectContaining({
      method: 'PATCH',
      body: expect.stringContaining('"asset_ids":["photo"],"asset_captions":{"photo":"수정한 캡션"}'),
    }))
    await press('닫기')
    await act(async () => host.querySelector<HTMLButtonElement>('button.pf-card')!.click())
    expect(captionInput()?.value).toBe('수정한 캡션')
  } finally {
    await act(async () => root.render(null))
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
    Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  }
})

it('현재 상태의 직군별 건수를 보여주고 카드, 일정, 계약액과 미수액을 함께 필터링한다', async () => {
  seedProjects()
  await render(<ProjectsPage />, '/projects')
  expect([...jobFilter().options].map((option) => option.textContent)).toEqual([
    '전체 직군 (3)', '디자인 (1)', '개발 (2)',
  ])

  await selectJob('design')
  expect(host.querySelector('output')?.textContent).toBe('?job_type=design')
  expect(host.querySelectorAll('article [role="progressbar"]')).toHaveLength(1)
  expect(host.querySelector('article [role="progressbar"]')?.getAttribute('aria-label')).toBe(`${design.name} 진행률`)
  const timeline = host.querySelector('[aria-labelledby="timeline-title"]')
  expect(timeline?.textContent).toContain(design.name)
  expect(timeline?.textContent).not.toContain(dev.name)
  expect(kpi('현재 목록 계약액')).toContain('100,000원')
  expect(kpi('현재 목록 미수액')).toContain('50,000원')

  await selectJob('all')
  expect(host.querySelector('output')?.textContent).toBe('')
  expect(host.querySelectorAll('article [role="progressbar"]')).toHaveLength(3)
  expect(timeline?.textContent).toContain(dev.name)
  expect(kpi('현재 목록 계약액')).toContain('500,000원')
})

it('직군이 있는 상태에서는 선택을 유지하고 없는 상태에서는 전체 직군으로 돌아온다', async () => {
  seedProjects()
  await render(<ProjectsPage />, '/projects?job_type=design')
  const tab = (label: string) => [...host.querySelectorAll<HTMLButtonElement>('[role="tab"]')]
    .find((item) => item.textContent?.startsWith(label))

  expect(jobFilter().value).toBe('design')
  await act(async () => tab('완료')?.click())
  expect(jobFilter().value).toBe('design')
  expect(host.querySelector('output')?.textContent).toContain('job_type=design')

  await act(async () => tab('진행 중')?.click())
  await selectJob('dev')
  await act(async () => tab('완료')?.click())
  expect(jobFilter().value).toBe('all')
  expect(host.querySelector('output')?.textContent).toBe('?status=completed')
  expect(host.querySelector('article [role="progressbar"]')?.getAttribute('aria-label')).toBe('완료한 디자인 진행률')
})
