import { useEffect, useRef, useState, type FormEvent } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'motion/react'
import { useNavigate } from 'react-router'

import type { JobType } from '../api/auth'
import { fieldErrorsOf } from '../api/client'
import { messageOf } from '../api/messages'
import {
  useClients,
  useCreateProject,
  useDeleteProject,
  useUpdateProject,
  useTasks,
  type ProjectDetail,
  type ProjectStatus,
} from '../api/projects'
import { AmountField } from './AmountField'
import { CREATION_JOB_TYPE_HINT, CREATION_JOB_TYPE_OPTIONS, DefaultJobTypeCheckbox, useSaveDefaultJobType } from './CreationJobType'
import { ConfirmDialog, Dialog, confirmDiscard } from './Dialog'
import { isValidDateInput, normalizeDateInput } from '../lib/dateInput'
import { SelectField, TextField } from './Field'
import {
  AD_COST_OPTIONS,
  COLLABORATION_OPTIONS,
  MARKETING_TYPE_OPTIONS,
  PERF_OBLIGATION_OPTIONS,
  WRITING_TYPE_OPTIONS,
  deliverablesLabelForJob,
  deliverablesPlaceholderForJob,
  dueLabelForJob,
  usageScopeLabelForJob,
  usageScopePlaceholderForJob,
  type ProjectJobDetailsInput,
} from '../lib/jobProjectMeta'
import { showToast } from '../lib/toast'
import { Button } from './ui/button'

const NEW_CLIENT = '__new__'

const JOB_PICKER_ITEMS: ReadonlyArray<{
  value: JobType
  label: string
  hint: string
}> = [
  { value: 'design', label: '디자인', hint: '시안 · 핀 피드백' },
  { value: 'dev', label: '개발', hint: '테스트 · 인수인계' },
  { value: 'video', label: '영상 제작', hint: '브랜디드 · PPL' },
  { value: 'photography', label: '사진 촬영', hint: '사진 셀렉 · 초과컷' },
  { value: 'marketing', label: '마케팅', hint: '광고비 · KPI' },
  { value: 'writing', label: '원고·콘텐츠', hint: '원고 · 초안 면제' },
  { value: 'education', label: '강의·교육', hint: '의뢰서 · 교안·실시' },
  { value: 'translation', label: '번역·통역', hint: '통역 의뢰 · 연장' },
  { value: 'consulting', label: '컨설팅·기획', hint: '과업 범위 · 회차' },
  { value: 'other', label: '기타 작업', hint: '공통 도구' },
]
const STATUS_OPTIONS = [
  { value: 'active', label: '진행 중' },
  { value: 'completed', label: '완료' },
  { value: 'archived', label: '보관' },
]

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`)
  value.setUTCDate(value.getUTCDate() + days)
  return value.toISOString().slice(0, 10)
}

type FormState = {
  name: string
  clientChoice: string
  newClientName: string
  jobType: JobType | ''
  specialty: '' | 'translation' | 'interpretation'
  contractEffectiveDate: string
  startDate: string
  dueDate: string
  draftDeliveryDate: string
  draftDeliveryExempt: boolean
  paymentExpectedDate: string
  deliverablesSummary: string
  usageScope: string
  // 직군별 세부 조건 (job_details)
  collaborationType: '' | 'branded' | 'ppl'
  pplExposureMinutes: string
  writingType: '' | 'blog_social' | 'article' | 'copywriting' | 'script' | 'other'
  marketingType: '' | 'social' | 'performance' | 'content' | 'brand' | 'seo' | 'influencer' | 'other'
  adIncluded: boolean
  adBudget: string
  adCostResponsibility: '' | 'client' | 'reimbursed' | 'included' | 'unknown'
  marketingKpi: string
  performanceObligation: 'none' | 'required' | 'unknown'
  amount: string
  status: ProjectStatus
  includedRevisions: string
  revisionPolicy: 'unspecified' | 'rounds' | 'per_request'
  // 사진가 전용
  shootDate: string
  includedShots: string
}

const DATE_FIELDS = {
  startDate: 'start_date', dueDate: 'due_date', draftDeliveryDate: 'draft_delivery_date',
  contractEffectiveDate: 'contract_effective_date', paymentExpectedDate: 'payment_expected_date', shootDate: 'shoot_date',
} as const

function normalizeDates(f: FormState): FormState {
  const normalized = { ...f }
  for (const key of Object.keys(DATE_FIELDS) as (keyof typeof DATE_FIELDS)[]) normalized[key] = normalizeDateInput(f[key])
  return normalized
}

function validate(f: FormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!f.name.trim()) errors.name = '프로젝트명을 입력해 주세요.'
  if (!f.jobType) errors.job_type = CREATION_JOB_TYPE_HINT
  if (f.revisionPolicy === 'rounds' && f.includedRevisions === '') errors.included_revisions = '합의한 포함 회차를 입력해 주세요.'
  if (f.clientChoice === NEW_CLIENT && !f.newClientName.trim()) errors.client = '거래처 이름을 입력해 주세요.'
  if (!f.clientChoice) errors.client = '거래처를 선택해 주세요.'
  if (f.amount && (!/^\d+$/.test(f.amount) || f.amount.replace(/^0+/, '').length > 14)) errors.contract_amount = '금액은 14자리 이하의 원 단위 정수로 입력해 주세요.'
  if (f.jobType === 'marketing' && f.adIncluded && f.adBudget && (!/^\d+$/.test(f.adBudget) || f.adBudget.replace(/^0+/, '').length > 14)) errors.ad_budget = '예산은 14자리 이하의 원 단위 정수로 입력해 주세요.'
  if (f.startDate && f.dueDate && f.dueDate < f.startDate) errors.due_date = `${dueLabelForJob(f.jobType)}은 시작일 이후여야 해요.`
  if ((f.jobType === 'video' || f.jobType === 'writing') && !f.draftDeliveryExempt && f.draftDeliveryDate && f.dueDate && f.draftDeliveryDate > f.dueDate) {
    errors.due_date = `${dueLabelForJob(f.jobType)}은 초안 전달일 이후여야 해요.`
  }
  if (f.jobType === 'video' && f.collaborationType === 'ppl' && f.pplExposureMinutes) {
    const minutes = Number(f.pplExposureMinutes)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 2147483647) {
      errors.ppl_exposure_minutes = '1분 이상의 정수로 입력해 주세요.'
    }
  }
  for (const [key, field] of Object.entries(DATE_FIELDS)) {
    if (key === 'shootDate' && f.jobType !== 'photography') continue
    if (key === 'draftDeliveryDate' && (f.draftDeliveryExempt || !['video', 'writing'].includes(f.jobType))) continue
    const value = f[key as keyof typeof DATE_FIELDS]
    if (value && !isValidDateInput(value)) errors[field] = '실제 날짜를 입력해 주세요. 예: 2027-01-01 또는 20270101'
  }
  return errors
}

function optionalFields(f: FormState): Record<string, [string, boolean]> {
  return {
    due_date: [dueLabelForJob(f.jobType), Boolean(f.dueDate)],
    contract_amount: ['예상 금액', Boolean(f.amount)],
    start_date: ['시작일', Boolean(f.startDate)],
    contract_effective_date: ['계약 효력 시작일', Boolean(f.contractEffectiveDate)],
    payment_expected_date: ['대금 지급 예정일', Boolean(f.paymentExpectedDate)],
    deliverables_summary: [deliverablesLabelForJob(f.jobType), Boolean(f.deliverablesSummary.trim())],
    usage_scope: [usageScopeLabelForJob(f.jobType), Boolean(f.usageScope.trim())],
    revision_policy: ['수정 요청 처리', f.revisionPolicy !== 'unspecified'],
    ...(['video', 'writing'].includes(f.jobType) && !f.draftDeliveryExempt ? { draft_delivery_date: ['초안 전달일', Boolean(f.draftDeliveryDate)] as [string, boolean] } : {}),
    ...(f.jobType === 'photography' ? { shoot_date: ['촬영일', Boolean(f.shootDate)] as [string, boolean], included_shots: ['포함 보정 컷 수', Boolean(f.includedShots)] as [string, boolean] } : {}),
    ...(f.jobType === 'writing' ? { writing_type: ['작성 유형', Boolean(f.writingType)] as [string, boolean] } : {}),
    ...(f.jobType === 'video' ? { collaboration_type: ['협업 유형', Boolean(f.collaborationType)] as [string, boolean], ...(f.collaborationType === 'ppl' ? { ppl_exposure_minutes: ['PPL 노출 시간', Boolean(f.pplExposureMinutes)] as [string, boolean] } : {}) } : {}),
    ...(f.jobType === 'marketing' ? {
      marketing_type: ['마케팅 유형', Boolean(f.marketingType)] as [string, boolean],
      marketing_kpi: ['성과 목표 KPI', Boolean(f.marketingKpi.trim())] as [string, boolean],
      performance_obligation: ['성과 보장 조건', f.performanceObligation !== 'unknown'] as [string, boolean],
      ...(f.adIncluded ? { ad_budget: ['광고 집행 예산', Boolean(f.adBudget)] as [string, boolean], ad_cost_responsibility: ['광고비 부담 방식', Boolean(f.adCostResponsibility) && f.adCostResponsibility !== 'unknown'] as [string, boolean] } : {}),
    } : {}),
  }
}

function buildJobDetails(f: FormState): ProjectJobDetailsInput | null {
  if (f.jobType === 'video') {
    const details: ProjectJobDetailsInput = {}
    if (f.collaborationType) details.collaboration_type = f.collaborationType
    if (f.collaborationType === 'ppl' && f.pplExposureMinutes) {
      details.ppl_exposure_minutes = Number(f.pplExposureMinutes)
    }
    return Object.keys(details).length > 0 ? details : null
  }
  if (f.jobType === 'writing') {
    return f.writingType ? { writing_type: f.writingType } : null
  }
  if (f.jobType === 'marketing') {
    const details: ProjectJobDetailsInput = {}
    if (f.marketingType) details.marketing_type = f.marketingType
    details.ad_included = f.adIncluded
    if (f.adIncluded && f.adBudget) details.ad_budget = f.adBudget
    if (f.adIncluded && f.adCostResponsibility) details.ad_cost_responsibility = f.adCostResponsibility
    if (f.marketingKpi.trim()) details.marketing_kpi = f.marketingKpi.trim()
    if (f.performanceObligation) details.performance_obligation = f.performanceObligation
    return details
  }
  return null
}

function hasExtraContractDetails(p?: ProjectDetail): boolean {
  if (!p) return false
  return Boolean(
    p.start_date ||
      p.contract_effective_date ||
      p.payment_expected_date ||
      p.deliverables_summary ||
      p.usage_scope ||
      p.job_details ||
      p.revision_policy !== 'unspecified' ||
      p.included_revisions !== null,
  )
}

interface ProjectFormProps {
  title: string
  initial: FormState
  project?: ProjectDetail
  canSaveDefault?: boolean
  onClose: () => void
}

function ProjectFormDialog({ title, initial, project, canSaveDefault, onClose }: ProjectFormProps) {
  const navigate = useNavigate()
  const clients = useClients()
  const create = useCreateProject()
  const update = useUpdateProject(project?.id ?? '')
  const remove = useDeleteProject(project?.id ?? '')
  const tasks = useTasks(project?.id ?? '', !!project && project.job_type === 'photography')
  const defaultJob = useSaveDefaultJobType()
  const [saveAsDefault, setSaveAsDefault] = useState(false)
  const [rawForm, setForm] = useState(initial)
  const form = normalizeDates(rawForm)
  const [jobPickerOpen, setJobPickerOpen] = useState(!initial.jobType)
  const [detailsOpen, setDetailsOpen] = useState(hasExtraContractDetails(project))
  const reduceMotion = useReducedMotion()
  const [attempt, setAttempt] = useState(0)
  const [localErrors, setLocalErrors] = useState<Record<string, string>>({})
  const [confirmIncomplete, setConfirmIncomplete] = useState(false)
  const errorSummary = useRef<HTMLDivElement>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const changedShootDate = project?.job_type === 'photography' && !!form.shootDate && form.shootDate !== project.shoot_date
  const shiftedTasks = changedShootDate && isValidDateInput(form.shootDate)
    ? (tasks.data ?? []).filter((task) => task.shoot_offset_days != null && task.status !== 'done').map((task) => ({
      id: task.id,
      title: task.title,
      oldDate: task.due_date,
      nextDate: shiftDate(form.shootDate, task.shoot_offset_days ?? 0),
    })).filter((task) => task.oldDate !== task.nextDate)
    : []

  const mutation = project ? update : create
  const saving = mutation.isPending || defaultJob.isPending
  const close = () => {
    if (!saving && confirmDiscard(saveAsDefault || JSON.stringify(form) !== JSON.stringify(initial))) onClose()
  }
  const hasExistingClients = (clients.data?.length ?? 0) > 0
  const isNewClient = !project && (!hasExistingClients || form.clientChoice === NEW_CLIENT)
  const effectiveClientId =
    form.clientChoice && form.clientChoice !== NEW_CLIENT ? form.clientChoice : (clients.data?.[0]?.id ?? '')
  const effectiveForm: FormState = {
    ...form,
    clientChoice: isNewClient ? NEW_CLIENT : effectiveClientId,
  }
  const clientErrors = validate(effectiveForm)
  const serverErrors = fieldErrorsOf(mutation.error)
  const labels = { name: '프로젝트명', client: '거래처', client_id: '거래처', new_client_name: '거래처 이름', job_type: '이번 작업', included_revisions: '포함 수정 회차', ...Object.fromEntries(Object.entries(optionalFields(form)).map(([key, [label]]) => [key, label])) }
  const errors: Record<string, string> = { ...Object.fromEntries(Object.keys(serverErrors).map((key) => [key, `${labels[key as keyof typeof labels] ?? '프로젝트 정보'} 입력값을 확인해 주세요.`])), ...Object.fromEntries(Object.entries(localErrors).filter(([key]) => clientErrors[key])) }
  const clientError = errors.client ?? errors.client_id ?? errors.new_client_name
  if (clientError) errors.client = clientError
  const hasMissing = Object.values(optionalFields(form)).some(([, filled]) => !filled)
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    mutation.reset()
  }
  useEffect(() => {
    if (attempt || mutation.error) errorSummary.current?.focus()
  }, [attempt, mutation.error])

  const existingClientOptions = (clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    mutation.reset()
    setAttempt((value) => value + 1)
    setLocalErrors(clientErrors)
    if (Object.keys(clientErrors).length > 0) {
      setDetailsOpen(true)
      if (!form.jobType) setJobPickerOpen(true)
      return
    }
    if (hasMissing) {
      setConfirmIncomplete(true)
      return
    }
    save()
  }

  const save = () => {
    if (saving || !form.jobType || Object.keys(validate(effectiveForm)).length > 0) return
    setConfirmIncomplete(false)
    if (changedShootDate && (tasks.isPending || tasks.isError)) return

    const jobType = form.jobType
    const supportsDraft = jobType === 'video' || jobType === 'writing'
    const common = {
      name: form.name.trim(),
      job_type: jobType,
      specialty: form.jobType === 'translation' ? form.specialty || null : null,
      contract_effective_date: form.contractEffectiveDate || null,
      start_date: form.startDate || null,
      due_date: form.dueDate || null,
      draft_delivery_date: supportsDraft && !form.draftDeliveryExempt ? form.draftDeliveryDate || null : null,
      draft_delivery_exempt: supportsDraft ? form.draftDeliveryExempt : null,
      payment_expected_date: form.paymentExpectedDate || null,
      deliverables_summary: form.deliverablesSummary.trim() || null,
      usage_scope: form.usageScope.trim() || null,
      job_details: buildJobDetails(form),
      contract_amount: form.amount || '0',
      included_revisions: form.includedRevisions === '' ? null : Number(form.includedRevisions),
      revision_policy: form.revisionPolicy,
      ...(form.jobType === 'photography' && {
        shoot_date: form.shootDate || null,
        included_shots: form.includedShots === '' ? null : Number(form.includedShots),
      }),
    }
    const clientPart = isNewClient
      ? { new_client_name: form.newClientName.trim() }
      : { client_id: effectiveClientId }

    if (project) {
      // 수정 화면에서는 기존 거래처만 고른다. version으로 동시 수정을 감지한다
      update.mutate(
        { ...common, client_id: effectiveClientId, status: form.status, version: project.version },
        {
          onSuccess: () => {
            showToast('프로젝트 정보를 저장했어요.')
            onClose()
          },
        },
      )
    } else {
      create.mutate({ ...common, ...clientPart, use_template: false }, {
        onSuccess: async (p) => {
          showToast('새 프로젝트를 만들었어요.')
          const state = await defaultJob.save(Boolean(canSaveDefault && saveAsDefault) && jobType)
          navigate(`/projects/${p.id}`, { state })
        },
      })
    }
  }

  const onDelete = () => {
    remove.mutate(undefined, { onSuccess: () => navigate('/projects', { replace: true }) })
  }

  const footer = (
    <>
      {project && (
        <button
          type="button"
          className="btn btn-danger-text"
          onClick={() => (confirmDelete ? onDelete() : setConfirmDelete(true))}
          disabled={remove.isPending}
        >
          {confirmDelete ? '정말 삭제할까요?' : '프로젝트 삭제'}
        </button>
      )}
      <span className="spacer" />
      <button type="button" className="btn btn-secondary" onClick={close}>
        취소
      </button>
      <button type="submit" form="project-form" className="btn btn-primary" disabled={saving || (changedShootDate && (tasks.isPending || tasks.isError))}>
        {saving ? '저장 중…' : project ? '저장' : '프로젝트 만들기'}
      </button>
    </>
  )

  const selectedJobMeta = JOB_PICKER_ITEMS.find((item) => item.value === form.jobType)

  const selectJobType = (job: JobType | '') => {
    setForm((current) => ({
      ...current,
      jobType: job,
      specialty: job === 'translation' ? current.specialty || 'translation' : '',
    }))
  }

  return (
    <Dialog open wide onClose={close} title={title} footer={footer}>
      {Object.values(errors).some(Boolean) && <div ref={errorSummary} tabIndex={-1} className="alert alert-error" role="alert">
        다음 항목을 확인해 주세요.
        <ul>{Object.entries(errors).filter(([key, value]) => value && !['client_id', 'new_client_name'].includes(key)).map(([key, value]) => <li key={key}>{labels[key as keyof typeof labels] ?? key}: {value}</li>)}</ul>
      </div>}
      <form id="project-form" className="form-grid" onSubmit={onSubmit} onChangeCapture={() => mutation.reset()} aria-busy={saving} noValidate>
        <p className="field-hint span-2">프로젝트명·거래처·이번 작업은 필수입니다. 계약 조건과 세부 사항은 나중에 입력할 수 있어요.</p>
        <TextField
          label="프로젝트명"
          required
          value={form.name}
          onChange={(e) => set('name', e.target.value)}
          maxLength={100}
          error={errors.name}
          fieldClassName="span-2"
          autoFocus
        />
        {project ? (
          <SelectField
            label="거래처"
            options={existingClientOptions}
            value={effectiveClientId}
            onChange={(e) => set('clientChoice', e.target.value)}
            error={errors.client}
          />
        ) : !hasExistingClients ? (
          <TextField
            label="거래처 이름"
            placeholder="예: 주식회사 OO"
            value={form.newClientName}
            onChange={(e) => set('newClientName', e.target.value)}
            maxLength={100}
            error={errors.client}
          fieldClassName="span-2"
          />
        ) : (
          <div className="field span-2">
            <span className="field-label">거래처</span>
            <div className="period-segmented" style={{ marginBottom: 6 }}>
              <button
                type="button"
                className={!isNewClient ? 'period-tab is-active' : 'period-tab'}
                onClick={() => {
                  const first = clients.data?.[0]?.id
                  if (first) set('clientChoice', first)
                }}
              >
                기존 거래처
              </button>
              <button
                type="button"
                className={isNewClient ? 'period-tab is-active' : 'period-tab'}
                onClick={() => set('clientChoice', NEW_CLIENT)}
              >
                새 거래처 입력
              </button>
            </div>
            {isNewClient ? (
              <TextField
                label="새 거래처 이름"
                placeholder="예: 주식회사 OO"
                value={form.newClientName}
                onChange={(e) => set('newClientName', e.target.value)}
                maxLength={100}
                error={errors.client}
              />
            ) : (
              <SelectField
                label="등록된 거래처"
                options={existingClientOptions}
                value={effectiveClientId}
                onChange={(e) => set('clientChoice', e.target.value)}
                error={errors.client}
              />
            )}
          </div>
        )}
        <div className="field span-2 job-picker-section">
          <span className="field-label">이번 작업</span>
          {form.jobType && (
            <div className="project-kind-summary flex min-h-[70px] items-center justify-between gap-4 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3.5 max-sm:items-start">
              <div>
                <strong className="block">{selectedJobMeta?.label ?? '작업 유형'}</strong>
                <span className="mt-0.5 block text-xs text-[var(--color-text-muted)]">{project ? '이 프로젝트에 사용할 작업 단계와 도구입니다.' : '기본 업무를 가져왔어요. 이 프로젝트에서만 바꿀 수 있습니다.'}</span>
              </div>
              <Button size="sm" aria-expanded={jobPickerOpen} aria-controls="project-job-options" onClick={() => setJobPickerOpen((open) => !open)}>
                {jobPickerOpen ? '접기' : '변경'}
              </Button>
            </div>
          )}
          <div className="sr-only">
            <SelectField
              label="직업군"
              options={CREATION_JOB_TYPE_OPTIONS}
              value={form.jobType}
              onChange={(e) => selectJobType(e.target.value as JobType | '')}
            />
          </div>
          <AnimatePresence initial={false}>
          {jobPickerOpen && <motion.div id="project-job-options" className="job-picker-grid" role="radiogroup" aria-label="이번 작업 유형"
            initial={reduceMotion ? false : { opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={reduceMotion ? undefined : { opacity: 0, height: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.2 }}
          >
            {JOB_PICKER_ITEMS.map((item) => {
              const active = form.jobType === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={active ? 'job-picker-card is-selected' : 'job-picker-card'}
                  onClick={() => { selectJobType(item.value); setJobPickerOpen(false) }}
                >
                  <strong className="job-picker-title">{item.label}</strong>
                  <span className="job-picker-hint">{item.hint}</span>
                </button>
              )
            })}
          </motion.div>}
          </AnimatePresence>
          {canSaveDefault && !form.jobType && !(errors.job_type ?? serverErrors.job_type) && (
            <span className="field-hint">{CREATION_JOB_TYPE_HINT}</span>
          )}
          {(errors.job_type ?? serverErrors.job_type) && (
            <span className="field-error" role="alert">
              {errors.job_type ?? serverErrors.job_type}
            </span>
          )}
        </div>
        {canSaveDefault && <DefaultJobTypeCheckbox checked={saveAsDefault} onChange={setSaveAsDefault} />}
        {form.jobType === 'translation' && <SelectField
          label="번역·통역 세부 유형"
          options={[...(project && !project.specialty ? [{ value: '', label: '세부 유형 미설정 (기존 프로젝트)' }] : []), { value: 'translation', label: '번역' }, { value: 'interpretation', label: '통역' }]}
          value={form.specialty}
          onChange={(e) => set('specialty', e.target.value as 'translation' | 'interpretation')}
          hint="통역을 선택하면 의뢰서·실시 시간 도구가 기본 표시됩니다. 기존 프로젝트는 자동 변경되지 않습니다."
        />}
        <TextField
          label={`${dueLabelForJob(form.jobType)} (선택)`}
          type="date"
          value={form.dueDate}
          min={form.startDate || (!form.draftDeliveryExempt && form.draftDeliveryDate) || undefined}
          onChange={(e) => set('dueDate', e.target.value)}
        error={errors.due_date} />
        <AmountField
          label={project ? '계약 금액' : '예상 금액 (선택)'}
          value={form.amount}
          onChange={(v) => set('amount', v)}
        error={errors.contract_amount} />
        {form.jobType === 'photography' && (
          <>
            <TextField
              label="촬영일"
              type="date"
              value={form.shootDate}
              onChange={(e) => set('shootDate', e.target.value)}
              hint="촬영일 기준 단계(보정·납품 등)의 마감이 이 날짜를 따라 움직여요."
            error={errors.shoot_date} />
            {changedShootDate && <div className="span-2 notice stack-xs" role="status">
              <strong>촬영일 변경 시 자동 단계 마감</strong>
              {tasks.isPending && <span>변경될 마감을 확인하는 중입니다…</span>}
              {tasks.error && <span>마감 목록을 불러오지 못했습니다. 저장 전에 다시 확인해 주세요.</span>}
              {!tasks.isPending && !tasks.error && (shiftedTasks.length ? shiftedTasks.map((task) => <span key={task.id}>{task.title}: {task.oldDate ?? '미정'} → {task.nextDate}</span>) : <span>변경될 자동 단계가 없습니다.</span>)}
              <span>직접 정한 마감과 완료된 작업은 유지됩니다.</span>
            </div>}
            <TextField
              label="포함 보정 컷 수"
              inputMode="numeric"
              value={form.includedShots}
              onChange={(e) => set('includedShots', e.target.value.replace(/\D/g, '').slice(0, 4))}
              hint="고객 셀렉이 이 수를 넘으면 초과 컷을 알려 줘요. 비워 두면 세지 않아요."
            error={errors.included_shots} />
          </>
        )}
        <details className="span-2 job-details-fold" open={detailsOpen || Object.keys(serverErrors).length > 0 || Boolean(errors.ppl_exposure_minutes) || Boolean(errors.included_revisions)} onToggle={(e) => setDetailsOpen(e.currentTarget.open)}>
          <summary>계약 조건과 작업 세부 사항 <span className="field-hint">확인한 내용만 입력</span></summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <TextField
              label="시작일 (선택)"
              type="date"
              value={form.startDate}
              onChange={(e) => set('startDate', e.target.value)}
            error={errors.start_date} />
            {(form.jobType === 'video' || form.jobType === 'writing') && <>
              <TextField label="초안 전달일 (선택)" type="date" value={form.draftDeliveryExempt ? '' : form.draftDeliveryDate} disabled={form.draftDeliveryExempt} onChange={(e) => set('draftDeliveryDate', e.target.value)} error={errors.draft_delivery_date} />
              <label className="checkbox span-2"><input type="checkbox" checked={form.draftDeliveryExempt} onChange={(e) => { const checked = e.target.checked; setForm((cur) => ({ ...cur, draftDeliveryExempt: checked, draftDeliveryDate: checked ? '' : cur.draftDeliveryDate })) }} /><span>초안 전달 없음</span></label>
            </>}
            <fieldset className="field span-2 revision-policy-field">
              <legend className="field-label">수정 요청 처리</legend>
              <div className="revision-policy-options">
                {([
                  ['unspecified', '아직 정하지 않음'],
                  ['rounds', '포함 회차 합의'],
                  ['per_request', '요청마다 협의'],
                ] as const).map(([value, label]) => <label key={value} className={form.revisionPolicy === value ? 'is-selected' : ''}>
                  <input type="radio" name="revision-policy" value={value} checked={form.revisionPolicy === value} onChange={() => setForm((current) => ({ ...current, revisionPolicy: value, includedRevisions: value === 'rounds' ? current.includedRevisions : '' }))} />
                  {label}
                </label>)}
              </div>
              {form.revisionPolicy === 'rounds' && <TextField
                label="계약에 포함된 수정 회차"
                inputMode="numeric"
                value={form.includedRevisions}
                onChange={(e) => set('includedRevisions', e.target.value.replace(/\D/g, '').slice(0, 2))}
                hint="합의한 숫자만 입력하세요. 0회와 아직 정하지 않음은 다릅니다."
                error={errors.included_revisions}
              />}
            </fieldset>
            <TextField
              label="계약 효력 시작일 (선택)"
              type="date"
              value={form.contractEffectiveDate}
              onChange={(e) => set('contractEffectiveDate', e.target.value)}
            error={errors.contract_effective_date} />
            <TextField
              label="대금 지급 예정일 (선택)"
              type="date"
              value={form.paymentExpectedDate}
              onChange={(e) => set('paymentExpectedDate', e.target.value)}
              hint="정산 페이지와 캘린더 일정에 함께 표시돼요."
            error={errors.payment_expected_date} />
            <TextField
              label={deliverablesLabelForJob(form.jobType)}
              placeholder={deliverablesPlaceholderForJob(form.jobType)}
              value={form.deliverablesSummary}
              onChange={(e) => set('deliverablesSummary', e.target.value)}
              maxLength={500}
              fieldClassName={form.jobType === 'writing' || form.jobType === 'marketing' ? undefined : 'span-2'}
            error={errors.deliverables_summary} />
            {form.jobType === 'writing' && (
              <SelectField
                label="작성 유형 (선택)"
                options={[...WRITING_TYPE_OPTIONS]}
                value={form.writingType}
                onChange={(e) => set('writingType', e.target.value as FormState['writingType'])}
              error={errors.writing_type} />
            )}
            {form.jobType === 'marketing' && (
              <SelectField
                label="마케팅 유형 (선택)"
                options={[...MARKETING_TYPE_OPTIONS]}
                value={form.marketingType}
                onChange={(e) => set('marketingType', e.target.value as FormState['marketingType'])}
              error={errors.marketing_type} />
            )}
            {form.jobType === 'video' && (
              <>
                <SelectField
                  label="협업 유형 (선택)"
                  options={[...COLLABORATION_OPTIONS]}
                  value={form.collaborationType}
                  onChange={(e) => {
                    const next = e.target.value as FormState['collaborationType']
                    setForm((cur) => ({ ...cur, collaborationType: next, pplExposureMinutes: next === 'ppl' ? cur.pplExposureMinutes : '' }))
                  }}
                error={errors.collaboration_type} />
                {form.collaborationType === 'ppl' && (
                  <TextField
                    label="PPL 노출 시간 (분, 선택)"
                    type="number"
                    min={1}
                    step={1}
                    value={form.pplExposureMinutes}
                    onChange={(e) => set('pplExposureMinutes', e.target.value)}
                  error={errors.ppl_exposure_minutes} />
                )}
              </>
            )}
            {form.jobType === 'marketing' && (
              <>
                <label className="checkbox span-2">
                  <input
                    type="checkbox"
                    checked={form.adIncluded}
                    onChange={(e) => {
                      const checked = e.target.checked
                      setForm((cur) => ({
                        ...cur,
                        adIncluded: checked,
                        adBudget: checked ? cur.adBudget : '',
                        adCostResponsibility: checked ? cur.adCostResponsibility : '',
                      }))
                    }}
                  />
                  <span>광고 집행 업무 포함</span>
                </label>
                {form.adIncluded && (
                  <>
                    <AmountField
                      label="광고 집행 예산 (선택)"
                      value={form.adBudget}
                      onChange={(v) => set('adBudget', v)}
                    error={errors.ad_budget} />
                    <SelectField
                      label="광고비 부담 방식 (선택)"
                      options={[...AD_COST_OPTIONS]}
                      value={form.adCostResponsibility}
                      onChange={(e) => set('adCostResponsibility', e.target.value as FormState['adCostResponsibility'])}
                    error={errors.ad_cost_responsibility} />
                  </>
                )}
                <TextField
                  label="성과 목표 KPI (선택)"
                  placeholder="예: ROAS 350% 목표, 월 유입 10,000건"
                  value={form.marketingKpi}
                  onChange={(e) => set('marketingKpi', e.target.value)}
                  maxLength={500}
                  fieldClassName="span-2"
                error={errors.marketing_kpi} />
                <SelectField
                  label="성과 보장 조건"
                  options={[...PERF_OBLIGATION_OPTIONS]}
                  value={form.performanceObligation}
                  onChange={(e) => set('performanceObligation', e.target.value as FormState['performanceObligation'])}
                  fieldClassName="span-2"
                error={errors.performance_obligation} />
              </>
            )}
            <TextField
              label={usageScopeLabelForJob(form.jobType)}
              placeholder={usageScopePlaceholderForJob(form.jobType)}
              value={form.usageScope}
              onChange={(e) => set('usageScope', e.target.value)}
              maxLength={500}
              fieldClassName="span-2"
            error={errors.usage_scope} />
          </div>
        </details>
        {project && (
          <SelectField
            label="상태"
            options={STATUS_OPTIONS}
            value={form.status}
            onChange={(e) => set('status', e.target.value as ProjectStatus)}
          />
        )}
      </form>
      <ConfirmDialog
        open={confirmIncomplete}
        title="완료하시겠습니까?"
        confirmLabel="나중에 입력하고 저장"
        cancelLabel="돌아가서 입력"
        onClose={() => { setConfirmIncomplete(false); setDetailsOpen(true) }}
        onConfirm={save}
        pending={saving}
      />
      {(mutation.isError || remove.isError) && (
        <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>
          {messageOf(mutation.error ?? remove.error)}
        </div>
      )}
    </Dialog>
  )
}

export function NewProjectDialog({ defaultJobType, onClose }: { defaultJobType: JobType | null; onClose: () => void }) {
  return (
    <ProjectFormDialog
      title="새 프로젝트"
      canSaveDefault={defaultJobType === null}
      onClose={onClose}
      initial={{
        name: '',
        clientChoice: '',
        newClientName: '',
        jobType: defaultJobType ?? '',
        specialty: defaultJobType === 'translation' ? 'translation' : '',
        contractEffectiveDate: '',
        startDate: '',
        dueDate: '',
        draftDeliveryDate: '',
        draftDeliveryExempt: false,
        paymentExpectedDate: '',
        deliverablesSummary: '',
        usageScope: '',
        collaborationType: '',
        pplExposureMinutes: '',
        writingType: '',
        marketingType: '',
        adIncluded: false,
        adBudget: '',
        adCostResponsibility: '',
        marketingKpi: '',
        performanceObligation: 'unknown',
        amount: '',
        status: 'active',
        includedRevisions: '',
        revisionPolicy: 'unspecified',
        shootDate: '',
        includedShots: '',
      }}
    />
  )
}

export function EditProjectDialog({ project, onClose }: { project: ProjectDetail; onClose: () => void }) {
  return (
    <ProjectFormDialog
      title="프로젝트 수정"
      project={project}
      onClose={onClose}
      initial={{
        name: project.name,
        clientChoice: project.client.id,
        newClientName: '',
        jobType: project.job_type,
        specialty: project.specialty ?? '',
        contractEffectiveDate: project.contract_effective_date ?? '',
        startDate: project.start_date ?? '',
        dueDate: project.due_date ?? '',
        draftDeliveryDate: project.draft_delivery_date ?? '',
        draftDeliveryExempt: Boolean(project.draft_delivery_exempt),
        paymentExpectedDate: project.payment_expected_date ?? '',
        deliverablesSummary: project.deliverables_summary ?? '',
        usageScope: project.usage_scope ?? '',
        collaborationType: project.job_details?.collaboration_type ?? '',
        pplExposureMinutes: project.job_details?.ppl_exposure_minutes == null ? '' : String(project.job_details.ppl_exposure_minutes),
        writingType: project.job_details?.writing_type ?? '',
        marketingType: project.job_details?.marketing_type ?? '',
        adIncluded: Boolean(project.job_details?.ad_included),
        adBudget: project.job_details?.ad_budget ?? '',
        adCostResponsibility: project.job_details?.ad_cost_responsibility ?? '',
        marketingKpi: project.job_details?.marketing_kpi ?? '',
        performanceObligation: project.job_details?.performance_obligation ?? 'unknown',
        amount: project.contract_amount === '0' ? '' : project.contract_amount,
        status: project.status,
        includedRevisions: project.included_revisions == null ? '' : String(project.included_revisions),
        revisionPolicy: project.revision_policy ?? (project.included_revisions == null ? 'unspecified' : 'rounds'),
        shootDate: project.shoot_date ?? '',
        includedShots: project.included_shots == null ? '' : String(project.included_shots),
      }}
    />
  )
}
