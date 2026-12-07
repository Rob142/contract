import { useState, type FormEvent } from 'react'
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
import { Dialog, confirmDiscard } from './Dialog'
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

const NEW_CLIENT = '__new__'

const JOB_PICKER_ITEMS: ReadonlyArray<{
  value: JobType
  label: string
  hint: string
  stages: readonly string[]
}> = [
  { value: 'design', label: '디자이너', hint: '시안 · 핀 피드백', stages: ['착수·자료 수령', '시안 제작', '수정', '최종 납품'] },
  { value: 'dev', label: '개발자', hint: '테스트 · 인수인계', stages: ['요구사항 정리', '설계', '개발', '테스트·수정', '배포·인수'] },
  { value: 'video', label: '영상 제작자', hint: '브랜디드 · PPL', stages: ['기획·콘티', '촬영', '편집', '수정', '최종 납품'] },
  { value: 'photography', label: '사진가', hint: '사진 셀렉 · 초과컷', stages: ['촬영 협의', '촬영', '보정·검수', '최종 납품'] },
  { value: 'marketing', label: '마케터', hint: '광고비 · KPI', stages: ['계약 체결', '업무 가이드 확인', '마케팅 전략 수립', '마케팅 실행 및 운영', '성과 분석 및 보고', '대금 정산'] },
  { value: 'writing', label: '작가·콘텐츠', hint: '원고 · 초안 면제', stages: ['계약 체결', '작성 가이드 확인', '원고 작성', '초안 전달', '피드백 및 수정', '최종 원고 납품', '대금 정산'] },
  { value: 'education', label: '강사·교육', hint: '의뢰서 · 교안·실시', stages: ['교육 목표 협의', '교안 준비', '교육 진행', '결과 정리'] },
  { value: 'translation', label: '번역·통역사', hint: '통역 의뢰 · 연장', stages: ['원문·용어 확인', '번역·통역 준비', '검수', '납품·완료'] },
  { value: 'consulting', label: '컨설턴트·기획', hint: '과업 범위 · 회차', stages: ['범위 협의', '자료 조사', '제안·자문', '최종 보고'] },
  { value: 'other', label: '기타 프리랜서', hint: '공통 도구 + 선택', stages: ['범위 협의', '작업 진행', '검수·수정', '최종 납품'] },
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
  useTemplate: boolean
  includedRevisions: string
  // 사진가 전용
  shootDate: string
  includedShots: string
}

function validate(f: FormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!f.name.trim()) errors.name = '프로젝트명을 입력해 주세요.'
  if (!f.jobType) errors.job_type = CREATION_JOB_TYPE_HINT
  if (f.clientChoice === NEW_CLIENT && !f.newClientName.trim()) errors.client = '거래처 이름을 입력해 주세요.'
  if (!f.clientChoice) errors.client = '거래처를 선택해 주세요.'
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
  return errors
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
    p.contract_effective_date ||
      p.payment_expected_date ||
      p.deliverables_summary ||
      p.usage_scope ||
      p.job_details,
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
  const [form, setForm] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const changedShootDate = project?.job_type === 'photography' && !!form.shootDate && form.shootDate !== project.shoot_date
  const shiftedTasks = changedShootDate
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
  const errors = touched ? clientErrors : {}
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }))

  const existingClientOptions = (clients.data ?? []).map((c) => ({ value: c.id, label: c.name }))

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    setTouched(true)
    if (saving || !form.jobType || Object.keys(clientErrors).length > 0) return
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
      create.mutate({ ...common, ...clientPart, use_template: form.useTemplate }, {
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
  const previewStages = selectedJobMeta
    ? selectedJobMeta.stages.filter((s) => !(form.jobType === 'writing' && form.draftDeliveryExempt && s === '초안 전달'))
    : []

  const selectJobType = (job: JobType | '') => {
    setForm((current) => ({
      ...current,
      jobType: job,
      specialty: job === 'translation' ? current.specialty || 'translation' : '',
    }))
  }

  return (
    <Dialog open wide onClose={close} title={title} footer={footer}>
      <form id="project-form" className="form-grid" onSubmit={onSubmit} noValidate>
        <TextField
          label="프로젝트명"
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
            hint="저장한 거래처는 다음 프로젝트에서 다시 선택할 수 있어요."
            error={errors.client}
          />
        ) : (
          <div className="field">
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
          <div className="job-picker-head">
            <span className="field-label">직군 선택 (10개 직군)</span>
            <span className="field-hint">직군을 고르면 기본 단계와 맞춤 항목이 자동으로 준비돼요.</span>
          </div>
          <div className="sr-only">
            <SelectField
              label="직업군"
              options={CREATION_JOB_TYPE_OPTIONS}
              value={form.jobType}
              onChange={(e) => selectJobType(e.target.value as JobType | '')}
            />
          </div>
          <div className="job-picker-grid" role="radiogroup" aria-label="직군 선택">
            {JOB_PICKER_ITEMS.map((item) => {
              const active = form.jobType === item.value
              return (
                <button
                  key={item.value}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  className={active ? 'job-picker-card is-selected' : 'job-picker-card'}
                  onClick={() => selectJobType(item.value)}
                >
                  <strong className="job-picker-title">{item.label}</strong>
                  <span className="job-picker-hint">{item.hint}</span>
                </button>
              )
            })}
          </div>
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
          label={form.jobType === 'writing' ? '작업 시작일' : form.jobType === 'marketing' ? '업무 시작일' : '시작일'}
          type="date"
          value={form.startDate}
          onChange={(e) => set('startDate', e.target.value)}
        />
        <TextField
          label={dueLabelForJob(form.jobType)}
          type="date"
          value={form.dueDate}
          min={form.startDate || (!form.draftDeliveryExempt && form.draftDeliveryDate) || undefined}
          onChange={(e) => set('dueDate', e.target.value)}
          error={errors.due_date}
        />
        {(form.jobType === 'video' || form.jobType === 'writing') && (
          <>
            <TextField
              label="초안 전달일 (선택)"
              type="date"
              value={form.draftDeliveryExempt ? '' : form.draftDeliveryDate}
              disabled={form.draftDeliveryExempt}
              onChange={(e) => set('draftDeliveryDate', e.target.value)}
              hint={form.draftDeliveryExempt ? '초안 전달 의무 없음으로 설정됨' : '입력하면 작업 템플릿과 캘린더에 자동 반영돼요.'}
            />
            <label className="checkbox" style={{ alignSelf: 'center', marginTop: 12 }}>
              <input
                type="checkbox"
                checked={form.draftDeliveryExempt}
                onChange={(e) => {
                  const checked = e.target.checked
                  setForm((cur) => ({ ...cur, draftDeliveryExempt: checked, draftDeliveryDate: checked ? '' : cur.draftDeliveryDate }))
                }}
              />
              <span>초안 전달 의무 없음</span>
            </label>
          </>
        )}
        <AmountField
          label="계약 금액"
          value={form.amount}
          onChange={(v) => set('amount', v)}
          error={serverErrors.contract_amount ? '금액을 확인해 주세요.' : undefined}
          fieldClassName={project ? undefined : 'span-2'}
        />
        <TextField
          label="포함 수정 횟수"
          inputMode="numeric"
          value={form.includedRevisions}
          onChange={(e) => set('includedRevisions', e.target.value.replace(/\D/g, '').slice(0, 2))}
          hint="비워 두면 수정 요청 카운터를 쓰지 않아요. 계약서를 연결하면 확인한 값이 들어와요."
        />
        {form.jobType === 'photography' && (
          <>
            <TextField
              label="촬영일"
              type="date"
              value={form.shootDate}
              onChange={(e) => set('shootDate', e.target.value)}
              hint="촬영일 기준 단계(보정·납품 등)의 마감이 이 날짜를 따라 움직여요."
            />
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
            />
          </>
        )}
        <details className="span-2 job-details-fold" open={hasExtraContractDetails(project) || Boolean(errors.ppl_exposure_minutes)}>
          <summary>세부 계약 조건 · 직군 정보 입력 (선택)</summary>
          <div className="form-grid" style={{ marginTop: 12 }}>
            <TextField
              label="계약 효력 시작일 (선택)"
              type="date"
              value={form.contractEffectiveDate}
              onChange={(e) => set('contractEffectiveDate', e.target.value)}
            />
            <TextField
              label="대금 지급 예정일 (선택)"
              type="date"
              value={form.paymentExpectedDate}
              onChange={(e) => set('paymentExpectedDate', e.target.value)}
              hint="정산 페이지와 캘린더 일정에 함께 표시돼요."
            />
            <TextField
              label={deliverablesLabelForJob(form.jobType)}
              placeholder={deliverablesPlaceholderForJob(form.jobType)}
              value={form.deliverablesSummary}
              onChange={(e) => set('deliverablesSummary', e.target.value)}
              maxLength={500}
              fieldClassName={form.jobType === 'writing' || form.jobType === 'marketing' ? undefined : 'span-2'}
            />
            {form.jobType === 'writing' && (
              <SelectField
                label="작성 유형 (선택)"
                options={[...WRITING_TYPE_OPTIONS]}
                value={form.writingType}
                onChange={(e) => set('writingType', e.target.value as FormState['writingType'])}
              />
            )}
            {form.jobType === 'marketing' && (
              <SelectField
                label="마케팅 유형 (선택)"
                options={[...MARKETING_TYPE_OPTIONS]}
                value={form.marketingType}
                onChange={(e) => set('marketingType', e.target.value as FormState['marketingType'])}
              />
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
                />
                {form.collaborationType === 'ppl' && (
                  <TextField
                    label="PPL 노출 시간 (분, 선택)"
                    type="number"
                    min={1}
                    step={1}
                    value={form.pplExposureMinutes}
                    onChange={(e) => set('pplExposureMinutes', e.target.value)}
                    error={errors.ppl_exposure_minutes}
                  />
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
                    />
                    <SelectField
                      label="광고비 부담 방식 (선택)"
                      options={[...AD_COST_OPTIONS]}
                      value={form.adCostResponsibility}
                      onChange={(e) => set('adCostResponsibility', e.target.value as FormState['adCostResponsibility'])}
                    />
                  </>
                )}
                <TextField
                  label="성과 목표 KPI (선택)"
                  placeholder="예: ROAS 350% 목표, 월 유입 10,000건"
                  value={form.marketingKpi}
                  onChange={(e) => set('marketingKpi', e.target.value)}
                  maxLength={500}
                  fieldClassName="span-2"
                />
                <SelectField
                  label="성과 보장 의무"
                  options={[...PERF_OBLIGATION_OPTIONS]}
                  value={form.performanceObligation}
                  onChange={(e) => set('performanceObligation', e.target.value as FormState['performanceObligation'])}
                  fieldClassName="span-2"
                />
              </>
            )}
            <TextField
              label={usageScopeLabelForJob(form.jobType)}
              placeholder={usageScopePlaceholderForJob(form.jobType)}
              value={form.usageScope}
              onChange={(e) => set('usageScope', e.target.value)}
              maxLength={500}
              fieldClassName="span-2"
            />
          </div>
        </details>
        {!project && (
          <div className="span-2 job-stage-box">
            <label className="checkbox">
              <input type="checkbox" checked={form.useTemplate} onChange={(e) => set('useTemplate', e.target.checked)} />
              <span>직업군에 맞는 기본 단계로 시작하기 (만든 뒤 자유롭게 고칠 수 있어요)</span>
            </label>
            {previewStages.length > 0 && (
              <div className={form.useTemplate ? 'job-stage-preview is-active' : 'job-stage-preview'}>
                <span className="job-stage-preview-label">
                  {selectedJobMeta?.label} 기본 단계 ({previewStages.length})
                </span>
                <ol className="job-stage-list">
                  {previewStages.map((stage, idx) => (
                    <li key={stage} className="job-stage-pill">
                      <span className="job-stage-num">{idx + 1}</span>
                      <span>{stage}</span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        )}
        {project && (
          <SelectField
            label="상태"
            options={STATUS_OPTIONS}
            value={form.status}
            onChange={(e) => set('status', e.target.value as ProjectStatus)}
          />
        )}
      </form>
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
        useTemplate: false,
        includedRevisions: '',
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
        useTemplate: false,
        includedRevisions: project.included_revisions == null ? '' : String(project.included_revisions),
        shootDate: project.shoot_date ?? '',
        includedShots: project.included_shots == null ? '' : String(project.included_shots),
      }}
    />
  )
}
