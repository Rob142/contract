import { useRef, useState } from 'react'
import { Link } from 'react-router'
import { ExternalLink, ZoomIn } from 'lucide-react'

import { cs, uploadInquiryFiles, type Inquiry, type Profile } from '../api/clientService'
import { ActionForm, Area, Input, ReferenceFilesInput, str } from '../components/ClientServiceUI'
import { confirmDiscard, Dialog } from '../components/Dialog'
import { ImageLightbox, isImagePath, type LightboxImage } from '../components/ImageLightbox'
import { Button, buttonVariants } from '../components/ui/button'
import { Card } from '../components/ui/card'
import { formatExpertPrice, formatFullDate, formatWon } from '../lib/format'
import { estimateServices } from '../lib/serviceEstimate'

const VAT: Record<string, string> = {
  excluded: '부가세 별도',
  included: '부가세 포함',
  not_applicable: '부가세 해당 없음',
}

type Section = 'work' | 'scope' | 'inquiry'

export interface ExpertProfileDrawerProps {
  profile: Profile
  startInInquiry?: boolean
  workspaceChoices?: { id: string; name: string; url: string }[]
  wid: string
  canInquire: boolean
  ownProfile: boolean
  onCreateWorkspace?: (name: string) => Promise<void>
  onClose: () => void
}

export function ExpertProfileDrawer({
  profile,
  startInInquiry = false,
  workspaceChoices,
  wid,
  canInquire,
  ownProfile,
  onCreateWorkspace,
  onClose,
}: ExpertProfileDrawerProps) {
  const [section, setSection] = useState<Section>(startInInquiry && canInquire && !ownProfile ? 'inquiry' : 'work')
  const [hasEdits, setHasEdits] = useState(false)
  const [send, setSend] = useState(false)
  const [result, setResult] = useState<'draft' | 'sent' | null>(null)
  const [gallery, setGallery] = useState<{ images: LightboxImage[]; initialIndex: number } | null>(null)
  const [selectedNames, setSelectedNames] = useState<string[]>([])
  const [budget, setBudget] = useState('')
  const inquirySection = useRef<HTMLElement>(null)
  const scopeSection = useRef<HTMLElement>(null)
  const serviceItems = profile.service_items ?? []
  const selectedServices = serviceItems.filter((item) => selectedNames.includes(item.name))
  const estimate = estimateServices(selectedServices, profile.vat)
  const estimateTotal = estimate ? formatWon(estimate.total.toString()) : null
  const completeEstimate = estimate?.unpriced === 0 && profile.price_type === 'fixed'
  const canStartInquiry = canInquire && !ownProfile
  const showInquiry = canStartInquiry && section === 'inquiry'

  function moveTo(next: 'scope' | 'inquiry') {
    setSection(next)
    requestAnimationFrame(() => (next === 'scope' ? scopeSection : inquirySection).current?.focus())
  }

  function toggleService(name: string, checked: boolean) {
    setSelectedNames((names) => checked ? [...names, name] : names.filter((value) => value !== name))
    setHasEdits(true)
  }

  function close() {
    if (confirmDiscard(hasEdits)) onClose()
  }

  function showPhoto(workIndex: number, source: string) {
    const photos = profile.portfolio.flatMap((work, index) => {
      const src = index === workIndex ? source : work.image_url
      return src ? [{ index, src, title: work.title, caption: work.description }] : []
    })
    setGallery({ images: photos, initialIndex: photos.findIndex((photo) => photo.index === workIndex) })
  }

  async function saveInquiry(data: FormData) {
    const sendNow = data.has('send')
    const additionalScope = str(data, 'scope')
    const selectedScope = selectedServices.length ? [
      `선택한 업무: ${selectedServices.map((service) => service.name).join(' · ')}`,
      estimateTotal && !estimate?.unpriced && `예상 합계: ${estimateTotal} (${VAT[profile.vat]}, 최종 견적은 협의)`,
    ].filter(Boolean).join('\n') : ''
    const scope = [selectedScope, additionalScope].filter(Boolean).join('\n\n')
    if (!scope || [...scope].length > 3000) {
      throw new Error('선택한 업무와 추가 요청을 합쳐 3,000자 이내로 작성해 주세요.')
    }
    const created = await cs<Inquiry>('POST', `/workspaces/${wid}/inquiries`, {
      freelancer_id: profile.id,
      title: str(data, 'title'),
      purpose: str(data, 'purpose'),
      scope,
      deliverables: str(data, 'deliverables'),
      budget: str(data, 'budget') || null,
      due_date: str(data, 'due_date') || null,
      references: str(data, 'references'),
      send: false,
    })
    try {
      const files = data.getAll('reference_files').filter((value): value is File => value instanceof File && Boolean(value.name))
      await uploadInquiryFiles(created.id, files)
      if (sendNow) await cs('POST', `/inquiries/${created.id}/send`)
    } catch {
      setResult('draft')
      setHasEdits(false)
      throw new Error('의뢰 초안은 저장됐지만 첨부 또는 전송을 마치지 못했어요. 의뢰·견적에서 다시 확인해 주세요.')
    }
    setResult(sendNow ? 'sent' : 'draft')
    setHasEdits(false)
  }

  const inquiryLabel = send ? '의뢰 보내기' : '의뢰 초안 저장'
  const terms = [
    ...(serviceItems.length
      ? [['부가세', VAT[profile.vat] ?? '별도 확인']]
      : [
        ['예상 비용', [formatExpertPrice(profile), VAT[profile.vat]].filter(Boolean).join(' · ')],
        ['기간·수정', `${profile.days == null ? '기간 협의' : `약 ${profile.days}일`}${profile.revisions == null ? '' : ` · 포함 수정 ${profile.revisions}회`}`],
        ['제공 범위', profile.scope],
      ]),
    ['작업 가능일', profile.available_from ? formatFullDate(profile.available_from) : '일정 협의'],
    ['별도 협의', profile.exclusions || '별도 확인'],
    ['원본 파일', profile.originals],
    ['사용 권한', profile.rights],
  ]
  const estimateSummary = selectedServices.length > 0 && (
    <div aria-live="polite" className="grid gap-2 rounded-xl bg-[var(--cb-well)] p-4 text-sm">
      <p className="font-semibold">{selectedServices.length}개 업무 선택</p>
      {estimate ? (
        <>
          <dl className="grid gap-1.5 tabular-nums">
            <div className="flex justify-between gap-2"><dt>공급가액</dt><dd>{formatWon(estimate.net.toString())}</dd></div>
            <div className="flex justify-between gap-2"><dt>{VAT[profile.vat]}</dt><dd>{formatWon(estimate.tax.toString())}</dd></div>
            <div className="flex justify-between gap-2 border-t border-[var(--cb-line)] pt-2 font-bold">
              <dt>{estimate.unpriced ? '가격이 있는 업무의 예상 합계' : profile.price_type === 'from' ? '예상 시작 금액' : '예상 합계'}</dt>
              <dd>{estimateTotal}</dd>
            </div>
          </dl>
          <p className="text-xs text-[var(--cb-muted)]">
            {estimate.unpriced ? `가격 협의가 필요한 업무 ${estimate.unpriced}개가 있어요.` : '최종 견적은 전문가와 협의해요.'}
          </p>
        </>
      ) : <p className="text-[var(--cb-muted)]">예상 금액은 전문가와 협의해 주세요.</p>}
    </div>
  )

  return (
    <Dialog open onClose={close} title={profile.name} variant="drawer">
      <div data-shadcn="" className="expert-profile-drawer grid content-start gap-5 pb-4 text-[var(--cb-text)]">
        <div className="grid gap-2">
          <h3 className="text-xl leading-tight font-bold tracking-[-0.03em]">{profile.headline}</h3>
          {profile.services.length > 0 && <p className="text-sm text-[var(--cb-muted)]">{profile.services.join(' · ')}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="전문가 상세 보기">
          <Button size="sm" variant={section === 'work' ? 'primary' : 'secondary'} aria-pressed={section === 'work'}
            onClick={() => setSection('work')}>
            대표 작업
          </Button>
          <Button size="sm" variant={section === 'scope' ? 'primary' : 'secondary'} aria-pressed={section === 'scope'}
            onClick={() => setSection('scope')}>
            의뢰 범위·비용
          </Button>
          {canStartInquiry && (
            <Button size="sm" variant={section === 'inquiry' ? 'primary' : 'secondary'} aria-pressed={section === 'inquiry'}
              onClick={() => setSection('inquiry')}>
              의뢰 작성
            </Button>
          )}
        </div>

        {section === 'work' && (
          <section className="grid gap-4">
            {profile.bio && <p className="text-sm leading-relaxed whitespace-pre-wrap text-[var(--cb-muted)]">{profile.bio}</p>}
            <h3 className="text-lg font-bold">대표 작업</h3>
            {profile.portfolio.map((work, index) => {
              const imageUrl = work.image_url
              const photoLink = work.url === imageUrl || isImagePath(work.url)
              return (
                <Card key={`${work.url}:${index}`} className="overflow-hidden p-0 max-sm:p-0">
                  {imageUrl && (
                    <button
                      type="button"
                      className="group relative block w-full cursor-zoom-in overflow-hidden border-0 bg-transparent p-0 focus-visible:outline-offset-[-3px]"
                      aria-label={`${work.title} 사진 확대`}
                      onClick={() => showPhoto(index, imageUrl)}
                    >
                      <img src={imageUrl} alt={work.title} loading="lazy" referrerPolicy="no-referrer"
                        className="aspect-[16/9] w-full object-cover" />
                      <span className="absolute right-3 bottom-3 grid size-8 place-items-center rounded-full bg-black/55 text-white group-hover:bg-black/75">
                        <ZoomIn size={16} aria-hidden="true" />
                      </span>
                    </button>
                  )}
                  <div className="grid gap-2.5 p-4">
                    <h4 className="text-base font-bold">{work.title}</h4>
                    {work.client_name && <p className="text-xs text-[var(--cb-muted)]">고객 · {work.client_name}</p>}
                    <p className="text-sm leading-relaxed whitespace-pre-wrap text-[var(--cb-muted)]">{work.description}</p>
                    <div className="grid gap-1 rounded-xl bg-[var(--cb-surface-2)] px-3.5 py-3">
                      <span className="text-xs font-bold">이 전문가가 맡은 일</span>
                      <p className="text-sm leading-relaxed whitespace-pre-wrap">{work.contribution}</p>
                    </div>
                    {work.feedback && (
                      <blockquote className="border-l-2 border-[var(--cb-line-2)] pl-3 text-sm whitespace-pre-wrap text-[var(--cb-muted)]">
                        {work.feedback}
                      </blockquote>
                    )}
                    {photoLink ? (
                      <Button size="sm" className="justify-self-start" aria-label={`${work.title} 사진 보기`}
                        onClick={() => showPhoto(index, work.url)}>
                        사진 보기 <ZoomIn size={13} aria-hidden="true" />
                      </Button>
                    ) : (
                      <a className={buttonVariants({ variant: 'secondary', size: 'sm', className: 'justify-self-start' })}
                        href={work.url} target="_blank" rel="noopener noreferrer">
                        {work.verified ? '포트폴리오 보기' : '외부 작업 보기'} <ExternalLink size={13} aria-hidden="true" />
                      </a>
                    )}
                  </div>
                </Card>
              )
            })}
            {profile.portfolio.length === 0 && <p className="text-sm text-[var(--cb-muted)]">등록된 포트폴리오가 없어요.</p>}
          </section>
        )}

        {section === 'scope' && (
          <section ref={scopeSection} tabIndex={-1} aria-label="의뢰 범위와 비용" className="grid gap-2">
            <h3 className="text-lg font-bold">의뢰 범위·비용</h3>
            {serviceItems.map((item, index) => (
              <article key={`${item.name}-${index}`} className="min-w-0 rounded-xl border border-[var(--cb-line)] p-4">
                {canStartInquiry && !result ? (
                  <label className="flex cursor-pointer items-start gap-2 font-semibold">
                    <input type="checkbox" className="mt-1 accent-[var(--cb-text)]" checked={selectedNames.includes(item.name)}
                      onChange={(event) => toggleService(item.name, event.target.checked)} />
                    <span className="[overflow-wrap:anywhere]">{item.name}</span>
                  </label>
                ) : <h4 className="font-semibold [overflow-wrap:anywhere]">{item.name}</h4>}
                <p className="mt-2 whitespace-pre-wrap text-sm">{item.scope}</p>
                <p className="mt-2 text-sm text-[var(--cb-muted)]">
                  {item.price == null ? '가격 협의' : `${formatWon(item.price)}${profile.price_type === 'from' ? '부터' : ''}`}
                  {item.revisions == null ? '' : ` · 수정 ${item.revisions}회`}
                  {item.days == null ? '' : ` · 약 ${item.days}일`}
                </p>
              </article>
            ))}
            {estimateSummary}
            <dl className="divide-y divide-[var(--cb-line)]">
              {terms.map(([label, value]) => (
                <div key={label} className="grid grid-cols-[5.25rem_minmax(0,1fr)] gap-2 py-3 text-sm">
                  <dt className="text-[var(--cb-muted)]">{label}</dt>
                  <dd className="leading-relaxed whitespace-pre-wrap">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}

        <section ref={inquirySection} tabIndex={-1} aria-label="의뢰 작성" hidden={!showInquiry}>
          {showInquiry && serviceItems.length > 0 && !result && (
            <div className="mb-4 grid justify-items-start gap-2">
              {selectedServices.length > 0 && (
                <div className="grid w-full gap-2">
                  <p className="text-sm [overflow-wrap:anywhere]">{selectedServices.map((service) => service.name).join(' · ')}</p>
                  {estimateSummary}
                </div>
              )}
              <Button size="sm" onClick={() => moveTo('scope')}>{selectedServices.length ? '선택한 업무 변경' : '공개 업무에서 선택'}</Button>
            </div>
          )}
          {canStartInquiry && wid && (
            <div onChangeCapture={() => { if (!result) setHasEdits(true) }}>
              <ActionForm title="이 전문가에게 의뢰하기" onSubmit={saveInquiry}
                label={inquiryLabel} submitDisabled={result !== null}
                successLabel={result === 'sent' ? '전문가에게 의뢰를 보냈어요.' : '의뢰 초안을 저장했어요.'}>
                <fieldset className="grid gap-3" disabled={result !== null}>
                  <Input label="프로젝트 이름" name="title" required />
                  <Area label="목적·사용처" name="purpose" required />
                  <Area label={selectedServices.length ? '업무에 추가할 요청' : '필요한 업무와 수량'} name="scope" required={!selectedServices.length} />
                  <Area label="받을 결과물·파일·사용 범위" name="deliverables" required />
                  <label className="cs-field">
                    <span>예산 상한 (원)</span>
                    <input className="input" name="budget" type="number" min="0" value={budget} onChange={(event) => setBudget(event.target.value)} />
                  </label>
                  {estimate && completeEstimate && estimate.total <= 99999999999999n && (
                    <Button size="sm" className="justify-self-start" onClick={() => {
                      setBudget(estimate.total.toString())
                      setHasEdits(true)
                    }}>예상 합계를 예산에 넣기</Button>
                  )}
                  <Input label="희망 납품일" name="due_date" type="date" />
                  <Area label="참고 자료·아직 정하지 못한 사항" name="references" />
                  <ReferenceFilesInput />
                  <label className="checkbox">
                    <input type="checkbox" name="send" checked={send} onChange={(event) => setSend(event.target.checked)} />
                    전문가에게 바로 보내기
                  </label>
                </fieldset>
              </ActionForm>
              {result && (
                <Link to={`/client/inquiries?workspace=${encodeURIComponent(wid)}`}
                  className={buttonVariants({ variant: 'secondary', className: 'mt-3' })}>
                  의뢰·견적 보기
                </Link>
              )}
            </div>
          )}
          {showInquiry && !wid && onCreateWorkspace && (
            <div onChangeCapture={() => setHasEdits(true)}>
              <ActionForm title="의뢰할 작업 공간 만들기" label="작업 공간 만들고 계속"
                onSubmit={async (data) => {
                  await onCreateWorkspace(str(data, 'name'))
                  setHasEdits(false)
                }}>
                <p className="text-sm text-[var(--cb-muted)]">보낸 의뢰와 받은 견적을 이 작업 공간에 모아 볼 수 있어요.</p>
                <Input label="작업 공간 이름" name="name" placeholder="예: 다정 로스터리" required />
              </ActionForm>
            </div>
          )}
          {showInquiry && !wid && !onCreateWorkspace && (
            <div className="grid gap-2">
              <p className="text-sm text-[var(--cb-muted)]">
                {workspaceChoices?.length === 0 ? '의뢰를 보낼 수 있는 작업 공간이 없어요.' : '어느 작업 공간에서 의뢰할까요?'}
              </p>
              {workspaceChoices?.map((workspace) => (
                <Link key={workspace.id} to={workspace.url} className={buttonVariants({ variant: 'secondary' })}>
                  {workspace.name}
                </Link>
              ))}
            </div>
          )}
        </section>

        {canStartInquiry && !showInquiry && (
          <Button variant="primary" className="justify-self-start" onClick={() => moveTo('inquiry')}>
            {result ? '작성한 의뢰 보기' : selectedServices.length ? '선택한 업무로 의뢰 작성' : '이 전문가에게 의뢰 작성'}
          </Button>
        )}
        {ownProfile && (
          <Link to="/client-profile" className={buttonVariants({ variant: 'secondary', className: 'justify-self-start' })}>
            내 프로필 수정
          </Link>
        )}
      </div>
      {gallery && <ImageLightbox {...gallery} onClose={() => setGallery(null)} />}
    </Dialog>
  )
}
