import { useState, type FormEvent } from 'react'

import { ApiError } from '../api/client'
import { messageOf } from '../api/messages'
import {
  useAddChecklistItem,
  useDeleteChecklistItem,
  useDeleteTask,
  useMoveTask,
  useProject,
  useTasks,
  useToggleChecklistItem,
  useUpdateTask,
  type Task,
  type TaskStatus,
  type TaskUpdate,
} from '../api/projects'
import { addDaysIso, formatFullDate, localDateOf } from '../lib/format'
import { showToast } from '../lib/toast'
import { Dialog, confirmDiscard } from './Dialog'
import { SelectField, TextField } from './Field'

export const STATUS_LABELS: Record<TaskStatus, string> = { todo: '할 일', doing: '진행 중', done: '완료' }
const STATUS_OPTIONS = (Object.keys(STATUS_LABELS) as TaskStatus[]).map((value) => ({
  value,
  label: STATUS_LABELS[value],
}))

/** 작업 상세: 제목·라벨·마감일 수정, 상태 이동(터치 기기에서 칸반 이동 대신), 체크리스트, 삭제 */
export function TaskDialog({ task, onClose }: { task: Task; onClose: () => void }) {
  const projectId = task.project_id
  const update = useUpdateTask(projectId)
  const move = useMoveTask(projectId)
  const remove = useDeleteTask(projectId)
  const addItem = useAddChecklistItem(projectId, task.id)
  const toggleItem = useToggleChecklistItem(projectId, task.id)
  const deleteItem = useDeleteChecklistItem(projectId, task.id)

  const [baseline, setBaseline] = useState(task)
  const [reloading, setReloading] = useState(false)
  const [reloadError, setReloadError] = useState<unknown>(null)
  const [title, setTitle] = useState(task.title)
  const [memo, setMemo] = useState(task.memo ?? '')
  const [label, setLabel] = useState(task.label ?? '')
  const [dueDate, setDueDate] = useState(task.due_date ?? '')
  const [predecessor, setPredecessor] = useState(task.depends_on_task_id ?? '')
  const [shiftDependents, setShiftDependents] = useState(false)
  const tasks = useTasks(projectId)
  const allTasks = tasks.data ?? []
  const descendants = new Set<string>()
  let frontier = [task.id]
  while (frontier.length) {
    const next = allTasks.filter((item) => item.depends_on_task_id && frontier.includes(item.depends_on_task_id))
    frontier = next.map((item) => item.id).filter((id) => !descendants.has(id))
    frontier.forEach((id) => descendants.add(id))
  }
  const hasShootBasedDependent = allTasks.some((item) => descendants.has(item.id) && item.shoot_offset_days != null)
  // 사진 프로젝트: 마감일을 촬영일 + N일로 정한다 (빈 값이면 직접 정한 마감일)
  const project = useProject(projectId)
  const isPhoto = project.data?.job_type === 'photography'
  const shootDate = project.data?.shoot_date ?? null
  const initialOffset = baseline.shoot_offset_days == null ? '' : String(baseline.shoot_offset_days)
  const [offset, setOffset] = useState(initialOffset)
  const useShoot = offset !== '' && offset !== '-'
  const shootDue = useShoot && shootDate ? addDaysIso(shootDate, Number(offset)) : null
  const nextDueDate = shootDue ?? dueDate
  const scheduleEdited = offset !== initialOffset || (!useShoot && dueDate !== (baseline.due_date ?? ''))
  const dueShift = scheduleEdited && baseline.due_date && nextDueDate
    ? Math.round((Date.parse(nextDueDate) - Date.parse(baseline.due_date)) / 86_400_000)
    : 0
  const [newItem, setNewItem] = useState('')
  const [confirmDelete, setConfirmDelete] = useState(false)

  const changes: Omit<TaskUpdate, 'version' | 'shift_dependents'> = {}
  if (title.trim() !== baseline.title) changes.title = title.trim()
  if (memo.trim() !== (baseline.memo ?? '')) changes.memo = memo.trim() || null
  if (label.trim() !== (baseline.label ?? '')) changes.label = label.trim() || null
  if (predecessor !== (baseline.depends_on_task_id ?? '')) changes.depends_on_task_id = predecessor || null
  if (useShoot && offset !== initialOffset) changes.shoot_offset_days = Number(offset)
  if (!useShoot && dueDate !== (baseline.due_date ?? '')) changes.due_date = dueDate || null
  if (offset === '' && initialOffset !== '') changes.shoot_offset_days = null
  const dirty = Object.keys(changes).length > 0
  const conflict = update.error instanceof ApiError && update.error.status === 409 && update.error.code === 'version_conflict'
  const canSave = dirty && Boolean(title.trim()) && offset !== '-' && !update.isPending && !move.isPending && !conflict

  const reloadLatest = async () => {
    setReloading(true)
    setReloadError(null)
    try {
      const result = await tasks.refetch({ throwOnError: true })
      const latest = result.data?.find((item) => item.id === task.id)
      if (!latest) throw new ApiError(404, 'not_found', 'task not found')
      if (changes.title === undefined) setTitle(latest.title)
      if (changes.memo === undefined) setMemo(latest.memo ?? '')
      if (changes.label === undefined) setLabel(latest.label ?? '')
      if (changes.depends_on_task_id === undefined) setPredecessor(latest.depends_on_task_id ?? '')
      if (changes.due_date === undefined) setDueDate(latest.due_date ?? '')
      if (changes.due_date === undefined && changes.shoot_offset_days === undefined) {
        setOffset(latest.shoot_offset_days == null ? '' : String(latest.shoot_offset_days))
      }
      setShiftDependents(false)
      setBaseline(latest)
      update.reset()
    } catch (err) {
      setReloadError(err)
    } finally {
      setReloading(false)
    }
  }
  // 저장 안 한 제목·분류·마감일 또는 아직 추가하지 않은 체크리스트 입력이 있으면 닫기 전에 묻는다
  const close = () => {
    if (reloading || update.isPending || move.isPending || remove.isPending || addItem.isPending || toggleItem.isPending || deleteItem.isPending) return
    if (confirmDiscard(dirty || newItem.trim() !== '')) onClose()
  }
  const error = update.error ?? move.error ?? remove.error ?? addItem.error ?? toggleItem.error ?? deleteItem.error

  const onSave = (e: FormEvent) => {
    e.preventDefault()
    if (!canSave) return
    update.mutate(
      {
        id: task.id,
        ...changes,
        ...(shiftDependents && dueShift && !hasShootBasedDependent ? { shift_dependents: true } : {}),
        version: baseline.version,
      },
      {
        onSuccess: () => {
          showToast('작업을 저장했어요.')
          onClose()
        },
      },
    )
  }

  const onAddItem = (e: FormEvent) => {
    e.preventDefault()
    const content = newItem.trim()
    if (!content) return
    addItem.mutate(content, { onSuccess: () => setNewItem('') })
  }

  const done = task.checklist.filter((i) => i.is_done).length

  const footer = (
    <>
      <button
        type="button"
        className="btn btn-danger-text"
        disabled={remove.isPending}
        onClick={() =>
          confirmDelete
            ? remove.mutate(task.id, {
                onSuccess: () => {
                  showToast('작업을 삭제했어요.', { tone: 'info' })
                  onClose()
                },
              })
            : setConfirmDelete(true)
        }
      >
        {confirmDelete ? '정말 삭제할까요?' : '작업 삭제'}
      </button>
      <span className="spacer" />
      <button type="button" className="btn btn-secondary" onClick={close}>
        닫기
      </button>
      <button type="submit" form="task-form" className="btn btn-primary" disabled={!canSave}>
        {update.isPending ? '저장 중…' : '작업 정보 저장'}
      </button>
    </>
  )

  return (
    <Dialog open onClose={close} title="작업 상세" variant="drawer" footer={footer}>
      <form id="task-form" className="form-grid" onSubmit={onSave} inert={reloading} noValidate>
        <TextField
          label="작업명"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={200}
          error={title.trim() ? undefined : '작업명을 입력해 주세요.'}
          fieldClassName="span-2"
        />
        <TextField label="분류" placeholder="디자인, 납품 등" value={label} onChange={(e) => setLabel(e.target.value)} maxLength={20} />
        <label className="field span-2"><span className="field-label">작업 메모</span><textarea className="input" value={memo} maxLength={5000} rows={4} onChange={(e) => setMemo(e.target.value)} /></label>
        <TextField
          label="마감일"
          type="date"
          value={shootDue ?? dueDate}
          disabled={useShoot}
          onChange={(e) => setDueDate(e.target.value)}
          hint={useShoot ? (shootDate ? '촬영일 기준으로 정해져요.' : '촬영일을 정하면 그 기준으로 채워져요.') : undefined}
        />
        {isPhoto && (
          <TextField
            label="촬영일 기준 (일)"
            inputMode="numeric"
            placeholder="예: 14 (촬영 후 14일)"
            value={offset}
            onChange={(e) => setOffset(e.target.value.replace(/[^\d-]/g, '').replace(/(?!^)-/g, '').slice(0, 4))}
            hint={
              shootDate
                ? `촬영일 ${formatFullDate(shootDate)}로부터. 0은 촬영 당일, -3은 3일 전. 비우면 직접 정한 마감일을 써요.`
                : '프로젝트에 촬영일을 넣으면 그 날짜 기준으로 마감이 정해져요. 비우면 직접 정한 마감일을 써요.'
            }
          />
        )}
        <SelectField
          label="선행 작업"
          value={predecessor}
          onChange={(e) => setPredecessor(e.target.value)}
          options={[{ value: '', label: '연결 안 함' }, ...allTasks
            .filter((item) => item.id !== task.id && !descendants.has(item.id))
            .map((item) => ({ value: item.id, label: item.title }))]}
          fieldClassName="span-2"
        />
        {dueShift !== 0 && descendants.size > 0 && <div className="span-2 alert" role="status">
          <strong>마감 변경 영향: {dueShift > 0 ? `+${dueShift}` : dueShift}일</strong>
          <ul>{allTasks.filter((item) => descendants.has(item.id)).map((item) => <li key={item.id}>
            {item.title}: {item.due_date ?? '마감 없음'} → {item.due_date ? addDaysIso(item.due_date, dueShift) : '마감 없음'}
          </li>)}</ul>
          <label className="checkbox"><input type="checkbox" checked={shiftDependents && !hasShootBasedDependent} disabled={hasShootBasedDependent} onChange={(e) => setShiftDependents(e.target.checked)} /> 후속 작업 마감도 함께 이동</label>
          {hasShootBasedDependent && <p className="field-hint">촬영일 기준 작업이 있어 함께 이동할 수 없습니다. 해당 작업은 촬영일에서 조정해 주세요.</p>}
          <p className="field-hint">고객과 확정한 공유 일정은 자동으로 바뀌지 않습니다. 프로젝트 일정에서 변경안을 보내 고객에게 다시 확인받으세요.</p>
        </div>}
        <SelectField
          label="상태"
          options={STATUS_OPTIONS}
          value={task.status}
          disabled={move.isPending || update.isPending}
          onChange={(e) => {
            const status = STATUS_OPTIONS.find((option) => option.value === e.target.value)?.value
            if (!status) return
            move.mutate({ taskId: task.id, status, index: Number.MAX_SAFE_INTEGER }, {
              onSuccess: (movedTasks) => {
                const moved = movedTasks.find((item) => item.id === task.id)
                // A move can advance the version without changing the form's editable fields.
                if (moved && moved.title === baseline.title && moved.memo === baseline.memo &&
                  moved.label === baseline.label && moved.due_date === baseline.due_date &&
                  moved.shoot_offset_days === baseline.shoot_offset_days &&
                  moved.depends_on_task_id === baseline.depends_on_task_id) {
                  setBaseline(moved)
                }
              },
            })
          }}
          hint={
            <span role="status">
              {move.isPending
                ? '상태를 저장하는 중…'
                : move.isSuccess
                  ? `‘${STATUS_LABELS[task.status]}’ 상태로 저장했어요.`
                  : task.status === 'done' && task.completed_at
                    ? `${formatFullDate(localDateOf(task.completed_at))}에 완료로 기록했어요. 상태 변경은 바로 저장돼요.`
                    : '상태 변경은 바로 저장돼요.'}
            </span>
          }
          fieldClassName="span-2"
        />
      </form>

      <section className="checklist" aria-labelledby="checklist-title">
        <h3 id="checklist-title">
          체크리스트 <span className="muted">{task.checklist.length > 0 && `${done} / ${task.checklist.length}`}</span>
        </h3>
        {task.status === 'doing' && (
          <p className="field-hint" role="status">
            항목을 모두 체크하면 자동으로 완료 열로 이동해요.
          </p>
        )}
        {task.checklist.length > 0 && (
          <ul>
            {task.checklist.map((item) => (
              <li key={item.id}>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={item.is_done}
                    disabled={toggleItem.isPending}
                    onChange={(e) => toggleItem.mutate({ id: item.id, is_done: e.target.checked })}
                  />
                  <span className={item.is_done ? 'is-done' : undefined}>{item.content}</span>
                </label>
                <button
                  type="button"
                  className="icon-button fh-btn-danger-trace"
                  aria-label={`${item.content} 삭제`}
                  onClick={() => deleteItem.mutate(item.id)}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        <form className="inline-add" onSubmit={onAddItem}>
          <input
            className="input"
            placeholder="새 항목"
            aria-label="체크리스트 항목"
            value={newItem}
            maxLength={200}
            onChange={(e) => setNewItem(e.target.value)}
          />
          <button type="submit" className="btn btn-secondary" disabled={!newItem.trim() || addItem.isPending}>
            추가
          </button>
        </form>
      </section>

      {error && (
        <div className="alert alert-error" role="alert" style={{ marginTop: 16 }}>
          {conflict ? '다른 화면에서 이 작업을 먼저 수정했어요. 입력한 내용은 그대로 두고 최신 내용을 불러올 수 있어요.' : messageOf(error)}
          {conflict && (
            <div>
              <button type="button" className="btn btn-secondary" disabled={reloading || move.isPending} onClick={() => void reloadLatest()}>
                {reloading ? '불러오는 중…' : '최신 내용 불러오기'}
              </button>
              {reloadError != null && <p>{messageOf(reloadError)}</p>}
            </div>
          )}
        </div>
      )}
    </Dialog>
  )
}
