import { useUpdateMe, type JobType } from '../api/auth'
import { JOB_TYPE_LABELS } from '../lib/format'

export const CREATION_JOB_TYPE_HINT = '이 프로젝트의 업무 종류를 선택해 주세요'
export const CREATION_JOB_TYPE_OPTIONS = [
  { value: '', label: '업무 종류 선택' },
  ...Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label })),
]

export function DefaultJobTypeCheckbox({ checked, onChange }: {
  checked: boolean
  onChange: (checked: boolean) => void
}) {
  return (
    <label className="checkbox span-2">
      <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
      이 직군을 내 기본 직군으로도 저장
    </label>
  )
}

export function useSaveDefaultJobType() {
  const updateMe = useUpdateMe()
  return {
    isPending: updateMe.isPending,
    save: async (jobType: JobType | false) => {
      if (!jobType) return
      try {
        await updateMe.mutateAsync({ job_type: jobType })
      } catch {
        return { defaultJobTypeSaveFailed: true }
      }
    },
  }
}
