import { useEffect, useId, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, ArrowRight, BadgeCheck, BriefcaseBusiness, ChevronDown, Eye, ImageIcon, Plus, UserRound } from 'lucide-react'
import { Link } from 'react-router'

import { ApiError } from '../api/client'
import { useMe, type User } from '../api/auth'
import { actionQueueKey, cs, useCS, type Profile, type Work } from '../api/clientService'
import { usePortfolio, type Portfolio } from '../api/sharing'
import { ErrorNotice } from '../components/ClientServiceUI'
import { NativeSelect } from '../components/ui/native-select'
import { JOB_TYPE_LABELS } from '../lib/format'
import { PROFILE_VAT, ProfilePreview, isProfilePrice, previewPrice } from './ProfilePreview'
import { ProfileWorkEditor, validateExternalWork } from './ProfileWorkEditor'
import './profile-editor.css'

const PHASES = [
  { key: 'intro', label: '소개', title: '소개와 분야', hint: '내가 어떤 일을 하는지 짧게 알려주세요.', icon: UserRound },
  { key: 'services', label: '업무', title: '제공 업무', hint: '고객이 의뢰할 수 있는 업무와 조건을 정리해 주세요.', icon: BriefcaseBusiness },
  { key: 'works', label: '작업', title: '외부 작업', hint: '고객에게 함께 보여주고 싶은 작업을 추가해 보세요.', icon: ImageIcon },
  { key: 'preview', label: '미리보기', title: '고객 화면 미리보기', hint: '', icon: Eye },
] as const
type Phase = typeof PHASES[number]['key']
type EditPhase = Exclude<Phase, 'preview'>
type ServiceDraft = { id: string; name: string; scope: string; price: string; revisions: string; days: string }
type ServiceEdit = { id: string; initial: ServiceDraft | null }
type ProfileDraft = ReturnType<typeof initialDraft>
type Issue = { phase: Phase; field?: string; serviceId?: string; message: string }

const JOBS = Object.entries(JOB_TYPE_LABELS)
const PRICE_TYPES: [string, string][] = [['quote', '견적 협의'], ['fixed', '정액'], ['from', '시작 가격']]

function initialDraft(profile: Partial<Profile>, user: User | undefined) {
  const serviceItems = profile.service_items?.length ? profile.service_items : (profile.services ?? []).map((name) => ({
    name, scope: profile.scope ?? '', price: profile.price, revisions: profile.revisions, days: profile.days,
  }))
  return {
    headline: profile.headline ?? '',
    bio: profile.bio ?? '',
    job_type: profile.job_type || user?.job_type || JOBS[0]?.[0] || 'other',
    price_type: profile.price_type ?? 'quote',
    vat: profile.vat ?? 'excluded',
    exclusions: profile.exclusions ?? '',
    available_from: profile.available_from ?? '',
    originals: profile.originals ?? '별도 협의',
    rights: profile.rights ?? '별도 협의',
    published: profile.published ?? false,
    services: serviceItems.map((item, index): ServiceDraft => ({
      id: `saved-${index}`,
      name: item.name,
      scope: item.scope,
      price: item.price == null ? '' : String(item.price).replace(/\.0+$/, '').replace(/^-0$/, '0'),
      revisions: item.revisions == null ? '' : String(item.revisions),
      days: item.days == null ? '' : String(item.days),
    })),
    portfolio: profile.portfolio ?? [],
  }
}

function validateDraft(draft: ProfileDraft, workDirty: boolean): Issue | undefined {
  const textFields = [
    { phase: 'intro', field: 'headline', label: '한 줄 소개', max: 150, required: true },
    { phase: 'intro', field: 'bio', label: '상세 소개', max: 3000 },
    { phase: 'services', field: 'exclusions', label: '별도 비용', max: 1000 },
    { phase: 'services', field: 'originals', label: '원본 파일 제공 조건', max: 300, required: true },
    { phase: 'services', field: 'rights', label: '사용 권한', max: 500, required: true },
  ] as const
  for (const rule of textFields) {
    const value = draft[rule.field].trim()
    if (('required' in rule && !value) || Array.from(value).length > rule.max) {
      return { phase: rule.phase, field: rule.field, message: `${rule.label} 항목을 ${rule.max.toLocaleString('ko-KR')}자 이내로 입력해 주세요.` }
    }
  }
  if (!draft.services.length) return { phase: 'services', field: 'add-service', message: '제공 업무를 한 개 이상 추가해 주세요.' }
  const names = new Set<string>()
  for (const item of draft.services) {
    const { id: serviceId, name, scope, price, revisions, days } = item
    const issue = (field: keyof Omit<ServiceDraft, 'id'>, message: string): Issue => ({
      phase: 'services', serviceId, field: `${field}-${serviceId}`, message,
    })
    const title = name.trim()
    if (!title || Array.from(title).length > 80 || names.has(title)) return issue('name', '업무 이름은 중복 없이 1자 이상 80자 이내로 입력해 주세요.')
    names.add(title)
    if (!scope.trim() || Array.from(scope.trim()).length > 2000) return issue('scope', `${title}의 포함 수량 및 범위를 2,000자 이내로 입력해 주세요.`)
    if (price.trim() || draft.price_type !== 'quote') {
      if (!isProfilePrice(price)) return issue('price', `${title}의 가격을 0 이상의 원 단위 숫자로 입력해 주세요 (최대 14자리).`)
    }
    if (revisions.trim() && (!/^\d+$/.test(revisions.trim()) || Number(revisions) > 99)) {
      return issue('revisions', `${title}의 포함 수정 횟수를 0~99회 사이로 입력해 주세요.`)
    }
    if (days.trim() && (!/^\d+$/.test(days.trim()) || Number(days) < 1 || Number(days) > 365)) {
      return issue('days', `${title}의 예상 작업일 수를 1~365일 사이로 입력해 주세요.`)
    }
  }
  if (workDirty) return { phase: 'works', message: '편집 중인 작업을 목록에 반영하거나 취소해 주세요.' }
  for (const work of draft.portfolio) {
    try {
      validateExternalWork(work)
    } catch (error) {
      return { phase: 'works', message: `${work.title} · ${(error as Error).message}` }
    }
  }
}

function profileValidationIssue(error: ApiError, services: ServiceDraft[]): Issue | undefined {
  if (error.status !== 422 || !Array.isArray(error.details)) return
  const details = error.details as { loc?: unknown[] }[]
  const message = '입력 내용을 다시 확인해 주세요.'
  for (const detail of details) {
    const [body, field, index, property] = detail.loc ?? []
    if (body !== 'body' || typeof field !== 'string') continue
    if (['headline', 'bio', 'job_type'].includes(field)) return { phase: 'intro', field, message }
    if (field === 'portfolio') return { phase: 'works', message: '외부 작업의 주소와 공개 동의를 다시 확인해 주세요.' }
    if (field === 'service_items' && typeof index === 'number' && typeof property === 'string') {
      const service = services[index]
      if (service) return { phase: 'services', serviceId: service.id, field: `${property}-${service.id}`, message }
    }
    if (['scope', 'price', 'revisions', 'days'].includes(field) && services[0]) {
      return { phase: 'services', serviceId: services[0].id, field: `${field}-${services[0].id}`, message }
    }
    if (['price_type', 'vat', 'exclusions', 'available_from', 'originals', 'rights'].includes(field)) {
      return { phase: 'services', field, message }
    }
  }
}

function PhasePanel({
  step, active, expanded, summary, id, onToggle, onNavigate, children,
}: {
  step: typeof PHASES[number] & { key: EditPhase }
  active: boolean
  expanded: boolean
  summary: string
  id: string
  onToggle: () => void
  onNavigate: (phase: Phase) => void
  children: ReactNode
}) {
  const Icon = step.icon
  const index = PHASES.findIndex(({ key }) => key === step.key)
  const previous = PHASES[index - 1]
  const next = PHASES[index + 1]
  const tile = <span className="profile-tile"><Icon size={17} aria-hidden="true" /></span>
  return (
    <section className="profile-panel" data-current={active} data-expanded={expanded} aria-label={step.title}>
      <h2 className="profile-desktop-heading">
        <button type="button" className="profile-disclosure" aria-expanded={expanded} aria-controls={`${id}-fields`}
          aria-labelledby={`${id}-disclosure-title`} aria-describedby={`${id}-summary`}
          onClick={onToggle}>
          {tile}
          <span className="profile-summary-copy">
            <strong id={`${id}-disclosure-title`}>{step.title}</strong><small id={`${id}-summary`}>{summary}</small>
          </span>
          <ChevronDown className="profile-chevron" size={16} aria-hidden="true" />
        </button>
      </h2>
      <header className="profile-mobile-heading">
        {tile}
        <div><h2 id={`${id}-heading`} tabIndex={-1}>{step.title}</h2><p>{step.hint}</p></div>
      </header>
      <div className="profile-panel-body" id={`${id}-fields`} tabIndex={-1}>{children}</div>
      <div className="profile-phase-nav">
        {previous && <button className="profile-button" type="button" onClick={() => onNavigate(previous.key)}>
          <ArrowLeft size={15} aria-hidden="true" /> 이전
        </button>}
        {next && <button className="profile-button profile-primary" type="button" onClick={() => onNavigate(next.key)}>
          <ArrowRight size={15} aria-hidden="true" /> {next.key === 'preview' ? '미리보기로' : `다음 · ${next.label}`}
        </button>}
      </div>
    </section>
  )
}

export function ProfileEditor() {
  const profile = useCS<Partial<Profile>>('/profile')
  const cards = usePortfolio()
  const me = useMe()

  return (
    <div className="profile-editor">
      <header className="profile-page-heading">
        <h1>공개 프로필</h1>
        <p>어떤 일을 하는지 고객이 한눈에 알 수 있게 소개해 보세요.</p>
      </header>
      <nav className="period-segmented section-subnav" aria-label="포트폴리오·프로필 메뉴">
        <Link to="/portfolio" className="period-tab">검증 포트폴리오</Link>
        <Link to="/client-profile" className="period-tab is-active" aria-current="page">공개 프로필</Link>
      </nav>
      {profile.isPending || me.isPending ? <p role="status">프로필을 불러오는 중…</p>
        : profile.data ? (
          <ProfileDraftEditor
            key={me.data?.id ?? profile.data.id}
            profile={profile.data}
            user={me.data ?? undefined}
            verifiedCards={(cards.isError ? [] : cards.data?.items ?? []).filter((item) =>
              item.status === 'ready' && item.visibility === 'public' && item.share_slug
              && item.assets.filter((asset) => asset.is_photo).length >= 5)}
            cardsPending={cards.isPending}
            cardsError={cards.isError}
            retryCards={() => { void cards.refetch() }}
          />
        ) : (
          <div className="profile-fields">
            <ErrorNotice error={profile.error instanceof ApiError && profile.error.status >= 400 && profile.error.status < 500
              ? profile.error : new Error('공개 프로필을 잠시 불러올 수 없어요.')} />
            <button className="profile-button profile-start" type="button" disabled={profile.isFetching}
              onClick={() => void profile.refetch()}>다시 시도</button>
          </div>
        )}
    </div>
  )
}

function ProfileDraftEditor({
  profile, user, verifiedCards, cardsPending, cardsError, retryCards,
}: {
  profile: Partial<Profile>
  user: User | undefined
  verifiedCards: Portfolio[]
  cardsPending: boolean
  cardsError: boolean
  retryCards: () => void
}) {
  const uid = useId()
  const qc = useQueryClient()
  const [draft, setDraft] = useState(() => initialDraft(profile, user))
  const [phase, setPhase] = useState<Phase>('intro')
  const [expanded, setExpanded] = useState<Record<EditPhase, boolean>>({ intro: true, services: false, works: false })
  const [serviceEdit, setServiceEdit] = useState<ServiceEdit | null>(null)
  const [workDirty, setWorkDirty] = useState(false)
  const [focusTarget, setFocusTarget] = useState<{ id: string } | null>(null)
  const [issue, setIssue] = useState<Issue | null>(null)
  const [requestError, setRequestError] = useState<unknown>(null)
  const [pending, setPending] = useState(false)
  const [saved, setSaved] = useState(false)
  const saving = useRef(false)
  const nextServiceId = useRef(0)
  const fieldId = (name: string) => `${uid}-${name}`

  useEffect(() => {
    if (focusTarget) document.getElementById(focusTarget.id)?.focus()
  }, [focusTarget])

  function update<K extends keyof ProfileDraft>(key: K, value: ProfileDraft[K]) {
    setDraft((current) => ({ ...current, [key]: value }))
    setSaved(false)
    setIssue(null)
    setRequestError(null)
  }

  function navigate(next: Phase) {
    setPhase(next)
    if (next !== 'preview') setExpanded((current) => ({ ...current, [next]: true }))
    setFocusTarget({ id: fieldId(`${next}-heading`) })
  }

  function showIssue(error: Issue) {
    setIssue(error)
    setPhase(error.phase)
    if (error.phase !== 'preview') setExpanded((current) => ({ ...current, [error.phase]: true }))
    const service = draft.services.find((item) => item.id === error.serviceId)
    if (service) setServiceEdit((current) => current?.id === service.id ? current : { id: service.id, initial: service })
    setFocusTarget({ id: fieldId(error.field ?? `${error.phase}-fields`) })
  }

  function addService() {
    const id = `new-${nextServiceId.current++}`
    update('services', [...draft.services, { id, name: '', scope: '', price: '', revisions: '', days: '' }])
    setServiceEdit({ id, initial: null })
    setFocusTarget({ id: fieldId(`name-${id}`) })
  }

  function editService(item: ServiceDraft) {
    setServiceEdit((current) => current?.id === item.id ? current : { id: item.id, initial: item })
    setFocusTarget({ id: fieldId(`name-${item.id}`) })
  }

  function closeService(focus: string) {
    setServiceEdit(null)
    setFocusTarget({ id: fieldId(focus) })
  }

  function cancelService(edit: ServiceEdit) {
    const { id, initial } = edit
    update('services', initial
      ? draft.services.map((item) => item.id === id ? initial : item)
      : draft.services.filter((item) => item.id !== id))
    closeService(initial ? `edit-${id}` : 'add-service')
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (saving.current) return
    setSaved(false)
    setRequestError(null)
    const error = validateDraft(draft, workDirty)
    if (error) { showIssue(error); return }
    const serviceItems = draft.services.map((item) => ({
      name: item.name.trim(),
      scope: item.scope.trim(),
      price: item.price.trim() || null,
      revisions: item.revisions.trim() ? Number(item.revisions) : null,
      days: item.days.trim() ? Number(item.days) : null,
    }))
    const first = serviceItems[0]
    if (!first) return
    saving.current = true
    setPending(true)
    setIssue(null)
    try {
      await cs('PUT', '/profile', {
        published: draft.published,
        headline: draft.headline.trim(),
        bio: draft.bio.trim(),
        job_type: draft.job_type,
        services: serviceItems.map((item) => item.name),
        service_items: serviceItems,
        scope: first.scope,
        price: first.price,
        price_type: draft.price_type,
        vat: draft.vat,
        exclusions: draft.exclusions.trim(),
        revisions: first.revisions,
        days: first.days,
        available_from: draft.available_from || null,
        originals: draft.originals.trim(),
        rights: draft.rights.trim(),
        portfolio: draft.portfolio.map((item) => {
          const work = { ...item }
          delete work.verified
          return work
        }),
      })
      setServiceEdit(null)
      await Promise.all([
        qc.invalidateQueries({ queryKey: actionQueueKey }),
        qc.invalidateQueries({ queryKey: ['client-service'] }),
        qc.invalidateQueries({ queryKey: ['projects'] }),
        qc.invalidateQueries({ queryKey: ['dashboard'] }),
        qc.invalidateQueries({ queryKey: ['sharing'] }),
      ])
      setSaved(true)
    } catch (error) {
      const validationIssue = error instanceof ApiError ? profileValidationIssue(error, draft.services) : undefined
      if (error instanceof ApiError && error.code === 'public_portfolio_required') {
        showIssue({ phase: 'preview', field: 'published', message: error.message })
      } else if (validationIssue) {
        showIssue(validationIssue)
      } else {
        setPhase('preview')
        setRequestError(error instanceof ApiError && (error.status === 0 || error.status >= 500)
          ? new Error('프로필을 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
          : error)
        setFocusTarget({ id: fieldId('save-error') })
      }
    } finally {
      setPending(false)
      saving.current = false
    }
  }

  function fields(name: string) {
    return {
      id: fieldId(name), name, disabled: pending,
      'aria-invalid': issue?.field === name ? true : undefined,
      'aria-describedby': issue?.field === name ? fieldId('issue') : undefined,
    }
  }

  function message(forPhase: Phase) {
    return issue?.phase === forPhase && <p className="field-error" id={fieldId('issue')} role="alert">{issue.message}</p>
  }

  function field(
    name: 'headline' | 'bio' | 'exclusions' | 'available_from' | 'originals' | 'rights',
    label: string,
    options: { multiline?: boolean; required?: boolean; max?: number; type?: 'date'; count?: boolean } = {},
  ) {
    const props = {
      ...fields(name), className: 'input', value: draft[name], required: options.required, maxLength: options.max,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => update(name, event.target.value),
    }
    return (
      <label className="cs-field">
        <span className="profile-field-label">{label}{options.required && ' *'}
          {options.count && <small aria-hidden="true">{Array.from(draft[name]).length} / {options.max}</small>}
        </span>
        {options.multiline ? <textarea {...props} rows={name === 'bio' ? 3 : 2} /> : <input {...props} type={options.type ?? 'text'} />}
      </label>
    )
  }

  function select(name: 'job_type' | 'price_type' | 'vat', label: string, options: [string, string][]) {
    return (
      <label className="cs-field">
        <span>{label}</span>
        <NativeSelect {...fields(name)} value={draft[name]} onChange={(event) => update(name, event.target.value)}>
          {options.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </NativeSelect>
      </label>
    )
  }

  function serviceField(item: ServiceDraft, name: Exclude<keyof ServiceDraft, 'id'>, label: string, required = false) {
    const props = {
      ...fields(`${name}-${item.id}`),
      className: 'input',
      value: item[name],
      required,
      onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
        const value = event.target.value
        update('services', draft.services.map((service) => service.id === item.id ? { ...service, [name]: value } : service))
      },
    }
    return (
      <label className="cs-field">
        <span>{label}{required && ' *'}</span>
        {name === 'scope' ? <textarea {...props} rows={3} maxLength={2000} />
          : <input {...props} inputMode={name === 'name' ? undefined : 'numeric'} maxLength={name === 'name' ? 80 : undefined} />}
      </label>
    )
  }

  const activeService = draft.services.find((item) => item.id === serviceEdit?.id)
  const name = (profile.name || user?.name || '').trim()
  const job = JOB_TYPE_LABELS[draft.job_type as keyof typeof JOB_TYPE_LABELS] ?? ''
  const publicCard = verifiedCards[0]
  const eligibilityLabel = cardsPending ? '공개 조건 확인 중' : cardsError ? '공개 조건을 확인할 수 없어요'
    : publicCard ? '전문가 찾기 공개 조건 충족' : '전문가 찾기 공개 조건 미충족'
  const panel = (step: typeof PHASES[0] | typeof PHASES[1] | typeof PHASES[2], summary: string, children: ReactNode) => (
    <PhasePanel step={step} id={fieldId(step.key)} active={phase === step.key} expanded={expanded[step.key]} summary={summary}
      onToggle={() => setExpanded((current) => ({ ...current, [step.key]: !current[step.key] }))} onNavigate={navigate}>
      {message(step.key)}
      {children}
    </PhasePanel>
  )

  return (
    <div className="profile-editor-content">
      <details className="profile-eligibility">
        <summary>
          <span className="profile-tile"><BadgeCheck size={17} aria-hidden="true" /></span>
          <span className="profile-eligibility-copy" aria-live="polite">
            <strong>{eligibilityLabel}</strong>
            <span>사진 5장 이상을 담은 전체 공개 검증 포트폴리오 카드가 필요해요.</span>
          </span>
          <ChevronDown className="profile-chevron" size={16} aria-hidden="true" />
        </summary>
        <div className="profile-eligibility-body">
          {cardsError && <button className="profile-button" type="button" onClick={retryCards}>공개 조건 다시 확인</button>}
          {publicCard && <span>{publicCard.title} · 사진 {publicCard.assets.filter((asset) => asset.is_photo).length}장 · 전체 공개</span>}
          {!cardsPending && !cardsError && !publicCard && <span>공개 조건을 충족한 카드가 아직 없어요.</span>}
          <Link to="/portfolio">검증 포트폴리오 관리</Link>
        </div>
      </details>

      <nav className="profile-steps" aria-label="프로필 편집 단계">
        {PHASES.map(({ key, label, icon: Icon }) => (
          <button key={key} type="button" aria-current={phase === key ? 'step' : undefined}
            aria-controls={fieldId(key === 'preview' ? 'preview' : `${key}-fields`)} onClick={() => navigate(key)}>
            <Icon size={15} aria-hidden="true" />{label}
          </button>
        ))}
      </nav>

      <div className="profile-layout">
        <div className="profile-panels">
          <p className="profile-column-heading profile-desktop-heading">프로필 편집</p>
          {panel(PHASES[0], draft.headline.trim() || '한 줄 소개와 분야', (
            <div className="profile-fields">
              {field('headline', '한 줄 소개', { required: true, max: 150, count: true })}
              {field('bio', '상세 소개', { multiline: true, max: 3000 })}
              {select('job_type', '분야', JOBS)}
            </div>
          ))}
          {panel(PHASES[1], draft.services.map((item) => item.name.trim()).filter(Boolean).join(' · ') || '가격, 범위와 작업 조건', (
            <div className="profile-fields">
              {draft.services.length > 0 ? (
                <ul className="profile-list">
                  {draft.services.map((item) => (
                    <li key={item.id}>
                      <div>
                        <strong>{item.name.trim() || '새 업무'}</strong>
                        <small>{[
                          previewPrice(draft.price_type, item.price),
                          item.days.trim() && `약 ${item.days}일`,
                          item.revisions.trim() && `수정 ${item.revisions}회`,
                        ].filter(Boolean).join(' · ')}</small>
                      </div>
                      <button type="button" className="profile-button" id={fieldId(`edit-${item.id}`)}
                        aria-label={`${item.name.trim() || '새 업무'} 수정`}
                        aria-expanded={serviceEdit?.id === item.id}
                        aria-controls={serviceEdit?.id === item.id ? fieldId('service-editor') : undefined}
                        disabled={pending} onClick={() => editService(item)}>수정</button>
                    </li>
                  ))}
                </ul>
              ) : <p className="profile-muted">등록한 업무가 없어요. 고객이 의뢰할 수 있는 업무를 추가해 보세요.</p>}
              <button type="button" className="profile-button profile-start" id={fieldId('add-service')}
                onClick={addService} disabled={pending || draft.services.length >= 20}>
                <Plus size={15} aria-hidden="true" /> 업무 추가
              </button>
              {draft.services.length >= 20 && <p className="profile-muted">업무는 최대 20개까지 추가할 수 있어요.</p>}
              {activeService && serviceEdit && (
                <fieldset className="profile-fields profile-item-editor" id={fieldId('service-editor')} key={activeService.id}>
                  <legend className="sr-only">업무 세부 사항</legend>
                  <h3>업무 세부 사항</h3>
                  {serviceField(activeService, 'name', '업무 이름', true)}
                  {serviceField(activeService, 'scope', '포함 수량 및 범위', true)}
                  <div className="profile-field-grid profile-field-grid-three">
                    {serviceField(activeService, 'price', '가격 (원)', draft.price_type !== 'quote')}
                    {serviceField(activeService, 'revisions', '포함 수정 횟수')}
                    {serviceField(activeService, 'days', '예상 작업일 수')}
                  </div>
                  <div className="profile-item-actions">
                    <button className="profile-button" type="button"
                      aria-label={`${activeService.name.trim() || '새 업무'} 삭제`}
                      disabled={pending} onClick={() => {
                        update('services', draft.services.filter((item) => item.id !== activeService.id))
                        closeService('add-service')
                      }}>업무 삭제</button>
                    <div className="profile-edit-buttons">
                      <button className="profile-button" type="button" disabled={pending} onClick={() => cancelService(serviceEdit)}>취소</button>
                      <button className="profile-button profile-primary" type="button" disabled={pending}
                        onClick={() => closeService(`edit-${activeService.id}`)}>수정 반영</button>
                    </div>
                  </div>
                </fieldset>
              )}
              <div className="profile-fields profile-service-terms">
                <div className="profile-field-grid profile-price-options">
                  {select('price_type', '가격 방식', PRICE_TYPES)}
                  {select('vat', '부가세', Object.entries(PROFILE_VAT))}
                </div>
                {field('exclusions', '별도 비용 (선택)', { multiline: true, max: 1000 })}
                {field('available_from', '작업 가능 시작일 (선택)', { type: 'date' })}
                {field('originals', '원본 파일 제공 조건', { required: true, max: 300 })}
                {field('rights', '사용 권한', { multiline: true, required: true, max: 500 })}
              </div>
            </div>
          ))}
          {panel(PHASES[2], draft.portfolio.map((item) => item.title).join(' · ') || '외부에서 완료한 작업', (
            <ProfileWorkEditor portfolio={draft.portfolio} onChange={(items: Work[]) => update('portfolio', items)}
              onDirtyChange={(dirty) => {
                setWorkDirty(dirty)
                if (!dirty && workDirty && issue?.phase === 'works') setIssue(null)
              }}
              locked={pending} addId={fieldId('add-work')} />
          ))}
        </div>

        <aside className="profile-preview" data-current={phase === 'preview'} aria-labelledby={fieldId('preview-heading')} id={fieldId('preview')}>
          <div className="profile-column-heading">
            <h2 id={fieldId('preview-heading')} tabIndex={-1}>고객 화면 미리보기</h2>
            <span className="profile-live">실시간 반영</span>
          </div>
          <ProfilePreview name={name} job={job} headline={draft.headline} bio={draft.bio}
            services={draft.services} priceType={draft.price_type} vat={draft.vat} exclusions={draft.exclusions}
            availableFrom={draft.available_from} originals={draft.originals} rights={draft.rights}
            verifiedCards={verifiedCards} portfolio={draft.portfolio} />
        </aside>

        <form className="profile-save profile-fields" aria-label="공개 프로필 저장" aria-busy={pending}
          data-current={phase === 'preview'} onSubmit={(event) => void save(event)}>
          {message('preview')}
          <label className="checkbox">
            <input {...fields('published')} type="checkbox" checked={draft.published}
              onChange={(event) => update('published', event.target.checked)} />
            검증 포트폴리오와 이 프로필을 전문가 찾기에 공개합니다
          </label>
          {profile.published && !profile.search_visible && publicCard && (
            <p className="profile-muted">공개 상태를 새로 확인하려면 프로필을 다시 저장해 주세요.</p>
          )}
          {Boolean(requestError) && <div id={fieldId('save-error')} tabIndex={-1}><ErrorNotice error={requestError} /></div>}
          {saved && <p role="status">프로필을 저장했어요.</p>}
          <div className="profile-save-actions">
            <button className="profile-button profile-back" type="button" onClick={() => navigate('works')}>
              <ArrowLeft size={15} aria-hidden="true" /> 이전 · 작업
            </button>
            <button className="profile-button profile-primary" type="submit" disabled={pending}>
              {pending ? '저장 중…' : '프로필 저장'}
            </button>
          </div>
          <Link to="/client/experts" className="profile-start">전문가 찾기에서 확인</Link>
        </form>
      </div>
    </div>
  )
}
