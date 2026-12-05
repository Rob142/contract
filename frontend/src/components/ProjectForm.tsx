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
import { JOB_TYPE_LABELS } from '../lib/format'
import { AmountField } from './AmountField'
import { Dialog, confirmDiscard } from './Dialog'
import { SelectField, TextField } from './Field'

const NEW_CLIENT = '__new__'
const JOB_OPTIONS = [{ value: '', label: '프로젝트 직업군 선택' }, ...Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))]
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
  startDate: string
  dueDate: string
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
  if (!f.jobType) errors.job_type = '프로젝트 직업군을 선택해 주세요.'
  if (f.clientChoice === NEW_CLIENT && !f.newClientName.trim()) errors.client = '거래처 이름을 입력해 주세요.'
  if (!f.clientChoice) errors.client = '거래처를 선택해 주세요.'
  if (f.startDate && f.dueDate && f.dueDate < f.startDate) errors.due_date = '최종 납기는 시작일 이후여야 해요.'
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
  const tasks = useTasks(project?.id ?? '', !!project && project.job_type === 'photography')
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

  const close = () => {
    if (confirmDiscard(JSON.stringify(form) !== JSON.stringify(initial))) onClose()
  }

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
    if (changedShootDate && (tasks.isPending || tasks.isError)) return

    const common = {
      name: form.name.trim(),
      job_type: form.jobType || null,
      specialty: form.jobType === 'translation' ? form.specialty || null : null,
      start_date: form.startDate || null,
      due_date: form.dueDate || null,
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
      <button type="button" className="btn btn-secondary" onClick={close}>
        취소
      </button>
      <button type="submit" form="project-form" className="btn btn-primary" disabled={mutation.isPending || (changedShootDate && (tasks.isPending || tasks.isError))}>
        {mutation.isPending ? '저장 중…' : project ? '저장' : '프로젝트 만들기'}
      </button>
    </>
  )

  return (
    <Dialog open onClose={close} title={title} footer={footer}>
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
          onChange={(e) => { const job = e.target.value as JobType; setForm((current) => ({ ...current, jobType: job, specialty: job === 'translation' ? current.specialty || 'translation' : '' })) }}
          error={errors.job_type ?? serverErrors.job_type}
        />
        {form.jobType === 'translation' && <SelectField
          label="번역·통역 세부 유형"
          options={[...(project && !project.specialty ? [{ value: '', label: '세부 유형 미설정 (기존 프로젝트)' }] : []), { value: 'translation', label: '번역' }, { value: 'interpretation', label: '통역' }]}
          value={form.specialty}
          onChange={(e) => set('specialty', e.target.value as 'translation' | 'interpretation')}
          hint="통역을 선택하면 의뢰서·실시 시간 도구가 기본 표시됩니다. 기존 프로젝트는 자동 변경되지 않습니다."
        />}
        <TextField label="시작일" type="date" value={form.startDate} onChange={(e) => set('startDate', e.target.value)} />
        <TextField
          label="최종 납기"
          type="date"
          value={form.dueDate}
          min={form.startDate || undefined}
          onChange={(e) => set('dueDate', e.target.value)}
          error={errors.due_date}
        />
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

export function NewProjectDialog({ defaultJobType, onClose }: { defaultJobType: JobType | null; onClose: () => void }) {
  return (
    <ProjectFormDialog
      title="새 프로젝트"
      onClose={onClose}
      initial={{
        name: '',
        clientChoice: '',
        newClientName: '',
        jobType: defaultJobType ?? '',
        specialty: defaultJobType === 'translation' ? 'translation' : '',
        startDate: '',
        dueDate: '',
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
        startDate: project.start_date ?? '',
        dueDate: project.due_date ?? '',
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
