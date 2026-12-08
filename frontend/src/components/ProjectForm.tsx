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
  type ProjectDetail,
  type ProjectStatus,
} from '../api/projects'
import { JOB_TYPE_LABELS } from '../lib/format'
import { AmountField } from './AmountField'
import { Dialog } from './Dialog'
import { SelectField, TextField } from './Field'

const NEW_CLIENT = '__new__'
const JOB_OPTIONS = Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))
const STATUS_OPTIONS = [
  { value: 'active', label: '진행 중' },
  { value: 'completed', label: '완료' },
  { value: 'archived', label: '보관' },
]

type FormState = {
  name: string
  clientChoice: string
  newClientName: string
  jobType: JobType
  contractEffectiveDate: string
  videoDeliverables: string
  writingType: '' | 'blog_social' | 'article' | 'copywriting' | 'script' | 'other'
  marketingType: '' | 'social' | 'performance' | 'content' | 'brand' | 'seo' | 'influencer' | 'other'
  adIncluded: boolean
  adBudget: string
  adCostResponsibility: '' | 'client' | 'reimbursed' | 'included' | 'unknown'
  marketingKpi: string
  performanceObligation: 'none' | 'required' | 'unknown'
  collaborationType: '' | 'branded' | 'ppl'
  pplExposureMinutes: string
  paymentExpectedDate: string
  videoUsageScope: string
  startDate: string
  dueDate: string
  draftDeliveryDate: string
  draftDeliveryExempt: boolean
  amount: string
  status: ProjectStatus
  useTemplate: boolean
  includedRevisions: string
}

function validate(f: FormState): Record<string, string> {
  const errors: Record<string, string> = {}
  if (!f.name.trim()) errors.name = '프로젝트명을 입력해 주세요.'
  if (f.clientChoice === NEW_CLIENT && !f.newClientName.trim()) errors.client = '거래처 이름을 입력해 주세요.'
  if (!f.clientChoice) errors.client = '거래처를 선택해 주세요.'
  if (f.jobType === 'video' && f.collaborationType === 'ppl' && f.pplExposureMinutes) {
    const minutes = Number(f.pplExposureMinutes)
    if (!Number.isInteger(minutes) || minutes < 1 || minutes > 2147483647) {
      errors.ppl_exposure_minutes = '1분 이상의 정수로 입력해 주세요.'
    }
  }
  if (f.startDate && f.dueDate && f.dueDate < f.startDate) errors.due_date = '납기는 시작일 이후여야 해요.'
  if ((f.jobType === 'video' || f.jobType === 'writing') && !f.draftDeliveryExempt && f.draftDeliveryDate && f.dueDate && f.draftDeliveryDate > f.dueDate) {
    errors.due_date = f.jobType === 'writing' ? '최종 원고 납품일은 초안 전달일 이후여야 해요.' : '최종 업로드일은 초안 전달일 이후여야 해요.'
  }
  return errors
}

interface ProjectFormProps {
  title: string
  initial: FormState
  project?: ProjectDetail
  onClose: () => void
}

function ProjectFormDialog({ title, initial, project, onClose }: ProjectFormProps) {
  const navigate = useNavigate()
  const clients = useClients()
  const create = useCreateProject()
  const update = useUpdateProject(project?.id ?? '')
  const remove = useDeleteProject(project?.id ?? '')
  const [form, setForm] = useState(initial)
  const [touched, setTouched] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)

  const mutation = project ? update : create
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
    if (Object.keys(clientErrors).length > 0) return

    const common = {
      name: form.name.trim(),
      job_type: form.jobType,
      contract_effective_date: form.contractEffectiveDate || null,
      video_deliverables: form.videoDeliverables.trim() || null,
      writing_type: form.writingType || null,
      collaboration_type: form.collaborationType || null,
      ppl_exposure_minutes: form.collaborationType === 'ppl' && form.pplExposureMinutes ? Number(form.pplExposureMinutes) : null,
      payment_expected_date: form.paymentExpectedDate || null,
      video_usage_scope: form.videoUsageScope.trim() || null,
      start_date: form.jobType === 'video' && !project ? null : form.startDate || null,
      due_date: form.dueDate || null,
      draft_delivery_date: (form.jobType === 'video' || form.jobType === 'writing') && !form.draftDeliveryExempt ? form.draftDeliveryDate || null : null,
      draft_delivery_exempt: form.jobType === 'video' || form.jobType === 'writing' ? form.draftDeliveryExempt : null,
      contract_amount: form.amount || '0',
      included_revisions: form.includedRevisions === '' ? null : Number(form.includedRevisions),
      ...(form.jobType === 'marketing' ? {
        marketing_type: form.marketingType || null,
        ad_included: form.adIncluded,
        ad_budget: form.adIncluded && form.adBudget ? form.adBudget : null,
        ad_cost_responsibility: form.adIncluded ? form.adCostResponsibility || null : null,
        marketing_kpi: form.marketingKpi.trim() || null,
        performance_obligation: form.performanceObligation,
      } : {}),
    }
    const clientPart = isNewClient
      ? { new_client_name: form.newClientName.trim() }
      : { client_id: effectiveClientId }

    if (project) {
      // 수정 화면에서는 기존 거래처만 고른다. version으로 동시 수정을 감지한다
      update.mutate(
        { ...common, client_id: effectiveClientId, status: form.status, version: project.version },
        { onSuccess: onClose },
      )
    } else {
      create.mutate({ ...common, ...clientPart, use_template: form.useTemplate }, { onSuccess: (p) => navigate(`/projects/${p.id}`) })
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
      <button type="button" className="btn btn-secondary" onClick={onClose}>
        취소
      </button>
      <button type="submit" form="project-form" className="btn btn-primary" disabled={mutation.isPending}>
        {mutation.isPending ? '저장 중…' : project ? '저장' : '프로젝트 만들기'}
      </button>
    </>
  )

  return (
    <Dialog open onClose={onClose} title={title} footer={footer} stickyFooter={form.jobType === 'writing' || form.jobType === 'marketing'}>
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
        <SelectField
          label="직업군"
          options={JOB_OPTIONS}
          value={form.jobType}
          onChange={(e) => {
            const jobType = e.target.value as JobType
            setForm((f) => ({ ...f, jobType, startDate: !project && jobType === 'video' ? '' : f.startDate }))
          }}
        />
        <div className={`project-date-fields span-2${form.jobType === 'video' ? ' is-video' : ''}`}>
        <TextField
          label="계약일"
          type="date"
          value={form.contractEffectiveDate}
          onChange={(e) => set('contractEffectiveDate', e.target.value)}
          hint="계약의 효력이 시작되는 날짜예요."
          fieldClassName={form.jobType === 'video' || form.jobType === 'writing' ? undefined : 'project-contract-date'}
        />
        {form.jobType === 'writing' && (
          <TextField label="시작일" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
        )}
        {form.jobType === 'video' || form.jobType === 'writing' ? (
          <div>
            <TextField
              label="초안 전달일"
              type="date"
              value={form.draftDeliveryExempt ? '' : form.draftDeliveryDate}
              disabled={form.draftDeliveryExempt}
              onChange={(e) => set('draftDeliveryDate', e.target.value)}
            />
            <label className="checkbox">
              <input type="checkbox" checked={form.draftDeliveryExempt} onChange={(e) => set('draftDeliveryExempt', e.target.checked)} />
              <span>초안 전달 의무 없음</span>
            </label>
          </div>
        ) : (
          <TextField label="시작일" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
        )}
        <TextField
          label={form.jobType === 'video' ? '최종 업로드일' : form.jobType === 'writing' ? '최종 원고 납품일' : form.jobType === 'marketing' ? '업무 종료일' : '최종 납기'}
          type="date"
          value={form.dueDate}
          min={form.startDate || undefined}
          onChange={(e) => set('dueDate', e.target.value)}
          error={errors.due_date}
        />
        </div>
        <AmountField
          label="계약 금액"
          value={form.amount}
          onChange={(v) => set('amount', v)}
          error={serverErrors.contract_amount ? '금액을 확인해 주세요.' : undefined}
          fieldClassName={project || form.jobType === 'video' || form.jobType === 'writing' || form.jobType === 'marketing' ? undefined : 'span-2'}
        />
        {form.jobType === 'marketing' && (
          <>
            <TextField label="대금 지급 예정일 (선택)" type="date" value={form.paymentExpectedDate}
              onChange={(e) => set('paymentExpectedDate', e.target.value)} hint="계약에서 정한 지급 예정일을 기록해요." />
            <SelectField label="마케팅 유형 (선택)" value={form.marketingType} fieldClassName="span-2"
              onChange={(e) => set('marketingType', e.target.value as FormState['marketingType'])}
              options={[{ value: '', label: '선택 안 함' }, { value: 'social', label: 'SNS 채널 운영' },
                { value: 'performance', label: '퍼포먼스 마케팅' }, { value: 'content', label: '콘텐츠 마케팅' },
                { value: 'brand', label: '브랜드 마케팅' }, { value: 'seo', label: '검색·SEO 마케팅' },
                { value: 'influencer', label: '인플루언서 마케팅' }, { value: 'other', label: '기타' }]} />
            <TextField label="업무 범위 및 산출물 (선택)" placeholder="예: 인스타그램 게시물 8건 제작 및 채널 운영"
              value={form.videoDeliverables} onChange={(e) => set('videoDeliverables', e.target.value)} maxLength={500} fieldClassName="span-2" />
            <label className="checkbox span-2">
              <input type="checkbox" checked={form.adIncluded} onChange={(e) => set('adIncluded', e.target.checked)} />
              <span>광고 집행 업무 포함</span>
            </label>
            {form.adIncluded && <>
              <AmountField label="광고 집행 예산 (선택)" value={form.adBudget} onChange={(v) => set('adBudget', v)} />
              <SelectField label="광고비 부담 방식 (선택)" value={form.adCostResponsibility}
                onChange={(e) => set('adCostResponsibility', e.target.value as FormState['adCostResponsibility'])}
                options={[{ value: '', label: '선택 안 함' }, { value: 'client', label: '거래처 직접 결제' },
                  { value: 'reimbursed', label: '마케터 선결제 후 거래처 정산' }, { value: 'included', label: '계약 금액에 광고비 포함' },
                  { value: 'unknown', label: '미확인' }]} />
              <p className="field-hint span-2">광고 집행 비용과 마케터의 용역비를 구분하여 기록해요.</p>
            </>}
            <TextField label="성과 목표(KPI) (선택)" placeholder="예: ROAS 300%, 팔로워 1,000명 증가"
              value={form.marketingKpi} onChange={(e) => set('marketingKpi', e.target.value)} maxLength={500} fieldClassName="span-2" />
            <SelectField label="성과 보장 의무" value={form.performanceObligation} fieldClassName="span-2"
              onChange={(e) => set('performanceObligation', e.target.value as FormState['performanceObligation'])}
              options={[{ value: 'none', label: '성과 보장 의무 없음' }, { value: 'required', label: '계약상 성과 달성 의무 있음' },
                { value: 'unknown', label: '미확인 / 계약서 확인 필요' }]} />
          </>
        )}
        {form.jobType === 'writing' && (
          <>
            <TextField label="대금 지급 예정일 (선택)" type="date" value={form.paymentExpectedDate}
              onChange={(e) => set('paymentExpectedDate', e.target.value)} hint="계약에서 정한 지급 예정일을 기록해요." />
            <SelectField label="작성 유형 (선택)" value={form.writingType}
              onChange={(e) => set('writingType', e.target.value as FormState['writingType'])}
              options={[
                { value: '', label: '선택 안 함' }, { value: 'blog_social', label: '블로그·SNS 콘텐츠' },
                { value: 'article', label: '기사·칼럼' }, { value: 'copywriting', label: '광고 카피라이팅' },
                { value: 'script', label: '대본·시나리오' }, { value: 'other', label: '기타' },
              ]} />
            <TextField label="원고 분량·수량 (선택)" placeholder="예: 2,000자 × 3편" value={form.videoDeliverables}
              onChange={(e) => set('videoDeliverables', e.target.value)} maxLength={500} />
            <TextField label="원고 활용 범위 (선택)" placeholder="예: 기업 공식 블로그 게시, 2차 활용 불가"
              value={form.videoUsageScope} onChange={(e) => set('videoUsageScope', e.target.value)} maxLength={500}
              fieldClassName="span-2" />
          </>
        )}
        {form.jobType === 'video' && (
          <>
            <TextField
              label="대금 지급 예정일 (선택)"
              type="date"
              value={form.paymentExpectedDate}
              onChange={(e) => set('paymentExpectedDate', e.target.value)}
              hint="계약에서 정한 지급 예정일을 기록해요."
            />
            <div className={`video-collaboration-fields span-2${form.collaborationType === 'ppl' ? ' is-ppl' : ''}`}>
            <TextField
              label="영상 형식·개수 (선택)"
              placeholder="예: 롱폼 1편, 숏폼 2편"
              value={form.videoDeliverables}
              onChange={(e) => set('videoDeliverables', e.target.value)}
              maxLength={500}
            />
            <SelectField
              label="협업 유형 (선택)"
              options={[
                { value: '', label: '선택 안 함' },
                { value: 'branded', label: '브랜디드 콘텐츠' },
                { value: 'ppl', label: 'PPL' },
              ]}
              value={form.collaborationType}
              onChange={(e) => set('collaborationType', e.target.value as FormState['collaborationType'])}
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
            </div>
            <TextField
              label="영상 활용 범위 (선택)"
              placeholder="예: 자사 채널 1년, 광고 재사용 별도 협의"
              value={form.videoUsageScope}
              onChange={(e) => set('videoUsageScope', e.target.value)}
              maxLength={500}
              fieldClassName="span-2"
            />
          </>
        )}
        <TextField
          label="포함 수정 횟수"
          inputMode="numeric"
          value={form.includedRevisions}
          onChange={(e) => set('includedRevisions', e.target.value.replace(/\D/g, '').slice(0, 2))}
          hint="비워 두면 수정 요청 카운터를 쓰지 않아요. 계약서를 연결하면 확인한 값이 들어와요."
        />
        {!project && (
          <label className="checkbox span-2">
            <input type="checkbox" checked={form.useTemplate} onChange={(e) => set('useTemplate', e.target.checked)} />
            <span>직업군에 맞는 기본 단계로 시작하기 (만든 뒤 자유롭게 고칠 수 있어요)</span>
          </label>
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

export function NewProjectDialog({ defaultJobType, onClose }: { defaultJobType: JobType; onClose: () => void }) {
  return (
    <ProjectFormDialog
      title="새 프로젝트"
      onClose={onClose}
      initial={{
        name: '',
        clientChoice: '',
        newClientName: '',
        jobType: defaultJobType,
        contractEffectiveDate: '',
        videoDeliverables: '',
        writingType: '',
        marketingType: '', adIncluded: false, adBudget: '', adCostResponsibility: '', marketingKpi: '', performanceObligation: 'unknown',
        collaborationType: '',
        pplExposureMinutes: '',
        paymentExpectedDate: '',
        videoUsageScope: '',
        startDate: '',
        dueDate: '',
        draftDeliveryDate: '',
        draftDeliveryExempt: false,
        amount: '',
        status: 'active',
        useTemplate: false,
        includedRevisions: '',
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
        contractEffectiveDate: project.contract_effective_date ?? '',
        videoDeliverables: project.video_deliverables ?? '',
        writingType: project.writing_type ?? '',
        marketingType: project.marketing_type ?? '', adIncluded: project.ad_included ?? false,
        adBudget: project.ad_budget ?? '', adCostResponsibility: project.ad_cost_responsibility ?? '',
        marketingKpi: project.marketing_kpi ?? '', performanceObligation: project.performance_obligation ?? 'unknown',
        collaborationType: project.collaboration_type ?? '',
        pplExposureMinutes: project.ppl_exposure_minutes == null ? '' : String(project.ppl_exposure_minutes),
        paymentExpectedDate: project.payment_expected_date ?? '',
        videoUsageScope: project.video_usage_scope ?? '',
        startDate: project.start_date ?? '',
        dueDate: project.due_date ?? '',
        draftDeliveryDate: project.draft_delivery_date ?? '',
        draftDeliveryExempt: project.draft_delivery_exempt ?? false,
        amount: project.contract_amount === '0' ? '' : project.contract_amount,
        status: project.status,
        useTemplate: false,
        includedRevisions: project.included_revisions == null ? '' : String(project.included_revisions),
      }}
    />
  )
}
