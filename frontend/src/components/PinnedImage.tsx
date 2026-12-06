import type { MouseEvent } from 'react'

export type PinMark = {
  key: string
  number: number
  /** 이미지 너비·높이에 대한 % (0~100) */
  x: number
  y: number
  label?: string
  resolved?: boolean
  /** 아직 보내지 않은 새 핀 */
  pending?: boolean
}

/**
 * 시안 이미지 위에 번호 핀을 얹어 보여 준다. onPick을 주면 이미지를 눌러 새 핀 자리를 고를 수 있다.
 * 위치를 %로 다뤄서 화면 크기가 달라도 같은 자리에 핀이 찍힌다.
 */
export function PinnedImage({
  src,
  alt,
  pins,
  onPick,
  activeKey,
  onSelect,
}: {
  src: string
  alt: string
  pins: PinMark[]
  onPick?: (x: number, y: number) => void
  activeKey?: string | null
  onSelect?: (key: string) => void
}) {
  const pick = (e: MouseEvent<HTMLDivElement>) => {
    if (!onPick) return
    const box = e.currentTarget.getBoundingClientRect()
    if (box.width === 0 || box.height === 0) return
    const clamp = (v: number) => Math.min(100, Math.max(0, Math.round(v * 100) / 100))
    onPick(clamp(((e.clientX - box.left) / box.width) * 100), clamp(((e.clientY - box.top) / box.height) * 100))
  }

  return (
    <div
      className={onPick ? 'pin-image is-picking' : 'pin-image'}
      onClick={pick}
      role={onPick ? 'group' : undefined}
      tabIndex={onPick ? 0 : undefined}
      aria-label={onPick ? `${alt}에 핀 추가` : undefined}
      onKeyDown={(event) => {
        if (onPick && event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
          event.preventDefault()
          onPick(50, 50)
        }
      }}
    >
      <img src={src} alt={alt} draggable={false} />
      {pins.map((p) => (
        <button
          key={p.key}
          type="button"
          className={[
            'pin-dot',
            p.pending ? 'is-pending' : '',
            p.resolved ? 'is-resolved' : '',
            activeKey === p.key ? 'is-active' : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ left: `${p.x}%`, top: `${p.y}%` }}
          aria-label={`${p.number}번 핀${p.label ? `: ${p.label}` : ''}`}
          title={p.label}
          onClick={(e) => {
            e.stopPropagation()
            onSelect?.(p.key)
          }}
        >
          {p.number}
        </button>
      ))}
    </div>
  )
}
