// @vitest-environment jsdom
import { notifyManager, QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { MemoryRouter, Route, Routes } from 'react-router'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import type { Profile } from '../api/clientService'
import { sharingKeys, type Attachment, type EvidenceDoc, type PublicPortfolio, type PublicProject } from '../api/sharing'
import { ClientSharePage } from '../pages/ClientSharePage'
import { ExpertProfileDrawer } from '../pages/ExpertProfileDrawer'
import { PublicPortfolioPage } from '../pages/PublicPortfolioPage'
import { SettlementPage } from '../pages/SettlementPage'
import { AttachmentPhotoLink } from './ImageLightbox'
import { AttachmentsCard } from './ProjectSharePanels'

const baseAssetUrl = '/api/v1/public/portfolio/studio/assets'
const externalUrl = 'https://example.com/portfolio'
const secondPhotoUrl = 'https://example.com/photo.JPG?size=large#image'
const portfolio: PublicPortfolio = {
  freelancer_name: '김서연',
  job_type: 'design',
  title: '스튜디오 작업',
  description: null,
  period_start: null,
  period_end: null,
  client_name: null,
  cover_attachment_id: 'first',
  assets: [
    { attachment_id: 'first', title: '첫 사진', url: null, has_file: true, is_photo: true, caption: '종이에 인쇄한 최종 로고' },
    { attachment_id: 'pdf', title: '브랜드 가이드', url: null, has_file: true, is_photo: false },
    { attachment_id: 'site', title: '작업 페이지', url: externalUrl, has_file: false, is_photo: false },
    { attachment_id: 'second', title: '둘째 사진', url: secondPhotoUrl, has_file: false, is_photo: false },
  ],
  quotes: [],
}

const work = {
  description: '브랜드를 새로 설계했습니다.',
  contribution: '로고 디자인',
  client_name: '',
  feedback: '',
  assets_consent: true,
  client_name_consent: false,
  feedback_consent: false,
}
const profile: Profile = {
  id: 'expert',
  name: '김서연',
  headline: '브랜드 디자이너',
  bio: '',
  job_type: 'design',
  services: [],
  scope: '',
  price: null,
  price_type: 'negotiable',
  vat: 'excluded',
  exclusions: '',
  revisions: null,
  days: null,
  available_from: null,
  originals: '',
  rights: '',
  portfolio: [
    { ...work, title: '첫 작업', image_url: baseAssetUrl + '/first/file', url: externalUrl, verified: true },
    { ...work, title: '둘째 작업', image_url: '/thumb.jpg', url: secondPhotoUrl },
    { ...work, title: '링크만 있는 작업', url: 'https://example.com/work' },
  ],
}

const sharedProject: PublicProject = {
  name: '공유 프로젝트',
  job_type: 'design',
  freelancer_name: '김서연',
  progress_pct: 0,
  allow_feedback: false,
  is_archived: false,
  contract: {
    contract_amount: '100000',
    start_date: null,
    due_date: null,
    included_revisions: null,
    shoot_date: null,
  },
  tasks: [],
  deliverables: [{ id: 'photo', title: '납품 사진.png', url: null, has_file: true, memo: '고객에게 공유한 캡션', created_at: '2026-12-01T00:00:00Z' }],
  drafts: [],
  draft_choice: null,
  selection: null,
  revision: { included: 0, used: 0, remaining: 0 },
  revision_requests: [],
  invoices: [],
}

let host: HTMLDivElement
let root: Root

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  notifyManager.setScheduler(queueMicrotask)
  Object.defineProperties(HTMLDialogElement.prototype, {
    showModal: { configurable: true, value(this: HTMLDialogElement) {
      this.open = true
      this.querySelector<HTMLElement>('button')?.focus()
    } },
    close: { configurable: true, value(this: HTMLDialogElement) { this.open = false } },
  })
  host = document.body.appendChild(document.createElement('div'))
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal')
  Reflect.deleteProperty(HTMLDialogElement.prototype, 'close')
  notifyManager.setScheduler((callback) => setTimeout(callback, 0))
  vi.unstubAllGlobals()
})

async function mount(page: ReactNode, entry = '/p/studio', seed?: (client: QueryClient) => void) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: Infinity } } })
  client.setQueryData(['public-portfolio', 'studio'], portfolio)
  client.setQueryData(sharingKeys.public('shared'), sharedProject)
  seed?.(client)
  await act(async () => root.render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <Routes>
          <Route path="/p/:slug" element={page} />
          <Route path="/share/:token" element={page} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  ))
}

const lightbox = () => document.querySelector<HTMLDialogElement>('dialog[open][aria-modal="true"]')
const image = () => lightbox()?.querySelector('img')
const button = (name: string, container: ParentNode = host) => {
  const match = Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find(
    (element) => element.getAttribute('aria-label') === name || element.textContent?.trim() === name,
  )
  expect(match, name).toBeDefined()
  return match!
}
const click = async (element: HTMLElement) => {
  element.focus()
  await act(async () => element.click())
}
const key = (value: string) => act(async () => {
  lightbox()!.dispatchEvent(new KeyboardEvent('keydown', { key: value, bubbles: true, cancelable: true }))
})
const waitForUi = (assertion: () => void) => vi.waitFor(async () => {
  await act(async () => {
    await new Promise(requestAnimationFrame)
  })
  assertion()
}, { interval: 1 })

it('서류·정산은 이름을 바꿔 올린 영수증 사진을 확대하고 PDF는 다운로드한다', async () => {
  const photo: EvidenceDoc = {
    id: 'receipt', project_id: 'project', project_name: '프로젝트', title: '지출 영수증',
    doc_type: 'receipt', url: null, has_file: true, issued_on: null, amount: null,
  }
  vi.stubGlobal('fetch', vi.fn(async (request: string) => {
    if (request.startsWith('/api/v1/settlement/evidence?')) {
      return Response.json([photo, { ...photo, id: 'pdf', title: '영수증.pdf' }])
    }
    if (request === '/api/v1/projects/project/attachments?kind=evidence') {
      return Response.json([{ id: 'receipt', file_name: 'receipt.jpg', memo: '촬영 장소 대여료' }, { id: 'pdf', file_name: 'receipt.pdf' }])
    }
    return Response.json([], { status: 404 })
  }))
  await mount(<SettlementPage />, '/p/studio', (client) => {
    client.setQueryData([...sharingKeys.income, 'months=12'], { months: [] })
    client.setQueryData([...sharingKeys.paymentSchedule, 'all'], [])
  })
  await waitForUi(() => expect(host.querySelector('button[aria-label="지출 영수증 사진 보기"]')).toBeTruthy())
  await click(button('지출 영수증 사진 보기'))
  expect(image()?.getAttribute('src')).toBe('/api/v1/attachments/receipt/file')
  expect(lightbox()?.textContent).toContain('촬영 장소 대여료')
  expect(lightbox()?.querySelector('a[download]')?.getAttribute('href')).toBe('/api/v1/attachments/receipt/file?download=true')
  expect(host.querySelector('a[href="/api/v1/attachments/pdf/file?download=true"]')?.textContent).toContain('영수증.pdf')
})

it('프로젝트 공유 첨부에서 업로드 사진과 외부 사진을 확대하고 문서 링크를 유지한다', async () => {
  const photo: Attachment = {
    id: 'photo', project_id: 'project', task_id: null, invoice_id: null, kind: 'deliverable',
    doc_type: null, title: '최종 시안', url: null, has_file: true, file_name: 'design.webp',
    issued_on: null, amount: null, memo: '납품용 원본', created_at: '2026-12-01T00:00:00Z',
  }
  await mount(<AttachmentsCard projectId="project" tasks={[]} />, '/p/studio', (client) => {
    client.setQueryData([...sharingKeys.attachments('project'), 'all'], [
      photo,
      { ...photo, id: 'external', title: '외부 사진', url: secondPhotoUrl, has_file: false, file_name: null },
      { ...photo, id: 'pdf', title: '문서', url: externalUrl, has_file: false, file_name: null },
    ])
  })
  await click(button('최종 시안 사진 보기'))
  expect(image()?.getAttribute('src')).toBe('/api/v1/attachments/photo/file')
  expect(lightbox()?.textContent).toContain('납품용 원본')
  expect(lightbox()?.querySelector('a[download]')?.getAttribute('href')).toBe('/api/v1/attachments/photo/file?download=true')
  await key('Escape')
  await waitForUi(() => expect(lightbox()).toBeNull())
  await click(button('외부 사진 사진 보기'))
  expect(image()?.getAttribute('src')).toBe(secondPhotoUrl)
  expect(host.querySelector(`a[href="${externalUrl}"]`)?.getAttribute('target')).toBe('_blank')
})

it('공개 포트폴리오의 사진만 모아 보고 방향키와 Esc로 이동하고 닫는다', async () => {
  await mount(<PublicPortfolioPage />)
  expect(button('첫 사진 확대').querySelector('.line-clamp-1')?.textContent).toBe('종이에 인쇄한 최종 로고')
  const opener = button('둘째 사진 확대')
  await click(opener)
  expect(lightbox()?.getAttribute('role')).toBe('dialog')
  const controls = lightbox()!
  expect(controls.querySelectorAll('button[aria-label="이전 사진"]')).toHaveLength(1)
  expect(controls.querySelectorAll('button[aria-label="다음 사진"]')).toHaveLength(1)
  expect(controls.querySelector('button[aria-label="이전 사진"]')?.parentElement?.contains(image() ?? null)).toBe(true)
  expect(controls.querySelector('button[aria-label="다음 사진"]')?.parentElement?.contains(image() ?? null)).toBe(true)
  expect(image()?.getAttribute('src')).toBe(secondPhotoUrl)
  expect(lightbox()?.textContent).toContain('2 / 2')

  await key('ArrowLeft')
  await waitForUi(() => expect(image()?.getAttribute('src')).toBe(baseAssetUrl + '/first/file'))
  expect(lightbox()?.textContent).toContain('1 / 2')
  expect(lightbox()?.textContent).toContain('종이에 인쇄한 최종 로고')
  expect(lightbox()?.querySelector('a[download]')?.getAttribute('href')).toBe(baseAssetUrl + '/first/file')
  await key('ArrowRight')
  await waitForUi(() => expect(image()?.alt).toBe('둘째 사진'))
  expect(lightbox()?.textContent).not.toContain('종이에 인쇄한 최종 로고')
  await key('Escape')
  await waitForUi(() => expect(lightbox()).toBeNull())
  expect(document.activeElement).toBe(opener)

  expect(host.querySelector(`a[href="${externalUrl}"]`)?.getAttribute('target')).toBe('_blank')
  expect(host.querySelector(`a[href="${baseAssetUrl}/pdf/file"]`)?.textContent).toContain('받기')
  expect(host.querySelector(`a[href="${secondPhotoUrl}"]`)).toBeNull()
})

it('전문가 서랍은 대표 사진을 확대하고 원본 사진 링크도 같은 뷰어에서 연다', async () => {
  const onClose = vi.fn()
  await mount(<ExpertProfileDrawer profile={profile} wid="" canInquire={false} ownProfile={false} onClose={onClose} />)
  const opener = button('첫 작업 사진 확대')
  await click(opener)
  expect(image()?.getAttribute('src')).toBe(baseAssetUrl + '/first/file')
  expect(lightbox()?.textContent).toContain(work.description)
  await click(button('다음 사진', lightbox()!))
  await waitForUi(() => expect(image()?.getAttribute('src')).toBe('/thumb.jpg'))
  await key('Escape')
  await waitForUi(() => expect(lightbox()).toBeNull())
  expect(onClose).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(opener)

  await click(button('둘째 작업 사진 보기'))
  expect(image()?.getAttribute('src')).toBe(secondPhotoUrl)
  expect(lightbox()?.textContent).toContain('2 / 2')
  await click(button('닫기', lightbox()!))
  const link = host.querySelector(`a[href="${externalUrl}"]`)
  expect(link?.getAttribute('target')).toBe('_blank')
  expect(link?.textContent).toContain('포트폴리오 보기')
  expect(host.querySelector(`a[href="${secondPhotoUrl}"]`)).toBeNull()
})

it('첨부 이미지는 미리보기 주소로 열고 다운로드 주소를 유지한다', async () => {
  const fileUrl = '/api/v1/client-service/projects/project/attachments/photo/file'
  await mount(
    <>
      <AttachmentPhotoLink attachment={{ title: '시안', has_file: true, content_type: 'image/webp' }}
        fileUrl={fileUrl} previewUrl={`${fileUrl}?preview=true`}>
        <a href={fileUrl}>시안 다운로드</a>
      </AttachmentPhotoLink>
      <AttachmentPhotoLink attachment={{ title: '문서', url: externalUrl, content_type: 'application/pdf' }}
        fileUrl={fileUrl}>
        <a href={externalUrl} target="_blank" rel="noopener noreferrer">문서 열기</a>
      </AttachmentPhotoLink>
    </>,
  )
  const opener = button('시안 사진 보기')
  await click(opener)
  expect(image()?.getAttribute('src')).toBe(`${fileUrl}?preview=true`)
  expect(lightbox()?.querySelector('a[download]')?.getAttribute('href')).toBe(fileUrl)
  expect(lightbox()?.textContent).toContain('1 / 1')
  expect(lightbox()?.querySelectorAll('button')).toHaveLength(1)
  expect(lightbox()?.textContent).toContain('사진을 불러오는 중이에요.')
  await act(async () => image()?.dispatchEvent(new Event('error')))
  expect(lightbox()?.textContent).toContain('사진을 불러오지 못했어요.')
  const dialog = lightbox()!
  await act(async () => {
    dialog.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }))
    dialog.click()
  })
  await waitForUi(() => expect(lightbox()).toBeNull())
  expect(document.activeElement).toBe(opener)
  expect(host.querySelector(`a[href="${externalUrl}"]`)?.getAttribute('target')).toBe('_blank')
})

it('공개 공유의 결과물 사진은 다운로드 주소와 별도의 미리보기 주소를 쓴다', async () => {
  await mount(<ClientSharePage />, '/share/shared')
  const fileUrl = '/api/v1/public/p/shared/attachments/photo/file'
  const opener = button('납품 사진.png 사진 보기')
  expect(opener.querySelector('img')?.getAttribute('src')).toBe(`${fileUrl}?preview=true`)
  await click(opener)
  expect(image()?.getAttribute('src')).toBe(`${fileUrl}?preview=true`)
  expect(lightbox()?.textContent).toContain('고객에게 공유한 캡션')
  expect(lightbox()?.querySelector('a[download]')?.getAttribute('href')).toBe(fileUrl)
})
