import { useId, useRef, useState, type FormEvent } from 'react'
import { Link, useSearchParams } from 'react-router'
import { ArrowUpRight, Grid2X2, List, Search } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { CustomSelect } from '@/components/ui/custom-select'
import { cs, useCS, type Profile, type ProfileService, type Work } from '../api/clientService'
import { usePortfolio } from '../api/sharing'
import { useMe } from '../api/auth'
import {
  ActionForm,
  Area,
  Check,
  ErrorNotice,
  Input,
  Select,
  str,
} from '../components/ClientServiceUI'
import { Badge } from '../components/ui/badge'
import { Button } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { formatExpertPrice, formatFullDate, JOB_TYPE_LABELS } from '../lib/format'
import { cn } from '../lib/utils'
import { ExpertProfileDrawer, type ExpertProfileDrawerProps } from './ExpertProfileDrawer'

const JOBS = Object.entries(JOB_TYPE_LABELS)
const VAT: Record<string, string> = {
  excluded: '부가세 별도',
  included: '부가세 포함',
  not_applicable: '부가세 해당 없음',
}
const SEARCH_FIELDS = ['q', 'job', 'budget', 'due']
const SEARCH_INPUT = 'h-11 min-w-0 w-full rounded-xl border border-[var(--cb-line-2)] bg-[var(--cb-glass-3)] px-3.5 text-[13px] text-[var(--cb-text)] placeholder:text-[var(--cb-faint)] focus-visible:border-[var(--cb-text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--cb-line-2)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--cb-glass-3)]'
type ExpertViewMode = 'work' | 'conditions'

function ExpertCard({
  profile,
  view,
  onOpen,
}: {
  profile: Profile
  view: ExpertViewMode
  onOpen: (trigger: HTMLButtonElement) => void
}) {
  const caseStudy = profile.portfolio.find((work) => work.image_url) ?? profile.portfolio[0]
  const image = caseStudy?.image_url
  const [failedImage, setFailedImage] = useState<string | null>(null)
  const isList = view === 'conditions'
  const job = JOBS.find(([key]) => key === profile.job_type)?.[1] ?? profile.job_type
  const multipleServices = (profile.service_items?.length ?? 0) > 1
  const conditions = [VAT[profile.vat], !multipleServices && profile.days ? `약 ${profile.days}일` : null, multipleServices || profile.revisions == null ? null : `포함 수정 ${profile.revisions}회`]
    .filter((value): value is string => Boolean(value))

  return (
    <Card className="group flex h-full flex-col p-0 max-sm:p-0 motion-safe:transition-shadow motion-safe:duration-200 hover:shadow-[inset_0_0_0_1px_var(--cb-line-2),var(--cb-shadow-pop)]">
      <div className={cn('flex h-full min-w-0 flex-col gap-5 p-5 max-sm:p-4', isList && 'sm:flex-row sm:gap-6')}>
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-start gap-4">
            <div className="min-w-0 flex-1">
              {job && <p className="text-xs font-medium text-[var(--cb-muted)]">{job}</p>}
              <h2 className="mt-1 text-[19px] font-bold leading-snug tracking-[-.035em] text-[var(--cb-text)] [overflow-wrap:anywhere]">
                {profile.headline || profile.name}
              </h2>
              <p className="mt-1 text-[13px] font-medium text-[var(--cb-muted)] [overflow-wrap:anywhere]">{profile.name}</p>
              {profile.services.length > 0 && (
                <p className="mt-2 line-clamp-2 text-xs leading-5 text-[var(--cb-muted)]">{profile.services.join(', ')}</p>
              )}
            </div>
            {image && image !== failedImage && (
              <button
                type="button"
                className="fh-btn-motion h-24 w-24 shrink-0 rounded-2xl bg-[var(--cb-well)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--cb-text)] max-sm:h-20 max-sm:w-20"
                aria-label={`${caseStudy.title} 작업 사례 보기`}
                aria-haspopup="dialog"
                onClick={(event) => onOpen(event.currentTarget)}
              >
                <span className="block h-full w-full overflow-hidden rounded-[inherit]">
                  <img
                    src={image}
                    alt={caseStudy.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-full w-full object-cover motion-safe:transition-transform motion-safe:duration-300 group-hover:scale-[1.06]"
                    onError={() => setFailedImage(image)}
                  />
                </span>
              </button>
            )}
          </div>

          {caseStudy && (
            <div className="mt-5 min-w-0 border-t border-[var(--cb-line)] pt-4">
              <p className="text-xs text-[var(--cb-muted)]">대표 작업</p>
              <p className="mt-1 line-clamp-2 text-sm font-semibold leading-5 text-[var(--cb-text)] [overflow-wrap:anywhere]">{caseStudy.title}</p>
              {caseStudy.contribution && (
                <p className="mt-1 line-clamp-2 text-xs leading-5 text-[var(--cb-muted)] [overflow-wrap:anywhere]">{caseStudy.contribution}</p>
              )}
            </div>
          )}
        </div>

        <div className={cn(
          'mt-auto flex min-w-0 flex-col border-t border-[var(--cb-line)] pt-4',
          isList && 'sm:mt-0 sm:w-[38%] sm:shrink-0 sm:border-l sm:border-t-0 sm:pl-6 sm:pt-0',
        )}>
          <strong className="text-lg font-bold tracking-[-.035em] text-[var(--cb-text)]">{multipleServices ? '업무별 가격 확인' : formatExpertPrice(profile)}</strong>
          <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-[var(--cb-muted)]">
            {conditions.map((condition) => <span key={condition}>{condition}</span>)}
          </div>
          {!multipleServices && profile.scope && <p className="mt-3 line-clamp-2 text-xs leading-5 text-[var(--cb-muted)]">{profile.scope}</p>}
          {profile.available_from && (
            <p className="mt-2 text-xs text-[var(--cb-muted)]">{formatFullDate(profile.available_from)}부터 작업 가능</p>
          )}
          {!!profile.reasons?.length && (
            <div className="mt-2 flex flex-wrap gap-1" aria-label="검색 조건과 일치하는 항목">
              {profile.reasons.map((reason) => <Badge key={reason} tone="neutral">{reason}</Badge>)}
            </div>
          )}
          <Button className="mt-4 w-full justify-between px-4" aria-haspopup="dialog" onClick={(event) => onOpen(event.currentTarget)}>
            프로필·포트폴리오 보기 <ArrowUpRight size={15} aria-hidden="true" />
          </Button>
        </div>
      </div>
    </Card>
  )
}

export function ExpertsView({
  wid,
  workspaceChoices,
  canInquire,
  onCreateWorkspace,
}: {
  wid: string
  workspaceChoices?: ExpertProfileDrawerProps['workspaceChoices']
  canInquire: boolean
  onCreateWorkspace?: (name: string) => Promise<void>
}) {
  const formRef = useRef<HTMLFormElement>(null)
  const keywordId = useId()
  const jobFilterId = useId()
  const profileTrigger = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [params, setParams] = useSearchParams()
  const linkedExpert = params.get('expert') ?? ''
  const [selectedId, setSelectedId] = useState('')
  const [view, setView] = useState<ExpertViewMode>('work')
  const reducedMotion = useReducedMotion()
  const experts = useCS<Profile[]>(`/experts${query}`)
  const selected = experts.data?.find((profile) => profile.id === (selectedId || linkedExpert))
  const me = useMe()

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const params = new URLSearchParams()
    for (const key of SEARCH_FIELDS) {
      const value = str(form, key)
      if (value) params.set(key, value)
    }
    const nextQuery = params.size > 0 ? `?${params}` : ''
    if (nextQuery === query) void experts.refetch()
    else setQuery(nextQuery)
  }

  function resetSearch() {
    formRef.current?.reset()
    setQuery('')
  }

  function closeProfile() {
    setSelectedId('')
    if (linkedExpert) {
      const next = new URLSearchParams(params)
      next.delete('expert')
      setParams(next, { replace: true })
    }
    const trigger = profileTrigger.current
    requestAnimationFrame(() => {
      if (trigger?.isConnected) trigger.focus({ preventScroll: true })
    })
  }

  return (
    <div data-shadcn="" className="grid gap-4 font-sans text-[var(--cb-text)]">
      <p className="text-sm text-[var(--cb-muted)]">비슷한 작업을 해본 사람을 찾고, 맡길 범위를 비교하세요.</p>
      <Card className="overflow-hidden p-0 max-sm:p-0">
        <div role="search">
          <form ref={formRef} onSubmit={submitSearch}>
            <div className="border-b border-[var(--cb-line)] px-5 pb-4 pt-5 max-sm:px-4">
              <label htmlFor={keywordId} className="mb-2 block text-[13px] font-semibold">업무·이름·작업 사례 검색</label>
              <div className="relative">
                <Search size={17} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-[var(--cb-muted)]" aria-hidden="true" />
                <input id={keywordId} name="q" type="search" maxLength={150} className={cn(SEARCH_INPUT, 'h-12 pl-10')} placeholder="예: 카페 브랜드 디자인, 예약 사이트" />
              </div>
            </div>
            <div className="grid gap-3 px-5 py-4 sm:grid-cols-3 max-sm:px-4">
              <div className="grid min-w-0 gap-1.5 text-xs font-semibold">
                <label htmlFor={jobFilterId}>업무 분야</label>
                <CustomSelect id={jobFilterId} name="job" size="sm" triggerClassName="h-11 rounded-xl px-3.5 text-[13px]">
                  <option value="">전체 분야</option>
                  {JOBS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </CustomSelect>
              </div>
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold">
                최대 예산 (원)
                <input name="budget" type="number" min="0" inputMode="numeric" className={cn(SEARCH_INPUT, '[&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none')} placeholder="금액 입력" />
              </label>
              <label className="grid min-w-0 gap-1.5 text-xs font-semibold">
                희망 납품일
                <input name="due" type="date" className={SEARCH_INPUT} />
              </label>
            </div>
            <div className="flex min-h-16 flex-wrap items-center justify-end gap-2 border-t border-[var(--cb-line)] px-5 py-3 max-sm:px-4">
              <AnimatePresence initial={false}>
                {query && (
                  <motion.div initial={reducedMotion ? false : { opacity: 0, x: 6 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 6 }} transition={{ duration: reducedMotion ? 0 : 0.16 }}>
                    <Button variant="ghost" type="button" onClick={resetSearch}>조건 초기화</Button>
                  </motion.div>
                )}
              </AnimatePresence>
              <Button type="submit" variant="primary" className="min-w-32">
                <Search size={15} aria-hidden="true" /> 조건으로 찾기
              </Button>
            </div>
          </form>
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-2.5 py-1">
        <p className="text-sm font-semibold text-[var(--cb-text)]" aria-live="polite">
          {experts.data ? `검색 결과 ${experts.data.length}건` : ''}
        </p>
        <div role="group" aria-label="목록 보기" className="flex flex-wrap items-center gap-1 rounded-full bg-[var(--cb-well)] p-1">
          <Button size="sm" variant={view === 'work' ? 'secondary' : 'ghost'} aria-pressed={view === 'work'} onClick={() => setView('work')}>
            <Grid2X2 size={14} aria-hidden="true" /> 작업 중심
          </Button>
          <Button size="sm" variant={view === 'conditions' ? 'secondary' : 'ghost'} aria-pressed={view === 'conditions'} onClick={() => setView('conditions')}>
            <List size={14} aria-hidden="true" /> 조건 비교
          </Button>
        </div>
      </div>

      {experts.isError && (
        <div className="grid justify-items-start gap-2">
          <p className="field-error" role="alert">전문가를 잠시 불러올 수 없어요.</p>
          <Button variant="secondary" disabled={experts.isFetching} onClick={() => void experts.refetch()}>다시 시도</Button>
        </div>
      )}
      {experts.isPending && <p role="status" className="text-sm text-[var(--cb-muted)]">전문가를 불러오는 중…</p>}
      {!experts.isPending && !experts.error && !experts.data?.length && (
        <Card className="grid justify-items-start gap-2">
          <h2 className="text-base font-semibold">{query ? '조건에 맞는 전문가가 없어요' : '공개된 포트폴리오가 있는 전문가가 아직 없어요'}</h2>
          {query && <Button size="sm" onClick={resetSearch}>검색 조건 초기화</Button>}
        </Card>
      )}
      {Boolean(experts.data?.length) && (
        <motion.div layout={!reducedMotion} className={cn('grid gap-4', view === 'work' && 'sm:grid-cols-2 xl:grid-cols-3')}>
          <AnimatePresence initial={false}>
            {experts.data?.map((profile) => (
              <motion.div key={profile.id} layout={!reducedMotion} className="min-w-0"
                initial={reducedMotion ? false : { opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                whileHover={reducedMotion ? undefined : { y: -2 }}
                transition={{ duration: reducedMotion ? 0 : 0.16 }}>
                <ExpertCard profile={profile} view={view} onOpen={(trigger) => {
                  profileTrigger.current = trigger
                  setSelectedId(profile.id)
                }} />
              </motion.div>
            ))}
          </AnimatePresence>
        </motion.div>
      )}
      {selected && (
        <ExpertProfileDrawer
          key={selected.id}
          startInInquiry={selected.id === linkedExpert}
          profile={selected}
          wid={wid}
          workspaceChoices={workspaceChoices}
          canInquire={canInquire}
          ownProfile={selected.id === me.data?.id}
          onCreateWorkspace={onCreateWorkspace}
          onClose={closeProfile}
        />
      )}
    </div>
  )
}

function parseWorkUrl(value: string) {
  try {
    return new URL(value)
  } catch {
    return null
  }
}

function validateExternalWork(work: Work) {
  const fields = [
    { value: work.title, label: '작업명', max: 100, required: true },
    { value: work.description, label: '작업 설명', max: 2000, required: true },
    { value: work.contribution, label: '맡은 범위', max: 1000, required: true },
    { value: work.client_name, label: '고객 이름', max: 100 },
    { value: work.feedback, label: '고객 피드백', max: 1000 },
  ]
  for (const { value, label, max, required } of fields) {
    if (required && !value) throw new Error(`${label} 항목을 입력해 주세요.`)
    if ([...value].length > max) throw new Error(`${label} 항목은 ${max}자까지 입력할 수 있어요.`)
  }
  for (const { value, label, required } of [
    { value: work.url, label: '작업 주소', required: true },
    { value: work.image_url, label: '이미지 주소', required: false },
  ]) {
    if (!value && !required) continue
    const url = value && parseWorkUrl(value)
    if (!value || !url || !['http:', 'https:'].includes(url.protocol) || value.length > 2083) {
      throw new Error(`${label}를 확인해 주세요. http 또는 https로 시작해야 해요.`)
    }
  }
  if (!work.assets_consent) throw new Error('작업물 공개 권한을 확인해 주세요.')
  if (work.client_name && !work.client_name_consent) throw new Error('고객 이름 공개 동의를 확인해 주세요.')
  if (work.feedback && !work.feedback_consent) throw new Error('피드백 공개 동의를 확인해 주세요.')
}

export function ProfileEditor() {
  const profile = useCS<Profile | Record<string, never>>('/profile')
  const cards = usePortfolio()
  const me = useMe()
  const [works, setWorks] = useState<Work[]>([])
  const [editingWorks, setEditingWorks] = useState(false)
  const [resetKey, setResetKey] = useState(0)
  const [workIndex, setWorkIndex] = useState<number | null>(null)
  const [serviceNames, setServiceNames] = useState<{ id: string; name: string; initial: ProfileService }[] | null>(null)
  const nextServiceId = useRef(0)
  const [serviceInput, setServiceInput] = useState('')
  const [serviceError, setServiceError] = useState('')
  const [editingServiceId, setEditingServiceId] = useState<string | null>(null)
  const [editingServiceName, setEditingServiceName] = useState('')
  if (profile.isPending) return <p role="status">프로필을 불러오는 중…</p>
  if (profile.error) return <ErrorNotice error={profile.error} />
  const p = profile.data as Partial<Profile>
  const services = serviceNames ?? (p.service_items?.length ? p.service_items : (p.services ?? []).map((name) => ({
    name, scope: p.scope ?? '', price: p.price ?? null, revisions: p.revisions ?? null, days: p.days ?? null,
  }))).map((initial, index) => ({ id: `saved-${index}`, name: initial.name, initial }))
  const addService = () => {
    const name = serviceInput.trim()
    if (!name) return
    if (name.length > 80 || services.length >= 20 || services.some((item) => item.name === name)) {
      setServiceError('업무는 중복 없이 80자 이내로 최대 20개까지 추가해 주세요.')
      return
    }
    const id = `new-${nextServiceId.current++}`
    setServiceNames([...services, { id, name, initial: { name, scope: '', price: null, revisions: null, days: null } }])
    setServiceInput('')
    setServiceError('')
  }
  const renameService = (id: string) => {
    const name = editingServiceName.trim()
    if (!name || name.length > 80 || services.some((item) => item.id !== id && item.name === name)) {
      setServiceError('업무 이름은 중복 없이 1자 이상 80자 이내로 입력해 주세요.')
      return
    }
    setServiceNames(services.map((item) => item.id === id ? { ...item, name } : item))
    setEditingServiceId(null)
    setServiceError('')
  }
  const portfolio = editingWorks ? works : (p.portfolio ?? [])
  const work = workIndex === null ? undefined : portfolio[workIndex]
  const hasPublicCard = cards.data?.items.some((item) =>
    item.status === 'ready' && item.visibility === 'public' && item.assets.filter((asset) => asset.is_photo).length >= 5,
  ) ?? false
  return (
    <div className="cs-shell">
      <h1>공개 프로필</h1>
      <nav className="period-segmented section-subnav" aria-label="포트폴리오·프로필 메뉴">
        <Link to="/portfolio" className="period-tab">
          검증 포트폴리오
        </Link>
        <Link to="/client-profile" className="period-tab is-active" aria-current="page">
          공개 프로필
        </Link>
      </nav>
      {!cards.isPending && !hasPublicCard && (
        <p className="alert" role="status">
          전문가 찾기에 나타나려면 사진 파일 5장 이상이 포함된 포트폴리오 카드를 전체 공개해 주세요.{' '}
          <Link to="/portfolio">포트폴리오 카드 만들기</Link>
        </p>
      )}
      {p.published && !p.search_visible && hasPublicCard && (
        <p className="alert" role="status">공개 상태를 새로 확인하려면 프로필을 다시 저장해 주세요.</p>
      )}
      <div className="cs-two-columns">
        <section className="cs-card">
          <ActionForm
            title="전문 업무와 서비스"
            label="프로필 저장"
            onSubmit={(d) => {
              if (serviceInput.trim()) throw new Error('입력 중인 업무를 추가해 주세요.')
              if (editingServiceId) throw new Error('업무 이름 수정을 완료해 주세요.')
              if (!services.length) throw new Error('제공 업무를 한 개 이상 추가해 주세요.')
              const serviceItems = services.map(({ id, name }) => ({
                name,
                scope: str(d, `scope-${id}`),
                price: str(d, `price-${id}`) || null,
                revisions: str(d, `revisions-${id}`) === '' ? null : Number(str(d, `revisions-${id}`)),
                days: str(d, `days-${id}`) === '' ? null : Number(str(d, `days-${id}`)),
              }))
              const firstService = serviceItems[0]
              if (!firstService) throw new Error('제공 업무를 한 개 이상 추가해 주세요.')
              const priceType = str(d, 'price_type')
              for (const item of serviceItems) {
                if (!item.scope || [...item.scope].length > 2000) {
                  throw new Error(`${item.name}의 포함 수량 및 범위를 2,000자 이내로 입력해 주세요.`)
                }
                if (item.price === null && priceType !== 'quote') {
                  throw new Error(`${item.name}의 가격을 입력해 주세요.`)
                }
              }
              return cs('PUT', '/profile', {
                published: d.has('published'),
                headline: str(d, 'headline'),
                bio: str(d, 'bio'),
                job_type: str(d, 'job_type'),
                services: serviceItems.map((item) => item.name),
                service_items: serviceItems,
                scope: firstService.scope,
                price: firstService.price,
                price_type: priceType,
                vat: str(d, 'vat'),
                exclusions: str(d, 'exclusions'),
                revisions: firstService.revisions,
                days: firstService.days,
                available_from: str(d, 'available_from') || null,
                originals: str(d, 'originals'),
                rights: str(d, 'rights'),
                portfolio,
              })
            }}
          >
            <Input
              label="한 줄 소개"
              name="headline"
              value={p.headline}
              required
            />
            <Area label="경력·전문성·협업 방식" name="bio" value={p.bio} />
            <Select
              label="분야"
              name="job_type"
              value={p.job_type ?? me.data?.job_type ?? undefined}
              options={JOBS}
            />
            <div className="cs-field">
              <label htmlFor="profile-service-input">제공 업무 *</label>
              <div className="row">
                <input id="profile-service-input" className="input" value={serviceInput} maxLength={80}
                  onChange={(event) => setServiceInput(event.target.value)}
                  onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); addService() } }}
                  placeholder="업무를 입력한 뒤 추가해 주세요" />
                <button type="button" className="btn btn-secondary" onClick={addService}>추가</button>
              </div>
              {serviceError && <p role="alert" className="field-error">{serviceError}</p>}
              <div className="row" aria-label="추가된 제공 업무">
                {services.map((item) => (
                  <span key={item.id} className="badge badge-gray">
                    {editingServiceId === item.id ? (
                      <>
                        <input className="input" aria-label={`${item.name} 이름 수정`} value={editingServiceName} maxLength={80}
                          onChange={(event) => setEditingServiceName(event.target.value)}
                          onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) { event.preventDefault(); renameService(item.id) } }} />
                        <button type="button" onClick={() => renameService(item.id)}>완료</button>
                        <button type="button" onClick={() => { setEditingServiceId(null); setServiceError('') }}>취소</button>
                      </>
                    ) : (
                      <>
                        {item.name}
                        <button type="button" aria-label={`${item.name} 이름 수정`} onClick={() => { setEditingServiceId(item.id); setEditingServiceName(item.name); setServiceError('') }}>수정</button>
                        <button type="button" aria-label={`${item.name} 삭제`} onClick={() => setServiceNames(services.filter((s) => s.id !== item.id))}>×</button>
                      </>
                    )}
                  </span>
                ))}
              </div>
            </div>
            <h3>업무 세부 사항</h3>
            {services.map((item) => (
              <fieldset key={item.id} className="grid min-w-0 gap-3 rounded-xl border border-[var(--cb-line)] p-4 sm:grid-cols-3">
                <legend className="px-1 font-semibold">{item.name}</legend>
                <div className="min-w-0 sm:col-span-3">
                  <Area label="포함 수량 및 범위" name={`scope-${item.id}`} value={item.initial.scope} required />
                </div>
                <Input label="가격 (원)" name={`price-${item.id}`} type="number" min="0" max="99999999999999" value={item.initial.price ?? ''} />
                <Input label="포함 수정 횟수" name={`revisions-${item.id}`} type="number" min="0" max="99" value={item.initial.revisions ?? ''} />
                <Input label="예상 작업일 수" name={`days-${item.id}`} type="number" min="1" max="365" value={item.initial.days ?? ''} />
              </fieldset>
            ))}
            <Select
              label="가격 방식"
              name="price_type"
              value={p.price_type ?? 'quote'}
              options={[
                ['quote', '견적 협의'],
                ['fixed', '정액'],
                ['from', '시작 가격'],
              ]}
            />
            <Select
              label="부가세"
              name="vat"
              value={p.vat}
              options={Object.entries(VAT)}
            />
            <Area
              label="제외 비용 (제작·인쇄비 등)"
              name="exclusions"
              value={p.exclusions}
            />
            <Input
              label="작업 가능 시작일"
              name="available_from"
              type="date"
              value={p.available_from ?? ''}
            />
            <Input
              label="원본 파일 제공 조건"
              name="originals"
              value={p.originals ?? '별도 협의'}
              required
            />
            <Area
              label="사용 권한"
              name="rights"
              value={p.rights ?? '별도 협의'}
              required
            />
            <Check
              label="검증 포트폴리오와 이 프로필을 전문가 찾기에 공개합니다"
              name="published"
              checked={p.published}
            />
            <p className="field-hint">작업 변경 후 프로필 저장을 눌러 주세요.</p>
          </ActionForm>
        </section>
        <section className="cs-card">
          <h2>외부 작업 포트폴리오</h2>
          {portfolio.map((w, i) => (
            <article className="cs-member" key={i}>
              <h3>{w.title}</h3>
              <p>{w.description}</p>
              <p>본인 담당: {w.contribution}</p>
              <button type="button" className="btn btn-secondary" onClick={() => {
                setWorkIndex(i)
                setResetKey((key) => key + 1)
              }}>
                작업 수정
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={() => {
                  setWorks(portfolio.filter((_, j) => j !== i))
                  setEditingWorks(true)
                  if (workIndex === i) {
                    setWorkIndex(null)
                    setResetKey((key) => key + 1)
                  } else if (workIndex !== null && workIndex > i) {
                    setWorkIndex(workIndex - 1)
                  }
                }}
              >
                프로필에서 제거
              </button>
            </article>
          ))}
          <ActionForm
            key={resetKey}
            title={work ? '작업 수정' : '작업 추가'}
            label={work ? '목록에 수정 반영' : '목록에 추가'}
            successLabel=""
            onSubmit={async (d) => {
              const w: Work = {
                title: str(d, 'title'),
                description: str(d, 'description'),
                contribution: str(d, 'contribution'),
                url: str(d, 'url'),
                image_url: str(d, 'image_url') || null,
                client_name: str(d, 'client_name'),
                feedback: str(d, 'feedback'),
                assets_consent: d.has('assets_consent'),
                client_name_consent: d.has('client_name_consent'),
                feedback_consent: d.has('feedback_consent'),
              }
              validateExternalWork(w)
              if (workIndex === null && portfolio.length >= 20) throw new Error('외부 작업은 최대 20개까지 추가할 수 있어요.')
              setWorks(workIndex === null ? [...portfolio, w] : portfolio.map((item, index) => index === workIndex ? w : item))
              setEditingWorks(true)
              setWorkIndex(null)
              setResetKey((k) => k + 1)
            }}
          >
            <Input label="작업명" name="title" value={work?.title ?? undefined} required />
            <Area label="작업 목적·결과물 설명" name="description" value={work?.description ?? undefined} required />
            <Area label="본인이 맡은 범위" name="contribution" value={work?.contribution ?? undefined} required />
            <Input label="공개 작업 URL" name="url" value={work?.url ?? undefined} type="url" required />
            <Input label="공개 이미지 URL (선택)" name="image_url" value={work?.image_url ?? undefined} type="url" />
            <Input label="고객 이름 (선택)" name="client_name" value={work?.client_name ?? undefined} />
            <Area label="고객 피드백 (선택)" name="feedback" value={work?.feedback ?? undefined} />
            <Check
              label="작업물 공개 권한을 확인했습니다 (필수)"
              name="assets_consent" checked={work?.assets_consent}
            />
            <Check
              label="고객 이름 공개 허락을 받았습니다 (이름 입력 시 필수)"
              name="client_name_consent" checked={work?.client_name_consent}
            />
            <Check
              label="피드백 공개 허락을 받았습니다 (피드백 입력 시 필수)"
              name="feedback_consent" checked={work?.feedback_consent}
            />
            {work && <button type="button" className="btn btn-secondary" onClick={() => {
              setWorkIndex(null)
              setResetKey((key) => key + 1)
            }}>수정 취소</button>}
          </ActionForm>
        </section>
      </div>
      <Link to="/client/experts">전문가 찾기에서 확인</Link>
    </div>
  )
}
