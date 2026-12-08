import { CustomSelect } from '@/components/ui/custom-select'
import { useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Check, Copy, ExternalLink, Plus } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { CB_EXPO } from '@/components/ui/corbel-charts'

import { messageOf } from '../api/messages'
import { useInfiniteQuery } from '@tanstack/react-query'
import { api } from '../api/client'
import { keys, type ProjectList } from '../api/projects'
import {
  usePortfolio,
  usePortfolioActions,
  usePortfolioDraft,
  type Portfolio,
  type PortfolioDraft,
} from '../api/sharing'
import { Dialog, confirmDiscard } from '../components/Dialog'
import { LoadError, Loading } from '../components/ui'
import { copyTextToClipboard } from '../lib/clipboard'
import { JOB_TYPE_LABELS, formatFullDate } from '../lib/format'
import { showToast } from '../lib/toast'
import { missingPortfolioPublishItems } from '../lib/portfolioReadiness'

const VISIBILITY = { private: '비공개', link: '링크 공유', public: '전체 공개' } as const
const errorText = (e: unknown) => (e ? messageOf(e) : null)
const PORTFOLIO_STEPS = [
  { title: '프로젝트 선택', description: '상단에서 카드에 연결할 프로젝트를 골라요.' },
  { title: '결과물·한마디 연결', description: '프로젝트에 올린 사진과 고객 피드백을 초안에 불러와요.' },
  { title: '공개 프로필 노출', description: '검증된 작업 이력을 공개해 다음 의뢰에 활용해요.' },
]

type AssetRef = Portfolio['assets'][number]

function AssetOptions({
  options, selected, captions, onToggle, onCaptionChange, disabled,
}: {
  options: AssetRef[]
  selected: Set<string>
  captions: Record<string, string>
  onToggle: (id: string) => void
  onCaptionChange: (id: string, caption: string) => void
  disabled: boolean
}) {
  return options.map((asset) => {
    const id = asset.attachment_id
    return (
      <div key={id} className="stack-xs">
        <label className="checkbox">
          <input type="checkbox" checked={selected.has(id)} onChange={() => onToggle(id)} disabled={disabled} />
          <span>{asset.title}{asset.is_photo ? ' · 사진' : ''}</span>
        </label>
        {asset.is_photo && selected.has(id) && (
          <input
            className="input min-h-0! py-1.5! sm:text-sm!"
            aria-label={`${asset.title} 사진 캡션`}
            placeholder="사진 설명(캡션) 입력 (선택)"
            maxLength={300}
            value={captions[id] ?? asset.caption ?? ''}
            onChange={(e) => onCaptionChange(id, e.target.value)}
            disabled={disabled}
          />
        )}
      </div>
    )
  })
}

function selectedCaptions(assets: Set<string>, captions: Record<string, string>) {
  return Object.fromEntries(Object.entries(captions).filter(([id]) => assets.has(id)))
}

/** 초안을 고쳐 카드로 확정한다 */
function DraftDialog({ draft, onClose }: { draft: PortfolioDraft; onClose: () => void }) {
  const actions = usePortfolioActions()
  const saving = useRef(false)
  const [title, setTitle] = useState(draft.title)
  const [description, setDescription] = useState(draft.description ?? '')
  const [assets, setAssets] = useState(() => new Set<string>())
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [quotes, setQuotes] = useState(() => new Set<string>())
  const close = () => {
    if (saving.current) return
    if (confirmDiscard(title !== draft.title || description !== (draft.description ?? '') || assets.size > 0 || quotes.size > 0)) onClose()
  }
  const toggle = (set: Set<string>, id: string, apply: (s: Set<string>) => void) => {
    const next = new Set(set)
    if (!next.delete(id)) next.add(id)
    apply(next)
  }

  const save = () => {
    if (!title.trim() || saving.current) return
    saving.current = true
    actions.create.mutate(
      {
        project_id: draft.project_id,
        title: title.trim(),
        description: description.trim() || null,
        period_start: draft.period_start,
        period_end: draft.period_end,
        asset_ids: [...assets],
        asset_captions: selectedCaptions(assets, captions),
        quotes: draft.quote_candidates
          .filter((q) => quotes.has(q.feedback_id))
          .map((q) => ({ feedback_id: q.feedback_id, quote: q.quote, anonymize: true })),
      },
      { onSuccess: onClose, onSettled: () => { saving.current = false } },
    )
  }

  return (
    <Dialog
      open
      busy={actions.create.isPending}
      onClose={close}
      title="포트폴리오 카드 초안"
      footer={
        <>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" disabled={actions.create.isPending} onClick={close}>
            취소
          </button>
          <button type="button" className="btn btn-primary" disabled={!title.trim() || actions.create.isPending} onClick={save}>
            초안 저장
          </button>
        </>
      }
    >
      <div className="stack-sm">
        {!draft.project_completed && <div className="notice">아직 완료하지 않은 프로젝트예요. 초안은 만들 수 있어요.</div>}
        <label className="field">
          <span className="field-label">제목</span>
          <input className="input" value={title} maxLength={100} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label className="field">
          <span className="field-label">설명</span>
          <textarea className="input" rows={3} value={description} maxLength={2000} onChange={(e) => setDescription(e.target.value)} />
        </label>
        <p className="muted small">
          {JOB_TYPE_LABELS[draft.job_type]} · {draft.period_start ? formatFullDate(draft.period_start) : '시작일 미정'} ~{' '}
          {draft.period_end ? formatFullDate(draft.period_end) : '종료일 미정'}
        </p>
        <fieldset className="stack-sm">
          <legend className="field-label">공개할 결과물 직접 선택</legend>
          <p className="muted small">이전 시안도 포함될 수 있어요. 최종본만 골랐는지 확인해 주세요. 공개할 때는 이 카드에 사진 파일 5장이 필요해요.</p>
          {draft.assets.length === 0 && <p className="muted small">프로젝트에 올린 결과물이 없어요.</p>}
          <AssetOptions
            options={draft.assets}
            selected={assets}
            captions={captions}
            onToggle={(id) => toggle(assets, id, setAssets)}
            onCaptionChange={(id, caption) => setCaptions((previous) => ({ ...previous, [id]: caption }))}
            disabled={actions.create.isPending}
          />
        </fieldset>
        <fieldset className="stack-sm">
          <legend className="field-label">넣을 클라이언트 피드백 (공개 전에 동의 확인이 필요해요)</legend>
          {draft.quote_candidates.length === 0 && <p className="muted small">받은 피드백이 없어요.</p>}
          {draft.quote_candidates.map((q) => (
            <label key={q.feedback_id} className="checkbox">
              <input type="checkbox" checked={quotes.has(q.feedback_id)} onChange={() => toggle(quotes, q.feedback_id, setQuotes)} />
              <span>"{q.quote}"</span>
            </label>
          ))}
        </fieldset>
        {actions.create.isError && (
          <p className="field-error" role="alert">
            {errorText(actions.create.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

function CardEditor({ item, onClose }: { item: Portfolio; onClose: () => void }) {
  const actions = usePortfolioActions()
  const availableAssets = usePortfolioDraft()
  const [prevItem, setPrevItem] = useState(item)
  const [title, setTitle] = useState(item.title)
  const [description, setDescription] = useState(item.description ?? '')
  const [assets, setAssets] = useState(() => new Set(item.assets.map((a) => a.attachment_id)))
  const [captions, setCaptions] = useState<Record<string, string>>({})
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)

  if (prevItem !== item) {
    setPrevItem(item)
    if (title === prevItem.title) setTitle(item.title)
    if (description === (prevItem.description ?? '')) setDescription(item.description ?? '')
    if (assets.size === prevItem.assets.length && [...assets].every((id) => prevItem.assets.some((a) => a.attachment_id === id))) {
      setAssets(new Set(item.assets.map((a) => a.attachment_id)))
    }
  }

  const patch = (
    body: Parameters<typeof actions.update.mutate>[0]['body'],
    message = '설정을 저장했어요.',
    onSaved?: () => void,
  ) => {
    setSavedMsg(null)
    actions.update.mutate(
      { id: item.id, body: { ...body, version: item.version } },
      { onSuccess: () => {
        onSaved?.()
        setSavedMsg(message)
      } },
    )
  }
  const assetOptions = new Map(
    (availableAssets.data?.assets ?? []).map((asset) => [asset.attachment_id, asset]),
  )
  for (const asset of item.assets) assetOptions.set(asset.attachment_id, asset)

  const close = () => {
    const savedAssets = new Set(item.assets.map((a) => a.attachment_id))
    const assetsChanged = assets.size !== savedAssets.size || [...assets].some((id) => !savedAssets.has(id))
    const captionsChanged = item.assets.some((asset) => {
      const edited = captions[asset.attachment_id]
      return edited !== undefined && edited !== (asset.caption ?? '')
    })
    if (confirmDiscard(title !== item.title || description !== (item.description ?? '') || assetsChanged || captionsChanged)) onClose()
  }
  const shareUrl = item.share_slug ? `${window.location.origin}/p/${item.share_slug}` : null
  const photoCount = item.assets.filter((asset) => asset.is_photo).length
  const missingToPublish = missingPortfolioPublishItems({
    title,
    description,
    status: item.status,
    quotesCount: item.quotes.length,
    hasFeedbackConsent: item.feedback_consent_at !== null,
    photoCount,
  })
  const copyShareUrl = async () => {
    if (!shareUrl) return
    const copied = await copyTextToClipboard(shareUrl)
    setCopied(copied)
    if (copied) {
      showToast('공개 포트폴리오 주소를 복사했어요.', { tone: 'info' })
    }
  }

  return (
    <Dialog
      open
      variant="drawer"
      onClose={close}
      title="포트폴리오 카드"
      footer={
        <>
          <button
            type="button"
            className="btn btn-danger-text"
            disabled={actions.remove.isPending}
            onClick={() => (confirmDelete ? actions.remove.mutate(item.id, { onSuccess: onClose }) : setConfirmDelete(true))}
          >
            {confirmDelete ? '정말 삭제할까요?' : '카드 삭제'}
          </button>
          <span className="spacer" />
          <button type="button" className="btn btn-secondary" onClick={close}>
            닫기
          </button>
          <button
            type="button"
            className="btn btn-primary"
            disabled={!title.trim() || actions.update.isPending}
            onClick={() => patch({ title: title.trim(), description: description.trim() || null }, '저장했어요.')}
          >
            제목·설명 저장
          </button>
        </>
      }
    >
      <div className="stack-sm">
        <label className="field">
          <span className="field-label">제목</span>
          <input
            className="input"
            value={title}
            maxLength={100}
            onChange={(e) => {
              setTitle(e.target.value)
              setSavedMsg(null)
            }}
          />
        </label>
        <label className="field">
          <span className="field-label">설명</span>
          <textarea
            className="input"
            rows={3}
            value={description}
            maxLength={2000}
            onChange={(e) => {
              setDescription(e.target.value)
              setSavedMsg(null)
            }}
          />
        </label>

        <div className="pf-drawer-section stack-sm">
          <h3 className="list-subhead" style={{ margin: 0 }}>공개할 결과물</h3>
          <button type="button" className="btn btn-secondary btn-sm" disabled={availableAssets.isPending} onClick={() => availableAssets.mutate(item.project_id)}>
            결과물 선택하기
          </button>
          <AssetOptions
            options={[...assetOptions.values()]}
            selected={assets}
            captions={captions}
            onToggle={(id) => {
              const next = new Set(assets)
              if (!next.delete(id)) next.add(id)
              setAssets(next)
              setSavedMsg(null)
            }}
            onCaptionChange={(id, caption) => {
              setCaptions((previous) => ({ ...previous, [id]: caption }))
              setSavedMsg(null)
            }}
            disabled={actions.update.isPending}
          />
          {availableAssets.isError && <p className="field-error" role="alert">{errorText(availableAssets.error)}</p>}
          <p className="muted small" style={{ margin: 0 }}>공개하려면 이 카드에 업로드한 사진 파일이 최소 5장 필요해요. 현재 {photoCount}장</p>
          <Link to={`/projects/${item.project_id}`} className="btn btn-secondary btn-sm">프로젝트에 사진 올리기</Link>
          {assetOptions.size > 0 && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={actions.update.isPending}
              onClick={() => patch({
                asset_ids: [...assets],
                asset_captions: selectedCaptions(assets, captions),
              }, '결과물을 저장했어요.', () => setCaptions({}))}
            >
              결과물 저장
            </button>
          )}
        </div>

        <div className="pf-drawer-section stack-sm">
          <div className="card-head">
            <h3 className="list-subhead" style={{ margin: 0 }}>공개 및 동의 설정</h3>
            {missingToPublish.length > 0 ? (
              <span className="badge badge-amber badge-wrap" role="status">
                미입력 필수 항목: {missingToPublish.join(', ')}
              </span>
            ) : (
              <span className="badge badge-green">공개 가능</span>
            )}
          </div>
          <label className="checkbox pf-consent-box">
            <input
              type="checkbox"
              checked={item.status === 'ready'}
              disabled={actions.update.isPending}
              onChange={(e) => {
                const checked = e.target.checked
                const trimmedTitle = title.trim()
                const nextDesc = description.trim() || null
                patch({
                  status: checked ? 'ready' : 'draft',
                  ...(checked && trimmedTitle && trimmedTitle !== item.title ? { title: trimmedTitle } : {}),
                  ...(checked && nextDesc !== (item.description ?? null) ? { description: nextDesc } : {}),
                })
              }}
            />
            <span>공개할 준비가 됐어요</span>
          </label>
          <div className="field">
            <label className="field-label" htmlFor="portfolio-visibility">공개 범위</label>
            <CustomSelect
              id="portfolio-visibility"
              aria-label="공개 범위"
              triggerClassName="input"
              value={item.visibility}
              disabled={item.status !== 'ready' || actions.update.isPending}
              onChange={(e) => patch({ visibility: e.target.value as Portfolio['visibility'] })}
            >
              {Object.entries(VISIBILITY).map(([v, l]) => (
                <option key={v} value={v} disabled={v !== 'private' && photoCount < 5}>
                  {l}
                </option>
              ))}
            </CustomSelect>
          </div>
          {shareUrl && item.visibility !== 'private' && photoCount >= 5 && (
            <div className="inline-add pf-share-bar">
              <input className="input mono-num" readOnly value={shareUrl} aria-label="공개 주소" onFocus={(e) => e.currentTarget.select()} />
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => void copyShareUrl()}>
                {copied ? <Check size={14} strokeWidth={2.2} aria-hidden="true" /> : <Copy size={14} strokeWidth={1.9} aria-hidden="true" />}
                <span>{copied ? '복사했어요' : '복사'}</span>
              </button>
              <a className="btn btn-secondary btn-sm" href={shareUrl} target="_blank" rel="noopener noreferrer" aria-label="공개 페이지 새 탭에서 열기">
                <ExternalLink size={14} strokeWidth={1.9} aria-hidden="true" />
              </a>
            </div>
          )}
          <label className="checkbox pf-consent-box">
            <input
              type="checkbox"
              checked={item.show_client_name}
              disabled={actions.update.isPending}
              onChange={(e) => patch({ show_client_name: e.target.checked })}
            />
            <span>클라이언트명 보여 주기 ({item.client_name}). 클라이언트 동의를 받은 경우에만 켜 주세요.</span>
          </label>
          {item.quotes.length > 0 && (
            <label className="checkbox pf-consent-box">
              <input
                type="checkbox"
                checked={item.feedback_consent_at !== null}
                disabled={actions.update.isPending}
                onChange={(e) => patch({ feedback_consent: e.target.checked })}
              />
              <span>피드백 {item.quotes.length}건을 공개해도 된다고 클라이언트에게 동의받았어요 (이름은 익명으로 표시돼요)</span>
            </label>
          )}
          <p className="muted small" style={{ margin: 0 }}>금액과 계약 조건은 공개 페이지에 나오지 않아요.</p>
        </div>
        {savedMsg && !actions.update.isError && (
          <p className="alert alert-success" role="status">
            {savedMsg}
          </p>
        )}
        {(actions.update.isError || actions.remove.isError) && (
          <p className="field-error" role="alert">
            {errorText(actions.update.error ?? actions.remove.error)}
          </p>
        )}
      </div>
    </Dialog>
  )
}

export function PortfolioPage() {
  const reducedMotion = useReducedMotion()
  const [searchParams] = useSearchParams()
  const initialProject = searchParams.get('project') ?? ''
  const portfolio = usePortfolio()
  const projects = useInfiniteQuery({
    queryKey: [...keys.projectList('all'), 'portfolio-picker'],
    initialPageParam: '',
    queryFn: ({ pageParam, signal }) => api<ProjectList>('GET',
      `/projects?limit=100${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`, undefined, { signal },
    ),
    getNextPageParam: (page, _pages, _cursor, cursors) =>
      page.next_cursor && !cursors.includes(page.next_cursor) ? page.next_cursor : undefined,
  })
  const makeDraft = usePortfolioDraft()
  const [draft, setDraft] = useState<PortfolioDraft | null>(null)
  const [editing, setEditing] = useState<string | null>(null)
  const [pick, setPick] = useState(initialProject)
  const projectPicker = useRef<HTMLSelectElement>(null)

  const items = portfolio.data?.items ?? []
  const used = new Set(items.map((i) => i.project_id))
  const candidates = [...new Map(projects.data?.pages.flatMap((page) => page.items.map((p) => [p.id, p]))).values()]
    .filter((p) => !used.has(p.id))
  const editingItem = items.find((i) => i.id === editing)
  const verifiedCount = items.filter((i) => i.feedback_consent_at !== null && i.quotes.length > 0).length
  const publicCount = items.filter((i) => i.visibility !== 'private' && i.status === 'ready' && i.assets.filter((asset) => asset.is_photo).length >= 5).length
  const canMakeDraft = Boolean(pick && projects.data && !makeDraft.isPending)

  function openDraft() {
    if (canMakeDraft) makeDraft.mutate(pick, { onSuccess: setDraft })
  }

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">포트폴리오</h1>
        <div className="head-actions pf-create-bar">
          <CustomSelect
            ref={projectPicker}
            triggerClassName="input"
            value={pick}
            disabled={projects.isPending || !projects.data}
            onChange={(e) => {
              setPick(e.target.value)
              makeDraft.reset()
            }}
            aria-label="카드로 만들 프로젝트"
          >
            <option value="">{projects.isLoadingError ? '프로젝트를 불러오지 못했어요' : '프로젝트 선택'}</option>
            {candidates.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.status === 'completed' ? ' (완료)' : ''}
              </option>
            ))}
          </CustomSelect>
          {projects.hasNextPage && (
            <button type="button" className="btn btn-secondary" disabled={projects.isFetching}
              onClick={() => void projects.fetchNextPage()}>
              {projects.isFetchingNextPage ? '불러오는 중…' : '프로젝트 더 불러오기'}
            </button>
          )}
          <button
            type="button"
            className="btn btn-primary"
            disabled={!canMakeDraft}
            onClick={openDraft}
          >
            <Plus size={15} strokeWidth={2.2} aria-hidden="true" />
            <span>카드 초안 만들기</span>
          </button>
        </div>
      </div>

      <div className="pf-toolbar">
        <nav className="period-segmented section-subnav" aria-label="포트폴리오·프로필 메뉴">
          <Link to="/portfolio" className="period-tab is-active" aria-current="page">
            검증 포트폴리오
          </Link>
          <Link to="/client-profile" className="period-tab">
            공개 프로필
          </Link>
        </nav>
        {!portfolio.isPending && !portfolio.isError && (
          <div className="pf-summary-pills" aria-label="포트폴리오 요약">
            <span className="pf-stat-pill">
              <span>전체 <strong className="mono-num">{items.length}</strong></span>
            </span>
            <span className="pf-stat-pill is-teal">
              <span>고객 확인 <strong className="mono-num">{verifiedCount}</strong></span>
            </span>
            <span className="pf-stat-pill is-cobalt">
              <span>공개 중 <strong className="mono-num">{publicCount}</strong></span>
            </span>
          </div>
        )}
      </div>

      {projects.isError && !portfolio.isError && (
        <LoadError error={projects.error} onRetry={() => void (projects.isFetchNextPageError ? projects.fetchNextPage() : projects.refetch())} />
      )}

      {portfolio.isPending ? (
        <Loading />
      ) : portfolio.isError ? (
        <LoadError
          error={portfolio.error}
          onRetry={() => {
            void portfolio.refetch()
            if (projects.isError) void projects.refetch()
          }}
        />
      ) : items.length === 0 ? (
        <motion.section
          aria-labelledby="portfolio-empty-title"
          className="card rounded-[22px] bg-[var(--cb-glass)] px-4! py-2! shadow-[inset_0_0_0_1px_var(--cb-rim),var(--cb-shadow)]! sm:px-6!"
          initial={reducedMotion ? false : { opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.3, ease: CB_EXPO }}
        >
          <div className="mx-auto grid max-w-4xl gap-6 py-4 sm:py-7">
            <div className="text-center">
              <h2 id="portfolio-empty-title" className="m-0 text-xl font-semibold">
                아직 만든 포트폴리오 카드가 없어요.
              </h2>
              <p className="mb-0 mt-2 text-sm text-[var(--cb-muted)]">
                진행 중인 프로젝트도 카드 초안으로 만들 수 있어요.
              </p>
            </div>
            <ol role="list" className="m-0 grid list-none grid-cols-1 gap-3 p-0 sm:grid-cols-3">
              {PORTFOLIO_STEPS.map((step, index) => (
                <motion.li
                  key={step.title}
                  className="rounded-2xl border border-[var(--cb-line)] bg-[var(--cb-surface-2)] p-4"
                  initial={reducedMotion ? false : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, delay: reducedMotion ? 0 : 0.045 * (index + 1), ease: CB_EXPO }}
                  whileHover={reducedMotion ? undefined : { y: -2, transition: { duration: 0.18, delay: 0, ease: CB_EXPO } }}
                >
                  <p className="m-0 text-xs font-medium text-[var(--cb-muted)]"><span className="mono-num">{index + 1}</span>단계</p>
                  <h3 className="mb-1 mt-2 text-sm font-semibold">{step.title}</h3>
                  <p className="m-0 text-sm leading-relaxed text-[var(--cb-muted)]">{step.description}</p>
                </motion.li>
              ))}
            </ol>
            <div className="flex flex-wrap justify-center gap-2">
              {projects.data && (candidates.length > 0 || pick) && (
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={makeDraft.isPending}
                  onClick={pick ? openDraft : () => projectPicker.current?.focus()}
                >
                  {pick ? '카드 초안 만들기' : '프로젝트 선택'}
                </button>
              )}
              <Link to="/projects" className="btn btn-secondary">프로젝트 보기</Link>
            </div>
          </div>
        </motion.section>
      ) : (
        <div className="project-grid pf-grid">
          {items.map((i) => {
            const clientVerified = i.feedback_consent_at !== null && i.quotes.length > 0
            const photoCount = i.assets.filter((asset) => asset.is_photo).length
            const missing = missingPortfolioPublishItems({
              title: i.title,
              description: i.description ?? '',
              status: i.status,
              quotesCount: i.quotes.length,
              hasFeedbackConsent: i.feedback_consent_at !== null,
              photoCount,
            })
            return (
              <button key={i.id} type="button" className="card project-card pf-card" onClick={() => setEditing(i.id)}>
                <div className="project-card-top">
                  <span className="badge badge-gray">{JOB_TYPE_LABELS[i.job_type]}</span>
                  <span className="row" style={{ gap: 6 }}>
                    <span className={clientVerified ? 'badge badge-green' : 'badge badge-info'}>
                      {clientVerified ? '고객 확인' : '기록 연결'}
                    </span>
                    <span className={i.visibility === 'private' || photoCount < 5 ? 'badge badge-gray' : 'badge badge-green'}>
                      {i.visibility !== 'private' && photoCount < 5 ? '사진 부족으로 비공개' : VISIBILITY[i.visibility]}
                    </span>
                  </span>
                </div>
                <h2 className="project-card-title">{i.title}</h2>
                {i.description?.trim() && <p className="pf-card-desc">{i.description}</p>}
                <div className="pf-card-foot">
                  <span className="muted small">
                    결과물 {i.assets.length}개 · 피드백 {i.quotes.length}건
                  </span>
                  {missing.length > 0 && i.status !== 'archived' && (
                    <span className="badge badge-amber">공개 전 확인 필요</span>
                  )}
                </div>
              </button>
            )
          })}
        </div>
      )}
      {makeDraft.isError && (
        <p className="field-error" role="alert">
          {errorText(makeDraft.error)}
        </p>
      )}
      {draft && <DraftDialog draft={draft} onClose={() => setDraft(null)} />}
      {editingItem && <CardEditor key={editingItem.id} item={editingItem} onClose={() => setEditing(null)} />}
    </>
  )
}
