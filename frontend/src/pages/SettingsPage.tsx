import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Link, useLocation, useOutletContext } from 'react-router'

import { useLlmStatus, useTestLlm } from '../api/analysis'
import {
  useActivateLlmModel,
  useAddLlmModel,
  useChangePassword,
  useDeleteLlmModel,
  useUpdateMe,
  type JobType,
  type LlmMode,
  type User,
  type UserUpdate,
} from '../api/auth'
import { api, ApiError, fieldErrorsOf } from '../api/client'
import { messageOf } from '../api/messages'
import { SelectField, TextField } from '../components/Field'
import { Dialog } from '../components/Dialog'
import { avatarInitial, JOB_TYPE_EMOJI, JOB_TYPE_LABELS, LLM_MODE_LABELS } from '../lib/format'
import { syncDefaultLlmMode } from '../lib/settingsSync'
import type { components } from '../api/schema'

type ProfessionalProfile = components['schemas']['ProfessionalProfile']
type ProfileDraft = Omit<ProfessionalProfile, 'job_type'> & { job_type: JobType | '' }
type ResidentDraft = { first: string; last: string }

function validProfileUrl(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return true
  if (trimmed.length > 2048 || /\s/.test(trimmed) || !/^https?:\/\//i.test(trimmed)) return false
  try {
    const url = new URL(trimmed)
    return Boolean(url.hostname) && !url.username && !url.password && url.port !== '0'
  } catch {
    return false
  }
}

async function prepareProfilePhoto(file: File): Promise<string> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 10 * 1024 * 1024) {
    throw new Error('JPG, PNG 또는 WebP 사진을 10MB 이하로 선택해 주세요.')
  }
  let image: ImageBitmap
  try {
    image = await createImageBitmap(file)
  } catch {
    throw new Error('사진을 읽을 수 없어요. 다른 파일을 선택해 주세요.')
  }
  try {
    const scale = Math.min(1, 256 / Math.max(image.width, image.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.width * scale))
    canvas.height = Math.max(1, Math.round(image.height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('사진을 처리할 수 없어요.')
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/jpeg', 0.82)
  } finally {
    image.close()
  }
}

type FormState = {
  name: string
  legal_name: string
  personal_phone: string
  job_type: JobType | ''
  default_llm_mode: LlmMode
  issuer_email: string
  issuer_phone: string
  bank_name: string
  bank_account: string
  bank_account_holder: string
}

const OPTIONAL_TEXT_FIELDS = [
  'issuer_email',
  'issuer_phone',
  'bank_name',
  'bank_account',
  'bank_account_holder',
] as const

const SECTIONS = [
  { id: 'profile', label: '프로필' },
  { id: 'issuer', label: '지급 정보' },
  { id: 'ai', label: 'AI 설정' },
  { id: 'personal', label: '개인정보' },
] as const

const JOB_OPTIONS = Object.entries(JOB_TYPE_LABELS).map(([value, label]) => ({ value, label }))

const MODE_TYPE_OPTIONS = [
  { value: 'commercial', label: '상용 API (외부 전송 시 개인정보 마스킹·동의)' },
  { value: 'local', label: '로컬 LLM (내 추론 서버 · 마스킹 없음)' },
] as const

/** 실행 방식 옵션. 사용할 수 없는 방식은 이름에 상태를 붙여 보여준다. */
function llmOptions(status: ReturnType<typeof useLlmStatus>['data']): Array<{ value: LlmMode; label: string }> {
  const commercial = status?.commercial
  const local = status?.local
  const commercialLabel = LLM_MODE_LABELS.commercial + (commercial && !commercial.available ? ' (미등록)' : '')
  const localLabel = LLM_MODE_LABELS.local + (local && !local.available ? ' (미등록)' : '')
  return [
    { value: 'ask' as const, label: LLM_MODE_LABELS.ask },
    { value: 'commercial' as const, label: commercialLabel },
    { value: 'local' as const, label: localLabel },
  ]
}

function toForm(user: User): FormState {
  return {
    name: user.name,
    legal_name: user.legal_name ?? '',
    personal_phone: user.personal_phone ?? '',
    job_type: user.job_type,
    default_llm_mode: user.default_llm_mode,
    issuer_email: user.issuer_email ?? '',
    issuer_phone: user.issuer_phone ?? '',
    bank_name: user.bank_name ?? '',
    bank_account: user.bank_account ?? '',
    bank_account_holder: user.bank_account_holder ?? '',
  }
}

/** 12 내 정보와 설정 */
export function SettingsPage() {
  const user = useOutletContext<User>()
  const location = useLocation()
  const update = useUpdateMe()
  const llm = useLlmStatus()

  const requestedSection = location.hash === '#security' ? 'personal' : location.hash.slice(1)
  const activeSection = SECTIONS.some((section) => section.id === requestedSection) ? requestedSection : 'profile'
  const [saved, setSaved] = useState(() => toForm(user))
  const [profiles, setProfiles] = useState<ProfileDraft[]>(() => user.profiles)
  const [form, setForm] = useState(saved)
  const [savedProfiles, setSavedProfiles] = useState(() => user.profiles)
  const [primaryProfileId, setPrimaryProfileId] = useState(user.primary_profile_id)
  const [savedPrimaryId, setSavedPrimaryId] = useState(user.primary_profile_id)
  const [profilesVersion, setProfilesVersion] = useState(user.updated_at)
  const [selectedProfileId, setSelectedProfileId] = useState(user.primary_profile_id)
  const [deletingProfileId, setDeletingProfileId] = useState<string | null>(null)
  const [deleteAgreed, setDeleteAgreed] = useState(false)
  const [deleteText, setDeleteText] = useState('')
  const [photoErrors, setPhotoErrors] = useState<Record<string, string>>({})
  const [photosPending, setPhotosPending] = useState<Record<string, boolean>>({})
  const [residentDraft, setResidentDraft] = useState<ResidentDraft | null>(null)
  const photoRequests = useRef<Record<string, number>>({})
  const [prevUserMode, setPrevUserMode] = useState(user.default_llm_mode)
  if (prevUserMode !== user.default_llm_mode) {
    setPrevUserMode(user.default_llm_mode)
    const synced = syncDefaultLlmMode(prevUserMode, user.default_llm_mode, saved, form)
    setSaved(synced.saved)
    setForm(synced.form)
  }
  const [justSaved, setJustSaved] = useState(false)

  const profilesDirty = JSON.stringify(profiles) !== JSON.stringify(savedProfiles) || primaryProfileId !== savedPrimaryId
  const residentDirty = residentDraft !== null
  const residentIncomplete = residentDraft !== null && (residentDraft.first.length !== 6 || residentDraft.last.length !== 7)
  const dirty = profilesDirty || residentDirty || form.default_llm_mode !== saved.default_llm_mode
    || form.legal_name.trim() !== saved.legal_name
    || form.personal_phone.trim() !== saved.personal_phone
  const invalidProfileIndex = profiles.findIndex((profile) => !profile.name.trim() || !profile.job_type)
  const profileIncomplete = invalidProfileIndex !== -1
  const invalidUrlProfileIndex = profiles.findIndex((profile) =>
    (profile.profile_urls ?? []).some((url) => !validProfileUrl(url)),
  )
  const mainJobType = profiles.find((profile) => profile.id === primaryProfileId)?.job_type
  const selectedProfile = profiles.find((profile) => profile.id === selectedProfileId)
  const residentProfile = profiles.find((profile) => profile.id === savedPrimaryId)
  const photoPending = Object.values(photosPending).some(Boolean)
  const serverFieldErrors = fieldErrorsOf(update.error)

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }))
    if (key !== 'default_llm_mode' && key !== 'legal_name' && key !== 'personal_phone') {
      setProfiles((items) => items.map((profile) => (
        profile.id === selectedProfileId ? { ...profile, [key]: value } : profile
      )))
    }
    setJustSaved(false)
  }

  const setProfileField = <K extends 'name' | 'job_type' | 'photo_data_url'>(
    id: string, key: K, value: ProfileDraft[K],
  ) => {
    setProfiles((items) => items.map((profile) => profile.id === id ? { ...profile, [key]: value } : profile))
    if (id === selectedProfileId && key !== 'photo_data_url') {
      setForm((current) => ({ ...current, [key]: value }))
    }
    setJustSaved(false)
  }

  const setProfileUrls = (id: string, urls: string[]) => {
    setProfiles((items) => items.map((profile) => profile.id === id ? { ...profile, profile_urls: urls } : profile))
    setJustSaved(false)
  }

  const setPhoto = async (profileId: string, file: File) => {
    const request = (photoRequests.current[profileId] ?? 0) + 1
    photoRequests.current[profileId] = request
    setPhotosPending((pending) => ({ ...pending, [profileId]: true }))
    setPhotoErrors((errors) => ({ ...errors, [profileId]: '' }))
    try {
      const photo = await prepareProfilePhoto(file)
      if (photoRequests.current[profileId] === request) setProfileField(profileId, 'photo_data_url', photo)
    } catch (error) {
      if (photoRequests.current[profileId] === request) {
        setPhotoErrors((errors) => ({ ...errors, [profileId]: error instanceof Error ? error.message : '사진을 읽을 수 없어요.' }))
      }
    } finally {
      if (photoRequests.current[profileId] === request) {
        setPhotosPending((pending) => ({ ...pending, [profileId]: false }))
      }
    }
  }

  const profileName = (profile: ProfileDraft, index: number) => {
    if (!profile.job_type) return '새 프로필'
    const matching = profiles.filter((item) => item.job_type === profile.job_type)
    const suffix = matching.length > 1 ? ` ${profiles.slice(0, index + 1).filter((item) => item.job_type === profile.job_type).length}` : ''
    return `${JOB_TYPE_EMOJI[profile.job_type]} ${JOB_TYPE_LABELS[profile.job_type]}${suffix}`
  }

  const profileOptionName = (profile: ProfileDraft, index: number) => {
    const name = profile.name.trim() || '이름 미입력'
    const matching = profiles.filter((item) => (item.name.trim() || '이름 미입력') === name)
    const suffix = matching.length > 1
      ? ` ${profiles.slice(0, index + 1).filter((item) => (item.name.trim() || '이름 미입력') === name).length}`
      : ''
    const job = profile.job_type ? ` | ${JOB_TYPE_EMOJI[profile.job_type]} ${JOB_TYPE_LABELS[profile.job_type]}` : ''
    return `${name}${suffix}${job}${profile.id === primaryProfileId ? ' (메인)' : ''}`
  }

  const selectProfile = (id: string) => {
    const selected = profiles.find((profile) => profile.id === id)
    if (!selected) return
    setSelectedProfileId(id)
    setForm((current) => ({
      ...current,
      name: selected.name,
      job_type: selected.job_type,
      issuer_email: selected.issuer_email ?? '',
      issuer_phone: selected.issuer_phone ?? '',
      bank_name: selected.bank_name ?? '',
      bank_account: selected.bank_account ?? '',
      bank_account_holder: selected.bank_account_holder ?? '',
    }))
  }

  const closeDeleteDialog = () => {
    setDeletingProfileId(null)
    setDeleteAgreed(false)
    setDeleteText('')
  }

  const deleteProfile = () => {
    if (!deletingProfileId || !deleteAgreed || deleteText !== '삭제' || update.isPending) return
    if (deletingProfileId === primaryProfileId || deletingProfileId === savedPrimaryId) return
    if (selectedProfileId === deletingProfileId) selectProfile(primaryProfileId)
    photoRequests.current[deletingProfileId] = (photoRequests.current[deletingProfileId] ?? 0) + 1
    setPhotosPending((pending) => ({ ...pending, [deletingProfileId]: false }))
    setProfiles((items) => items.filter((profile) => profile.id !== deletingProfileId))
    setJustSaved(false)
    closeDeleteDialog()
  }

  const addProfile = () => {
    if (profiles.length >= 20) return
    const primary = profiles.find((profile) => profile.id === primaryProfileId)!
    const next: ProfileDraft = {
      ...primary,
      id: crypto.randomUUID(),
      label: `프로필 ${profiles.length + 1}`,
      name: '',
      job_type: '',
      photo_data_url: null,
      profile_urls: [],
      issuer_name: null,
      issuer_display_name: null,
      issuer_display_name_auto: true,
      issuer_contact: null,
      issuer_email: null,
      issuer_phone: null,
      bank_name: null,
      bank_account: null,
      bank_account_holder: null,
    }
    setProfiles((items) => [...items, next])
    setSelectedProfileId(next.id)
    setForm((current) => ({
      ...current,
      name: next.name,
      job_type: next.job_type,
      issuer_email: next.issuer_email ?? '',
      issuer_phone: next.issuer_phone ?? '',
      bank_name: next.bank_name ?? '',
      bank_account: next.bank_account ?? '',
      bank_account_holder: next.bank_account_holder ?? '',
    }))
    setJustSaved(false)
  }

  const copyMainIssuer = () => {
    const primary = profiles.find((profile) => profile.id === primaryProfileId)
    if (!primary || selectedProfileId === primaryProfileId) return
    const issuer = {
      issuer_email: primary.issuer_email ?? null,
      issuer_phone: primary.issuer_phone ?? null,
      bank_name: primary.bank_name ?? null,
      bank_account: primary.bank_account ?? null,
      bank_account_holder: primary.bank_account_holder ?? null,
    }
    setProfiles((items) => items.map((profile) => (
      profile.id === selectedProfileId ? { ...profile, ...issuer } : profile
    )))
    setForm((current) => ({
      ...current,
      issuer_email: issuer.issuer_email ?? '',
      issuer_phone: issuer.issuer_phone ?? '',
      bank_name: issuer.bank_name ?? '',
      bank_account: issuer.bank_account ?? '',
      bank_account_holder: issuer.bank_account_holder ?? '',
    }))
    setJustSaved(false)
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (!dirty || profileIncomplete || invalidUrlProfileIndex !== -1 || residentIncomplete || photoPending) return
    const changes: UserUpdate = {}
    if (form.default_llm_mode !== saved.default_llm_mode) changes.default_llm_mode = form.default_llm_mode
    if (form.legal_name.trim() !== saved.legal_name) changes.legal_name = form.legal_name.trim() || null
    if (form.personal_phone.trim() !== saved.personal_phone) changes.personal_phone = form.personal_phone.trim() || null
    if (profilesDirty || residentDirty) {
      changes.profiles = profiles.map((profile) => {
        const cleaned: ProfessionalProfile = { ...profile, job_type: profile.job_type as JobType, name: profile.name.trim(), label: profile.label.trim() }
        for (const key of OPTIONAL_TEXT_FIELDS) cleaned[key] = profile[key]?.trim() || null
        cleaned.profile_urls = (profile.profile_urls ?? []).map((url) => url.trim()).filter(Boolean)
        return residentDraft && profile.id === primaryProfileId
          ? { ...cleaned, resident_number: residentDraft.first + residentDraft.last }
          : cleaned
      })
      changes.primary_profile_id = primaryProfileId
      changes.profiles_version = profilesVersion
    }
    update.mutate(changes, {
      onSuccess: (next) => {
        const fresh = toForm(next)
        setSaved(fresh)
        const selected = next.profiles.find((profile) => profile.id === selectedProfileId) ?? next.profiles[0]
        setProfiles(next.profiles)
        setSavedProfiles(next.profiles)
        setPrimaryProfileId(next.primary_profile_id)
        setSavedPrimaryId(next.primary_profile_id)
        setProfilesVersion(next.updated_at)
        setResidentDraft(null)
        setForm(selected ? {
          ...fresh,
          ...selected,
          issuer_email: selected.issuer_email ?? '',
          issuer_phone: selected.issuer_phone ?? '',
          bank_name: selected.bank_name ?? '',
          bank_account: selected.bank_account ?? '',
          bank_account_holder: selected.bank_account_holder ?? '',
        } : fresh)
        setJustSaved(true)
      },
    })
  }

  return (
    <div className="settings-page">
      <form onSubmit={onSubmit} noValidate>
        <div className="page-head">
          <div>
            <h1 className="page-title">내 정보와 설정</h1>
            <p className="page-desc">프로필, 지급 정보, AI 모델과 개인정보를 관리하세요.</p>
          </div>
          <div className="save-bar">
            <span className="save-status" role="status">
              {update.isError ? '' : photoPending ? '사진을 준비하고 있어요.' : profileIncomplete ? `${profileName(profiles[invalidProfileIndex]!, invalidProfileIndex)}의 이름과 직업군을 입력해 주세요.` : invalidUrlProfileIndex !== -1 ? `${profileName(profiles[invalidUrlProfileIndex]!, invalidUrlProfileIndex)}의 URL을 확인해 주세요.` : residentIncomplete ? '주민등록번호를 앞자리 6자리, 뒷자리 7자리로 입력해 주세요.' : justSaved ? '저장했어요.' : dirty ? '저장하지 않은 변경사항이 있어요.' : ''}
            </span>
            <button type="submit" className="btn btn-primary" disabled={!dirty || profileIncomplete || invalidUrlProfileIndex !== -1 || residentIncomplete || photoPending || update.isPending}>
              {update.isPending ? '저장 중…' : '변경사항 저장'}
            </button>
          </div>
        </div>

        <nav className="settings-tabs" aria-label="설정 섹션">
          {SECTIONS.map((s) => (
            <Link
              key={s.id}
              to={{ pathname: location.pathname, search: location.search, hash: `#${s.id}` }}
              preventScrollReset
              className={activeSection === s.id ? 'active' : undefined}
              aria-current={activeSection === s.id ? 'page' : undefined}
            >
              {s.label}
            </Link>
          ))}
        </nav>

        {update.isError && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 24 }}>
            {messageOf(update.error)}
          </div>
        )}

        <div id="profile" hidden={activeSection !== 'profile'}>
          <div className="settings-profile-list">
            {profiles.map((profile, index) => (
              <section className="card settings-section" key={profile.id} aria-labelledby={`profile-title-${profile.id}`}>
                <div className="between" style={{ gap: 12, flexWrap: 'wrap', marginBottom: 20 }}>
                  <h2 id={`profile-title-${profile.id}`} className="card-title" style={{ margin: 0 }}>
                    {profileName(profile, index)}
                  </h2>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => { setPrimaryProfileId(profile.id); setJustSaved(false) }}
                      disabled={profile.id === primaryProfileId || update.isPending}
                    >
                      {profile.id === primaryProfileId ? '메인 프로필' : '메인 프로필로 설정'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger-text"
                      onClick={() => setDeletingProfileId(profile.id)}
                      disabled={profile.id === primaryProfileId || profile.id === savedPrimaryId || update.isPending}
                      aria-label={`${profileName(profile, index)} 프로필 삭제`}
                      title={profile.id === primaryProfileId || profile.id === savedPrimaryId ? '메인 프로필은 삭제할 수 없어요.' : undefined}
                    >
                      삭제
                    </button>
                  </div>
                </div>
                <div className="profile-head">
                  <span className="avatar avatar-lg">
                    {profile.photo_data_url ? <img className="avatar-image" src={profile.photo_data_url} alt="" /> : avatarInitial(profile.name)}
                  </span>
                  <div>
                    <strong>{profile.name}</strong>
                    {profile.job_type && <span>프리랜서 {JOB_TYPE_LABELS[profile.job_type]}</span>}
                    <div className="profile-photo-actions">
                      <label className="btn btn-secondary btn-sm profile-photo-upload">
                        사진 변경
                        <input
                          type="file"
                          accept="image/jpeg,image/png,image/webp"
                          onChange={(e) => {
                            const file = e.target.files?.[0]
                            e.target.value = ''
                            if (file) void setPhoto(profile.id, file)
                          }}
                        />
                      </label>
                      {profile.photo_data_url && (
                        <button type="button" className="btn btn-danger-text btn-sm" onClick={() => {
                          photoRequests.current[profile.id] = (photoRequests.current[profile.id] ?? 0) + 1
                          setPhotosPending((pending) => ({ ...pending, [profile.id]: false }))
                          setPhotoErrors((errors) => ({ ...errors, [profile.id]: '' }))
                          setProfileField(profile.id, 'photo_data_url', null)
                        }}>
                          사진 삭제
                        </button>
                      )}
                    </div>
                    {photoErrors[profile.id] && <span className="field-error" role="alert">{photoErrors[profile.id]}</span>}
                  </div>
                </div>
                <div className="form-grid">
                  <TextField
                    label="이름"
                    autoComplete="name"
                    value={profile.name}
                    onChange={(e) => setProfileField(profile.id, 'name', e.target.value)}
                    maxLength={50}
                    error={!profile.name.trim() ? '이름을 입력해 주세요.' : profile.id === primaryProfileId ? serverFieldErrors.name : undefined}
                  />
                  <SelectField
                    label="직업군"
                    options={[{ value: '', label: '직업군을 선택해 주세요' }, ...JOB_OPTIONS]}
                    value={profile.job_type}
                    onChange={(e) => setProfileField(profile.id, 'job_type', e.target.value as JobType | '')}
                    error={!profile.job_type ? '직업군을 선택해 주세요.' : undefined}
                  />
                </div>
                <div className="profile-urls">
                  {(profile.profile_urls ?? []).map((url, urlIndex) => (
                    <div className="profile-url-row" key={urlIndex}>
                      <TextField
                        label={`URL ${urlIndex + 1}`}
                        type="url"
                        placeholder="https://example.com"
                        value={url}
                        maxLength={2048}
                        error={!validProfileUrl(url) ? 'http:// 또는 https://로 시작하는 주소를 입력해 주세요.' : undefined}
                        onChange={(e) => {
                          const urls = [...(profile.profile_urls ?? [])]
                          urls[urlIndex] = e.target.value
                          setProfileUrls(profile.id, urls)
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-danger-text"
                        aria-label={`${profileName(profile, index)} URL ${urlIndex + 1} 삭제`}
                        onClick={() => setProfileUrls(profile.id, (profile.profile_urls ?? []).filter((_, i) => i !== urlIndex))}
                      >
                        삭제
                      </button>
                    </div>
                  ))}
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setProfileUrls(profile.id, [...(profile.profile_urls ?? []), ''])}
                  >
                    + URL 추가
                  </button>
                </div>
              </section>
            ))}
            <div className="settings-profile-add">
              <button type="button" className="btn btn-secondary" onClick={addProfile} disabled={profiles.length >= 20}>
                프로필 추가
              </button>
            </div>
            <p className="field-hint" style={{ margin: 0 }}>
              새 프로젝트와 계약 분석에는 메인 프로필의 직업군이 먼저 선택돼요.
            </p>
          </div>
        </div>

        <div hidden={activeSection !== 'issuer'}>
          <section id="issuer" className="card settings-section" aria-labelledby="issuer-title">
            <h2 id="issuer-title" className="card-title">
              지급 정보
            </h2>
            <SelectField
              label="편집할 프로필"
              options={profiles.map((profile, index) => ({ value: profile.id, label: profileOptionName(profile, index) }))}
              value={selectedProfileId}
              onChange={(e) => selectProfile(e.target.value)}
            />
          </section>
          <section className="card settings-section" aria-labelledby="issuer-profile-title" style={{ marginTop: 24 }}>
            <div className="profile-head">
              <span className="avatar avatar-lg">
                {selectedProfile?.photo_data_url
                  ? <img className="avatar-image" src={selectedProfile.photo_data_url} alt="" />
                  : avatarInitial(selectedProfile?.name ?? '')}
              </span>
              <h2 id="issuer-profile-title" className="issuer-profile-name">
                {selectedProfile?.name || '새 프로필'}
                {selectedProfile?.job_type && ` | ${JOB_TYPE_EMOJI[selectedProfile.job_type]} ${JOB_TYPE_LABELS[selectedProfile.job_type]}`}
              </h2>
            </div>
            {selectedProfileId !== primaryProfileId && (
              <div style={{ marginBottom: 20 }}>
                <button type="button" className="btn btn-secondary" onClick={copyMainIssuer}>
                  메인 프로필의 지급 정보 가져오기
                </button>
                <p className="field-hint" style={{ margin: '8px 0 0' }}>
                  연락처와 계좌 정보가 메인 프로필의 정보로 바뀌어요.
                </p>
              </div>
            )}
            <div className="form-grid">
              <TextField
                label="이메일"
                type="email"
                value={form.issuer_email}
                onChange={(e) => set('issuer_email', e.target.value)}
                maxLength={200}
              />
              <TextField
                label="전화번호"
                type="tel"
                value={form.issuer_phone}
                onChange={(e) => set('issuer_phone', e.target.value)}
                maxLength={50}
              />
              <TextField
                label="입금 은행"
                value={form.bank_name}
                onChange={(e) => set('bank_name', e.target.value)}
                maxLength={50}
              />
              <TextField
                label="계좌 번호"
                autoComplete="off"
                value={form.bank_account}
                onChange={(e) => set('bank_account', e.target.value)}
                maxLength={100}
              />
              <TextField
                label="예금주"
                value={form.bank_account_holder}
                onChange={(e) => set('bank_account_holder', e.target.value)}
                maxLength={100}
              />
              {residentProfile && activeSection === 'issuer' && (
                <ResidentNumberFields
                  key={`issuer:${residentProfile.id}:${profilesVersion}`}
                  profile={residentProfile}
                  readOnly
                  onChange={() => {}}
                  onCancel={() => {}}
                />
              )}
            </div>
            <p className="field-hint" style={{ margin: '16px 0 0' }}>
              발행된 인보이스에는 발행 시점의 정보가 유지됩니다.
            </p>
          </section>
        </div>

        <section id="personal" className="card settings-section" aria-labelledby="personal-title" hidden={activeSection !== 'personal'}>
          <h2 id="personal-title" className="card-title">개인정보</h2>
          <div className="form-grid">
            <TextField
              label="본명"
              autoComplete="name"
              value={form.legal_name}
              onChange={(e) => set('legal_name', e.target.value)}
              maxLength={50}
            />
            <TextField
              label="로그인 이메일"
              type="email"
              value={user.email}
              readOnly
              hint="로그인에 쓰는 이메일은 바꿀 수 없어요."
            />
            <TextField
              label="전화번호"
              type="tel"
              autoComplete="tel"
              value={form.personal_phone}
              onChange={(e) => set('personal_phone', e.target.value)}
              maxLength={50}
            />
            {residentProfile && activeSection === 'personal' && (
              <ResidentNumberFields
                key={`${residentProfile.id}:${profilesVersion}`}
                profile={residentProfile}
                draft={residentDraft ?? undefined}
                onChange={(draft) => {
                  setResidentDraft(draft)
                  setJustSaved(false)
                }}
                onCancel={() => setResidentDraft(null)}
              />
            )}
          </div>
        </section>

        <section id="ai" className="card settings-section" aria-labelledby="ai-title" hidden={activeSection !== 'ai'}>
          <div className="between" style={{ marginBottom: 16 }}>
            <h2 id="ai-title" className="card-title" style={{ margin: 0 }}>
              AI 설정
            </h2>
            <div className="badge-group" style={{ gap: 8 }}>
              <span className={llm.data?.commercial?.available ? 'badge badge-green badge-wrap' : 'badge badge-gray badge-wrap'}>
                상용: {llm.data?.commercial?.available ? `${llm.data.commercial.model ?? '연결됨'}` : '미등록'}
              </span>
              <span className={llm.data?.local?.available ? 'badge badge-green badge-wrap' : 'badge badge-gray badge-wrap'}>
                로컬: {llm.data?.local?.available ? `${llm.data.local.model ?? '연결됨'}` : '미등록'}
              </span>
            </div>
          </div>

          <div className="form-grid">
            <TextField
              label="기본 검토 직업군"
              value={mainJobType ? JOB_TYPE_LABELS[mainJobType] : '직업군 미선택'}
              readOnly
              hint="메인 프로필의 직업군을 따라요."
            />
            <SelectField
              label="기본 실행 방식"
              options={llmOptions(llm.data)}
              value={form.default_llm_mode}
              onChange={(e) => set('default_llm_mode', e.target.value as LlmMode)}
            />
          </div>
          <p className="field-hint" style={{ margin: '12px 0 0' }}>
            계약서 분석 화면에서 이 방식이 먼저 선택돼요. &quot;매번 선택&quot;이면 분석할 때마다 고르세요.
          </p>
        </section>
      </form>

      <Dialog
        open={deletingProfileId !== null}
        onClose={closeDeleteDialog}
        title="프로필 삭제"
        footer={
          <>
            <button type="button" className="btn btn-secondary" onClick={closeDeleteDialog}>취소</button>
            <button type="button" className="btn btn-danger" disabled={!deleteAgreed || deleteText !== '삭제'} onClick={deleteProfile}>
              삭제
            </button>
          </>
        }
      >
        <p>이 프로필의 이름, 직업군, 사진과 지급 정보를 삭제합니다. 변경사항 저장을 눌러야 삭제가 완료돼요.</p>
        <label className="checkbox" style={{ marginBottom: 16 }}>
          <input type="checkbox" checked={deleteAgreed} onChange={(e) => setDeleteAgreed(e.target.checked)} />
          <span>프로필 삭제에 동의합니다.</span>
        </label>
        <TextField label="확인을 위해 ‘삭제’를 입력해 주세요" value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
      </Dialog>

      <div hidden={activeSection !== 'ai'}>
        <AiModelManagerSection user={user} />
      </div>

      <div hidden={activeSection !== 'personal'}>
        <SecuritySection />
      </div>
    </div>
  )
}

function ResidentNumberFields({
  profile,
  draft,
  onChange,
  onCancel,
  readOnly = false,
}: {
  profile: ProfileDraft
  draft?: ResidentDraft
  onChange: (draft: ResidentDraft) => void
  onCancel: () => void
  readOnly?: boolean
}) {
  const [editing, setEditing] = useState(!readOnly && (Boolean(draft) || !profile.has_resident_number))
  const [showLast, setShowLast] = useState(false)
  const [revealedNumber, setRevealedNumber] = useState<string | null>(null)
  const [revealError, setRevealError] = useState('')
  const [loading, setLoading] = useState(false)
  const request = useRef<AbortController | null>(null)

  useEffect(() => () => request.current?.abort(), [])

  const changeDraft = (next: ResidentDraft) => {
    if (!next.first && !next.last) onCancel()
    else onChange(next)
  }

  const toggleLast = async (checked: boolean) => {
    request.current?.abort()
    setRevealError('')
    if (!checked) {
      setShowLast(false)
      setRevealedNumber(null)
      setLoading(false)
      return
    }
    if (editing) {
      setShowLast(true)
      return
    }
    const controller = new AbortController()
    request.current = controller
    setLoading(true)
    try {
      const result = await api<{ resident_number: string }>(
        'GET', `/users/me/profiles/${encodeURIComponent(profile.id)}/resident-number`, undefined,
        { signal: controller.signal },
      )
      if (!controller.signal.aborted) {
        setRevealedNumber(result.resident_number)
        setShowLast(true)
      }
    } catch {
      if (!controller.signal.aborted) setRevealError('주민등록번호를 불러오지 못했어요. 다시 시도해 주세요.')
    } finally {
      if (!controller.signal.aborted) setLoading(false)
    }
  }

  const startEditing = () => {
    request.current?.abort()
    setShowLast(false)
    setRevealedNumber(null)
    setRevealError('')
    setLoading(false)
    setEditing(true)
    onChange({ first: '', last: '' })
  }

  const cancelEditing = () => {
    onCancel()
    setShowLast(false)
    setRevealedNumber(null)
    setEditing(!profile.has_resident_number)
  }

  const first = editing ? draft?.first ?? '' : profile.resident_first_six ?? ''
  const last = editing ? draft?.last ?? '' : showLast && revealedNumber
    ? revealedNumber.slice(6)
    : profile.resident_seventh ? `${profile.resident_seventh}******` : ''

  return (
    <div className="span-2">
      <p className="field-hint" style={{ margin: '0 0 12px' }}>
        {readOnly ? '주민등록번호는 모든 프로필에 공통으로 적용되며 개인정보 탭에서 등록하거나 변경할 수 있어요.' : '주민등록번호는 모든 프로필에 공통으로 적용돼요.'}
      </p>
      {profile.resident_number_conflict && (
        <p className="field-error" role="alert">
          여러 프로필에 번호가 저장되어 있어 공통 번호를 정할 수 없어요. 개인정보 탭에서 사용할 번호를 다시 입력해 주세요.
        </p>
      )}
      <div className="form-grid">
        <TextField
          label="주민등록번호 앞자리"
          value={first}
          readOnly={!editing}
          inputMode="numeric"
          autoComplete="off"
          maxLength={6}
          onChange={(e) => changeDraft({ first: e.target.value.replace(/[^0-9]/g, '').slice(0, 6), last: draft?.last ?? '' })}
        />
        <div>
          <TextField
            label="주민등록번호 뒷자리"
            type={editing && !showLast ? 'password' : 'text'}
            value={last}
            readOnly={!editing}
            inputMode="numeric"
            autoComplete="off"
            maxLength={7}
            onChange={(e) => changeDraft({ first: draft?.first ?? '', last: e.target.value.replace(/[^0-9]/g, '').slice(0, 7) })}
          />
          {(profile.has_resident_number || editing) && (
            <label className="checkbox" style={{ marginTop: 10 }}>
              <input type="checkbox" checked={showLast} disabled={loading} onChange={(e) => void toggleLast(e.target.checked)} />
              <span>{loading ? '불러오는 중…' : '뒷번호 보기'}</span>
            </label>
          )}
        </div>
      </div>
      {revealError && <p className="field-error" role="alert">{revealError}</p>}
      {!readOnly && profile.has_resident_number && !editing && (
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={startEditing}>
          주민등록번호 변경
        </button>
      )}
      {profile.has_resident_number && editing && (
        <button type="button" className="btn btn-secondary btn-sm" style={{ marginTop: 12 }} onClick={cancelEditing}>
          번호 변경 취소
        </button>
      )}
    </div>
  )
}

/** AI 모델 추가 및 목록 관리 */
function AiModelManagerSection({ user }: { user: User }) {
  const addModel = useAddLlmModel()
  const activateModel = useActivateLlmModel()
  const deleteModel = useDeleteLlmModel()
  const testLlm = useTestLlm()

  const [mode, setMode] = useState<'commercial' | 'local'>('commercial')
  const [apiBase, setApiBase] = useState('')
  const [apiKey, setApiKey] = useState('')
  const [modelName, setModelName] = useState('')

  const canAdd = modelName.trim() !== '' && !addModel.isPending

  const resetModelFormFeedback = () => {
    if (!testLlm.isIdle) testLlm.reset()
    if (addModel.error) addModel.reset()
  }

  const onTest = () => {
    if (!modelName.trim()) return
    if (addModel.error) addModel.reset()
    testLlm.mutate({
      mode,
      model: modelName.trim(),
      api_base: apiBase.trim() || undefined,
      api_key: apiKey.trim() || undefined,
    })
  }

  const onAdd = (e: FormEvent) => {
    e.preventDefault()
    if (!canAdd) return
    if (!testLlm.isIdle) testLlm.reset()
    addModel.mutate(
      {
        mode,
        model: modelName.trim(),
        api_base: apiBase.trim() || null,
        api_key: apiKey.trim() || null,
      },
      {
        onSuccess: () => {
          setModelName('')
          setApiKey('')
          setApiBase('')
          testLlm.reset()
        },
      },
    )
  }

  const models = user.llm_models ?? []

  return (
    <section className="card settings-section" aria-labelledby="ai-models-title" style={{ marginTop: 24 }}>
      <h2 id="ai-models-title" className="card-title">
        모델 추가 및 관리
      </h2>
      <p className="field-hint" style={{ marginTop: 0, marginBottom: 16 }}>
        Base URL, API Key, Model 이름을 직접 입력해 추가하세요. API 통신 규격(OpenAI 호환, Gemini, Claude, Ollama 등)은 LiteLLM이 자동으로 판별합니다.
      </p>

      <form onSubmit={onAdd} className="form-grid" noValidate style={{ marginBottom: 24 }}>
        <SelectField
          label="실행 구분"
          options={[...MODE_TYPE_OPTIONS]}
          value={mode}
          onChange={(e) => {
            setMode(e.target.value as 'commercial' | 'local')
            resetModelFormFeedback()
          }}
        />
        <TextField
          label="Model (모델명)"
          placeholder="예: gpt-4o, gemini-2.5-flash, qwen2.5:7b"
          value={modelName}
          onChange={(e) => {
            setModelName(e.target.value)
            resetModelFormFeedback()
          }}
          maxLength={200}
        />
        <TextField
          label="Base URL (엔드포인트 주소)"
          placeholder={
            mode === 'local'
              ? '예: http://host.docker.internal:11434 또는 http://localhost:8000/v1'
              : '예: https://api.openai.com/v1 (공식 Gemini·OpenAI·Claude는 비워도 자동 연결)'
          }
          value={apiBase}
          onChange={(e) => {
            setApiBase(e.target.value)
            resetModelFormFeedback()
          }}
          maxLength={500}
        />
        <TextField
          label="API Key"
          type="password"
          autoComplete="new-password"
          placeholder={mode === 'local' ? '필요한 경우에만 입력 (없으면 비워 두세요)' : 'API Key 입력 (예: sk-..., AIza...)'}
          value={apiKey}
          onChange={(e) => {
            setApiKey(e.target.value)
            resetModelFormFeedback()
          }}
          maxLength={500}
        />

        <div className="span-2 between" style={{ marginTop: 4, flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 240px', minWidth: 0 }}>
            {testLlm.isSuccess && (
              <div className="alert alert-success" role="status">
                {testLlm.data.message}
              </div>
            )}
            {testLlm.isError && (
              <div className="alert alert-error" role="alert">
                {messageOf(testLlm.error)}
              </div>
            )}
            {addModel.isError && (
              <div className="alert alert-error" role="alert">
                {messageOf(addModel.error)}
              </div>
            )}
          </div>
          <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={!modelName.trim() || testLlm.isPending}
              onClick={onTest}
            >
              {testLlm.isPending ? '테스트 중…' : '연결 테스트'}
            </button>
            <button type="submit" className="btn btn-primary" disabled={!canAdd}>
              {addModel.isPending ? '추가 중…' : '+ 모델 추가'}
            </button>
          </div>
        </div>
      </form>

      <div style={{ borderTop: '1px solid var(--color-border)', paddingTop: 20 }}>
        <h3 style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>
          등록된 모델 ({models.length})
        </h3>
        {(activateModel.isError || deleteModel.isError) && (
          <div className="alert alert-error" role="alert" style={{ marginBottom: 12 }}>
            {messageOf(activateModel.error ?? deleteModel.error)}
          </div>
        )}
        {models.length === 0 ? (
          <p className="muted" style={{ margin: 0 }}>
            아직 등록된 모델이 없어요. 위에서 사용할 모델을 추가해 주세요.
          </p>
        ) : (
          <ul className="row-list" style={{ listStyle: 'none', padding: 0, margin: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {models.map((item) => (
              <li
                key={item.id}
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  padding: '14px 16px',
                  border: item.is_active ? '1px solid var(--color-primary)' : '1px solid var(--color-border)',
                  borderRadius: 'var(--radius-md)',
                  background: item.is_active ? 'var(--color-primary-soft)' : 'var(--color-surface)',
                }}
              >
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: 0, flex: '1 1 220px', overflowWrap: 'anywhere' }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span className={item.mode === 'local' ? 'badge badge-amber' : 'badge badge-gray'}>
                      {item.mode === 'local' ? '로컬 LLM' : '상용 API'}
                    </span>
                    <strong style={{ fontSize: 15 }}>{item.model}</strong>
                    {item.is_active && <span className="badge badge-green">사용 중</span>}
                  </div>
                  <span className="muted small">
                    Base URL: {item.api_base ?? '(공식 기본 엔드포인트)'} · API Key: {item.has_api_key ? '저장됨 (••••)' : '없음'}
                  </span>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                  {!item.is_active && (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      disabled={activateModel.isPending}
                      onClick={() => {
                        activateModel.reset()
                        deleteModel.reset()
                        activateModel.mutate(item.id)
                      }}
                    >
                      사용하기
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn btn-danger-text btn-sm"
                    disabled={deleteModel.isPending}
                    onClick={() => {
                      activateModel.reset()
                      deleteModel.reset()
                      deleteModel.mutate(item.id)
                    }}
                  >
                    삭제
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="notice" style={{ marginTop: 20 }}>
        <p>상용 모델 전송은 분석할 때마다 확인합니다. API 키는 서버에만 보관되며 화면 응답이나 로그에 노출되지 않습니다.</p>
      </div>
    </section>
  )
}

/** 설정의 "보안": 비밀번호 변경. 바꾸면 다른 기기의 세션은 로그아웃된다. */
function SecuritySection() {
  const change = useChangePassword()
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirmPw, setConfirmPw] = useState('')
  const [done, setDone] = useState(false)

  const tooShort = next !== '' && next.length < 8
  const mismatch = confirmPw !== '' && next !== confirmPw
  const code = change.error instanceof ApiError ? change.error.code : null
  const canSubmit = current !== '' && next.length >= 8 && next === confirmPw && !change.isPending
  const resetPasswordState = () => {
    setDone(false)
    if (change.error) change.reset()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!canSubmit) return
    change.mutate(
      { current_password: current, new_password: next },
      {
        onSuccess: () => {
          setDone(true)
          setCurrent('')
          setNext('')
          setConfirmPw('')
        },
      },
    )
  }

  return (
    <section id="security" className="card settings-section" aria-labelledby="security-title">
      <h2 id="security-title" className="card-title">
        보안
      </h2>
      <form onSubmit={submit} className="form-grid" noValidate>
        <TextField
          label="현재 비밀번호"
          type="password"
          autoComplete="current-password"
          value={current}
          onChange={(e) => {
            setCurrent(e.target.value)
            resetPasswordState()
          }}
          fieldClassName="span-2"
          error={code === 'wrong_password' ? '현재 비밀번호가 올바르지 않아요.' : undefined}
        />
        <TextField
          label="새 비밀번호"
          type="password"
          autoComplete="new-password"
          value={next}
          onChange={(e) => {
            setNext(e.target.value)
            resetPasswordState()
          }}
          error={tooShort ? '8자 이상으로 입력해 주세요.' : code === 'same_password' ? '지금 쓰는 비밀번호와 같아요.' : undefined}
        />
        <TextField
          label="새 비밀번호 확인"
          type="password"
          autoComplete="new-password"
          value={confirmPw}
          onChange={(e) => {
            setConfirmPw(e.target.value)
            resetPasswordState()
          }}
          error={mismatch ? '새 비밀번호와 같지 않아요.' : undefined}
        />
        <div className="security-actions span-2">
          <span className="save-status" role="status">
            {change.isError && code !== 'wrong_password' && code !== 'same_password'
              ? messageOf(change.error)
              : done
                ? '비밀번호를 바꿨어요. 다른 기기에서는 다시 로그인해야 해요.'
                : ''}
          </span>
          <button type="submit" className="btn btn-secondary" disabled={!canSubmit}>
            {change.isPending ? '변경 중…' : '비밀번호 변경'}
          </button>
        </div>
      </form>
      <p className="field-hint" style={{ margin: '16px 0 0' }}>
        비밀번호를 바꾸면 다른 브라우저·기기에서는 다시 로그인해야 해요.
      </p>
    </section>
  )
}
