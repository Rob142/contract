import { useEffect, useState } from 'react'
import { avatarInitial } from '../lib/format'

export function refreshProfileAvatar() {
  window.dispatchEvent(new Event('profile-avatar-changed'))
}

export function ProfileAvatar({ name, userId, className = '' }: { name: string; userId: string; className?: string }) {
  const [version, setVersion] = useState(0)
  const [missing, setMissing] = useState(false)

  useEffect(() => {
    const refresh = () => { setMissing(false); setVersion((v) => v + 1) }
    refresh()
    window.addEventListener('profile-avatar-changed', refresh)
    return () => window.removeEventListener('profile-avatar-changed', refresh)
  }, [userId])

  return (
    <span className={`avatar ${className}`}>
      {missing ? avatarInitial(name) : (
        <img src={`/api/v1/users/me/avatar?v=${version}`} alt="" onError={() => setMissing(true)} />
      )}
    </span>
  )
}
