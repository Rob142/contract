import { useId, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router'
import { ArrowUpRight, Grid2X2, List, Search } from 'lucide-react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'

import { CustomSelect } from '@/components/ui/custom-select'
import { useCS, type Profile } from '../api/clientService'
import { useMe } from '../api/auth'
import { str } from '../components/ClientServiceUI'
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

export { ProfileEditor } from './ProfileEditor'
