import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
} from 'react'
import { Link } from 'react-router'
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
} from 'motion/react'
import { ArrowUp } from 'lucide-react'

import { formatWon } from '@/lib/format'

export const CB_EXPO: [number, number, number, number] = [0.16, 1, 0.3, 1]
export const CB_IN_OUT: [number, number, number, number] = [0.65, 0, 0.35, 1]
export const CB_BACK: [number, number, number, number] = [0.22, 1, 0.36, 1]

const fillY = (v: number, max: number) => (1 - Math.min(1, max <= 0 ? 0 : v / max)) * 100

/** 현재 문서의 라이트/다크 테마(data-theme)를 자동 추적한다 */
export function useDocumentTheme(): 'light' | 'dark' {
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    if (typeof document === 'undefined') return 'light'
    return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
  })

  useEffect(() => {
    const html = document.documentElement
    const sync = () => setTheme(html.dataset.theme === 'dark' ? 'dark' : 'light')
    sync()
    const mo = new MutationObserver(sync)
    mo.observe(html, { attributes: true, attributeFilter: ['data-theme', 'class'] })
    return () => mo.disconnect()
  }, [])

  return theme
}

/** 숫자 카운트업 (SSR에서는 최종값을 그대로 출력하고 클라이언트에서 부드럽게 전환한다) */
export function CorbelCount({
  value,
  format,
  duration = 1.0,
  delay = 0,
  className,
}: {
  value: number
  format: (n: number) => string
  duration?: number
  delay?: number
  className?: string
}) {
  const reduce = useReducedMotion()
  const mv = useMotionValue(value)
  const mounted = useRef(false)
  const text = useTransform(mv, (v) => format(v))

  useEffect(() => {
    if (reduce) {
      mv.set(value)
      return
    }
    if (!mounted.current) {
      mounted.current = true
      mv.set(0)
    }
    const ctrl = animate(mv, value, { duration, delay, ease: [0.33, 1, 0.68, 1] })
    return () => ctrl.stop()
  }, [value, duration, delay, reduce, mv])

  return <motion.span className={className}>{text}</motion.span>
}

export function CorbelBadgePill({
  text,
  tone = 'neutral',
  arrow,
}: {
  text: string
  tone?: 'up' | 'down' | 'warn' | 'neutral'
  arrow?: 'up' | 'down'
}) {
  const cls =
    tone === 'up'
      ? 'cb-delta'
      : tone === 'down'
        ? 'cb-delta is-down'
        : tone === 'warn'
          ? 'cb-delta is-warn'
          : 'cb-delta is-neutral'
  return (
    <span className={cls}>
      {arrow && <ArrowUp size={11} strokeWidth={2.4} aria-hidden="true" />}
      {text}
    </span>
  )
}

export function CorbelSegmented<T extends string>({
  items,
  value,
  onChange,
  label,
  small = false,
}: {
  items: { id: T; label: string }[]
  value: T
  onChange: (v: T) => void
  label: string
  small?: boolean
}) {
  const i = Math.max(0, items.findIndex((x) => x.id === value))
  const onKey = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return
    e.preventDefault()
    const n = (i + (e.key === 'ArrowRight' ? 1 : items.length - 1)) % items.length
    const next = items[n]
    if (!next) return
    onChange(next.id)
    e.currentTarget.querySelectorAll('button')[n]?.focus()
  }

  return (
    <div
      role="group"
      aria-label={label}
      onKeyDown={onKey}
      className="cb-well relative inline-grid auto-cols-fr grid-flow-col rounded-full p-[3px]"
    >
      <span
        className="pointer-events-none absolute inset-y-[3px] left-[3px]"
        style={{ width: `calc((100% - 6px) / ${items.length})` }}
        aria-hidden="true"
      >
        <motion.span
          className="block h-full rounded-full bg-[var(--cb-glass-3)] shadow-[0_2px_8px_rgba(20,40,56,.1)] [.cb[data-theme=dark]_&]:bg-white/15"
          initial={false}
          animate={{ x: `${i * 100}%` }}
          transition={{ duration: 0.45, ease: CB_EXPO }}
        />
      </span>
      {items.map((it) => {
        const on = it.id === value
        return (
          <button
            key={it.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(it.id)}
            className={`fh-btn-motion relative z-[1] inline-flex items-center justify-center whitespace-nowrap rounded-full font-semibold ${
              small ? 'h-7 px-3 text-xs' : 'h-8 px-3.5 text-[12.5px]'
            } ${on ? '' : 'cb-muted'}`}
          >
            {it.label}
          </button>
        )
      })}
    </div>
  )
}

export function CorbelKpiTile({
  index,
  tone,
  label,
  valueText,
  numericValue,
  formatValue,
  badge,
  subText,
  linkLabel,
  to,
  onClick,
  active = false,
  visual,
}: {
  index: number
  tone: 'sky' | 'mint' | 'lemon' | 'coral'
  label: string
  valueText: string
  numericValue?: number
  formatValue?: (n: number) => string
  badge?: ReactNode
  subText?: string
  linkLabel?: string
  to?: string
  onClick?: () => void
  active?: boolean
  visual?: ReactNode
}) {
  const activeClass = active ? 'is-cb-active' : ''
  const interactiveCard = Boolean(onClick && !to && !linkLabel)

  const body = (
    <>
      <h2 className="cb-muted text-[12.5px] font-semibold leading-snug">{label}</h2>
      <div className="flex min-h-[52px] items-center justify-between gap-3">
        <div className="grid min-w-0 gap-1.5">
          <p className="whitespace-nowrap text-[24px] font-semibold leading-[1.12] tracking-[-0.025em] max-sm:text-[20px]">
            {numericValue !== undefined && formatValue ? (
              <CorbelCount value={numericValue} format={formatValue} duration={0.9} delay={0.08} />
            ) : (
              valueText
            )}
          </p>
          <p className="cb-faint flex min-h-[20px] flex-wrap items-center gap-1.5 text-[12px]">
            {badge}
            {subText ? <span className="truncate">{subText}</span> : !badge ? <span aria-hidden="true">&nbsp;</span> : null}
          </p>
        </div>
        {visual && (
          <div className="flex h-11 w-[76px] flex-none items-center justify-end max-sm:hidden" aria-hidden="true">
            {visual}
          </div>
        )}
      </div>
      {linkLabel && to && (
        <Link
          to={to}
          className="fh-btn-motion cb-muted mt-auto inline-flex w-full items-center gap-1.5 border-t border-dashed border-[var(--cb-line-2)] pt-2.5 text-left text-[12px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current"
        >
          {linkLabel}
        </Link>
      )}
      {linkLabel && !to && onClick && (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={active}
          className="cb-muted mt-auto inline-flex w-full items-center gap-1.5 border-t border-dashed border-[var(--cb-line-2)] pt-2.5 text-left text-[12px] font-semibold underline decoration-[var(--cb-line-2)] underline-offset-[3px] hover:decoration-current"
        >
          {linkLabel}
        </button>
      )}
    </>
  )

  if (interactiveCard) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        aria-pressed={active}
        className={`cb-tile cb-${tone} ${activeClass} flex min-h-[124px] min-w-0 cursor-pointer flex-col justify-between gap-2.5 px-5 pb-4 pt-[18px] text-left transition-shadow max-sm:min-h-[112px] max-sm:gap-2 max-sm:p-3.5`}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.45, ease: CB_BACK, delay: 0.04 + index * 0.04 }}
      >
        {body}
      </motion.button>
    )
  }

  return (
    <motion.article
      className={`cb-tile cb-${tone} ${activeClass} flex min-h-[124px] min-w-0 flex-col justify-between gap-2.5 px-5 pb-4 pt-[18px] max-sm:min-h-[112px] max-sm:gap-2 max-sm:p-3.5`}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: CB_BACK, delay: 0.04 + index * 0.04 }}
    >
      {body}
    </motion.article>
  )
}

export function CorbelMiniBars({ values }: { values: number[] }) {
  const safe = values.length > 0 ? values : [0, 0, 0]
  const max = Math.max(...safe, 1)
  return (
    <span className="flex h-[40px] items-stretch gap-[5px]">
      {safe.map((v, i) => {
        const ratio = v <= 0 ? 0.14 : Math.max(0.18, (v / max) * 0.94)
        return (
          <span key={i} className="cb-well relative w-[12px] overflow-hidden rounded-[5px]">
            <motion.span
              className="absolute inset-0 rounded-[5px]"
              style={{ background: i === safe.length - 1 ? 'var(--cb-primary)' : 'var(--cb-c2)' }}
              initial={{ y: '100%' }}
              animate={{ y: `${(1 - ratio) * 100}%` }}
              transition={{ duration: 0.85, ease: CB_EXPO, delay: 0.15 + i * 0.06 }}
            />
          </span>
        )
      })}
    </span>
  )
}

export function CorbelSparkline({ values }: { values: number[] }) {
  const id = useId().replace(/:/g, '')
  const pts = values.length >= 2 ? values : [0, 0, 0, 0, 0, 0]
  const lo = Math.min(...pts) * 0.9
  const hi = Math.max(...pts, 1)
  const span = Math.max(hi - lo, 1)
  const xy = pts.map((v, i) => [4 + i * (68 / Math.max(pts.length - 1, 1)), 32 - ((v - lo) / span) * 24] as const)
  const line = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ')
  const end = xy[xy.length - 1] ?? [72, 24]

  return (
    <svg viewBox="0 0 76 38" className="h-[38px] w-[76px] overflow-visible">
      <defs>
        <linearGradient id={`${id}g`} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: 'var(--cb-c1)', stopOpacity: 0.25 }} />
          <stop offset="1" style={{ stopColor: 'var(--cb-c1)', stopOpacity: 0 }} />
        </linearGradient>
      </defs>
      <motion.path
        d={`${line} L72 38 L4 38 Z`}
        fill={`url(#${id}g)`}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.6, delay: 0.35 }}
      />
      <motion.path
        d={line}
        fill="none"
        stroke="var(--cb-c1)"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
        initial={{ pathLength: 0 }}
        animate={{ pathLength: 1 }}
        transition={{ duration: 1.0, ease: CB_IN_OUT, delay: 0.15 }}
      />
      <motion.circle
        cx={end[0]}
        cy={end[1]}
        r={3}
        fill="var(--cb-surface)"
        stroke="var(--cb-c1)"
        strokeWidth={2.2}
        initial={{ scale: 0 }}
        animate={{ scale: 1 }}
        transition={{ duration: 0.4, ease: CB_BACK, delay: 0.85 }}
      />
    </svg>
  )
}

export function CorbelMiniRing({ pct }: { pct: number }) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)))
  return (
    <span className="relative h-[44px] w-[44px]">
      <svg viewBox="0 0 44 44" className="h-full w-full -rotate-90">
        <circle cx="22" cy="22" r="17" fill="none" strokeWidth={5} stroke="var(--cb-well)" />
        <motion.circle
          cx="22"
          cy="22"
          r="17"
          fill="none"
          strokeWidth={5}
          stroke="var(--cb-c3)"
          strokeLinecap="round"
          initial={{ pathLength: 0 }}
          animate={{ pathLength: clamped / 100 }}
          transition={{ duration: 1.1, ease: CB_IN_OUT, delay: 0.18 }}
        />
      </svg>
      <b className="absolute inset-0 grid place-items-center text-[11px] font-semibold">
        {clamped}%
      </b>
    </span>
  )
}

export function CorbelEqualiser({ values }: { values: number[] }) {
  const bars = values.length > 0 ? values : [0.2, 0.2, 0.2, 0.2, 0.2, 0.2, 0.2]
  const max = Math.max(...bars, 1)
  return (
    <span className="flex h-[40px] items-stretch gap-[4px]">
      {bars.map((v, i) => {
        const ratio = v <= 0 ? 0.16 : Math.max(0.22, v / max)
        return (
          <span key={i} className="cb-well relative w-[5px] overflow-hidden rounded-[3px]">
            <motion.span
              className="absolute inset-0 rounded-[3px]"
              style={{ background: v > 0 ? 'var(--cb-primary)' : 'var(--cb-c2)' }}
              initial={{ y: '100%' }}
              animate={{ y: `${(1 - ratio) * 100}%` }}
              transition={{ duration: 0.8, ease: CB_EXPO, delay: 0.16 + i * 0.04 }}
            />
          </span>
        )
      })}
    </span>
  )
}

const TICKS = 31
const GAUGE_ARC = 'M30 125 A90 90 0 0 1 210 125'
const TICK_LINES = Array.from({ length: TICKS }, (_, i) => {
  const a = Math.PI - (i / (TICKS - 1)) * Math.PI
  const r1 = 104
  const r2 = i % 5 === 0 ? 113 : 109
  return {
    x1: 120 + r1 * Math.cos(a),
    y1: 125 - r1 * Math.sin(a),
    x2: 120 + r2 * Math.cos(a),
    y2: 125 - r2 * Math.sin(a),
  }
})

/** 31눈금 반원 게이지 — 0~100 점수를 호·노브·눈금·숫자 하나로 동기화한다 */
export function CorbelArcGauge({
  score,
  badgeText,
  badgeTone = 'up',
  caption,
}: {
  score: number
  badgeText: string
  badgeTone?: 'up' | 'down' | 'warn' | 'neutral'
  caption: string
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(score)))
  const id = useId().replace(/:/g, '')
  const reduce = useReducedMotion()
  const v = useMotionValue(clamped)
  const mounted = useRef(false)

  useEffect(() => {
    if (reduce) {
      v.set(clamped)
      return
    }
    if (!mounted.current) {
      mounted.current = true
      v.set(0)
    }
    const ctrl = animate(v, clamped, { duration: 1.3, delay: 0.15, ease: CB_IN_OUT })
    return () => ctrl.stop()
  }, [clamped, reduce, v])

  const len = useTransform(v, (x) => x / 100)
  const kx = useTransform(v, (x) => 120 + 90 * Math.cos(Math.PI - (x / 100) * Math.PI))
  const ky = useTransform(v, (x) => 125 - 90 * Math.sin(Math.PI - (x / 100) * Math.PI))
  const txt = useTransform(v, (x) => String(Math.round(x)))
  const [lit, setLit] = useState(Math.round((clamped / 100) * (TICKS - 1)))

  useMotionValueEvent(v, 'change', (x) => {
    const n = x > 0.5 ? Math.round((x / 100) * (TICKS - 1)) : -1
    setLit((prev) => (prev === n ? prev : n))
  })

  return (
    <div className="relative mx-auto mt-1 w-full max-w-[270px]">
      <svg
        viewBox="0 0 240 136"
        className="block h-auto w-full overflow-visible"
        role="img"
        aria-label={`업무 정산 컨디션 ${clamped}점`}
      >
        <defs>
          <linearGradient id={`${id}g`} x1="0" x2="1" y1="0" y2="0">
            <stop offset="0" style={{ stopColor: 'var(--cb-c2)' }} />
            <stop offset=".55" style={{ stopColor: 'var(--cb-c1)' }} />
            <stop offset="1" style={{ stopColor: 'var(--cb-c4)' }} />
          </linearGradient>
        </defs>
        <g>
          {TICK_LINES.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke="var(--cb-primary)"
              strokeWidth={2}
              strokeLinecap="round"
              style={{ opacity: i <= lit ? 0.85 : 0.14, transition: 'opacity .25s' }}
            />
          ))}
        </g>
        <path d={GAUGE_ARC} fill="none" stroke="var(--cb-well)" strokeWidth={15} strokeLinecap="round" />
        <motion.path
          d={GAUGE_ARC}
          fill="none"
          stroke={`url(#${id}g)`}
          strokeWidth={15}
          strokeLinecap="round"
          style={{ pathLength: len }}
        />
        <motion.circle r={9.5} cx={kx} cy={ky} fill="var(--cb-surface)" stroke="var(--cb-primary)" strokeWidth={3} />
        <motion.circle r={3.8} cx={kx} cy={ky} fill="var(--cb-primary)" />
      </svg>
      <div className="absolute inset-x-0 bottom-0 grid justify-items-center gap-0.5">
        <p className="flex items-center gap-1.5">
          <motion.b className="text-[32px] font-semibold leading-none tracking-[-0.035em]">{txt}</motion.b>
          <CorbelBadgePill text={badgeText} tone={badgeTone} />
        </p>
        <small className="cb-faint text-xs">{caption}</small>
      </div>
    </div>
  )
}

export interface MonthlyChartDatum {
  /** YYYY-MM */
  month: string
  /** 짧은 축 라벨 (예: '12월') */
  label: string
  received: number
  billed: number
}

function formatAxisWon(v: number): string {
  if (v <= 0) return '0'
  if (v >= 100_000_000) return `${(v / 100_000_000).toFixed(1)}억`
  if (v >= 10_000) return `${Math.round(v / 10_000).toLocaleString('ko-KR')}만`
  return `${Math.round(v).toLocaleString('ko-KR')}`
}

function niceAxisMax(rawMax: number): number {
  if (rawMax <= 0) return 4_000_000
  const target = rawMax * 1.15
  const mag = Math.pow(10, Math.floor(Math.log10(target)))
  const norm = target / mag
  const step = norm <= 1.2 ? 1.2 : norm <= 2 ? 2 : norm <= 4 ? 4 : norm <= 6 ? 6 : norm <= 8 ? 8 : 10
  return Math.ceil((step * mag) / 4) * 4
}

/** 12개월 빗금 막대 + 슬라이딩 렌즈 + 평균선 + 플로팅 툴팁 */
export function CorbelRevenueChart({
  months,
  loading = false,
}: {
  months: MonthlyChartDatum[]
  loading?: boolean
}) {
  const [metric, setMetric] = useState<'received' | 'billed'>('received')
  const defaultIndex = Math.max(0, months.length - 1)
  const [pinned, setPinned] = useState(defaultIndex)
  const [shown, setShown] = useState(defaultIndex)
  const [capKey, setCapKey] = useState(0)
  const colsRef = useRef<HTMLDivElement>(null)
  const plotRef = useRef<HTMLDivElement>(null)
  const [plotHeight, setPlotHeight] = useState(218)
  const btns = useRef<(HTMLButtonElement | null)[]>([])

  useEffect(() => {
    const idx = Math.max(0, months.length - 1)
    setPinned(idx)
    setShown(idx)
  }, [months.length])

  useEffect(() => {
    const el = plotRef.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => {
      if (entry && entry.contentRect.height > 0) setPlotHeight(entry.contentRect.height)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const values = months.map((m) => (metric === 'received' ? m.received : m.billed))
  const total = values.reduce((a, b) => a + b, 0)
  const hasAny = total > 0
  const avg = months.length > 0 ? total / months.length : 0
  const maxVal = niceAxisMax(Math.max(...values, 0))
  const safeShown = Math.min(shown, Math.max(0, months.length - 1))
  const active = months[safeShown]
  const activeVal = values[safeShown] ?? 0
  const barTop = (plotHeight * fillY(activeVal, maxVal)) / 100
  const tipY = Math.max(-8, barTop - 88)

  const nearest = (x: number) => {
    const box = colsRef.current?.getBoundingClientRect()
    if (!box || !box.width || months.length === 0) return safeShown
    return Math.max(0, Math.min(months.length - 1, Math.floor(((x - box.left) / box.width) * months.length)))
  }

  const onKey = (i: number) => (e: ReactKeyboardEvent<HTMLButtonElement>) => {
    const last = months.length - 1
    const n =
      e.key === 'ArrowRight'
        ? i + 1
        : e.key === 'ArrowLeft'
          ? i - 1
          : e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? last
              : -1
    if (n < 0 || n > last) return
    e.preventDefault()
    setPinned(n)
    setShown(n)
    btns.current[n]?.focus()
  }

  const colCount = Math.max(months.length, 1)
  const glide = { duration: 0.45, ease: CB_EXPO }

  return (
    <>
      <header className="mb-3.5 flex min-h-8 flex-wrap items-center gap-x-2.5 gap-y-1.5">
        <h2 className="text-[15px] font-semibold">월별 수입 추이</h2>
        <span className="cb-faint text-[12.5px]">
          {loading
            ? '불러오는 중'
            : hasAny
              ? `최근 ${months.length}개월 합계 ${formatWon(total)}`
              : '인보이스 입금을 기록하면 월별 추이가 표시돼요'}
        </span>
        <div className="ml-auto">
          <CorbelSegmented
            small
            label="금액 기준"
            items={[
              { id: 'received', label: '입금' },
              { id: 'billed', label: '청구' },
            ]}
            value={metric}
            onChange={setMetric}
          />
        </div>
      </header>

      <div className="relative pb-7">
        <div ref={plotRef} className="relative h-[218px] max-sm:h-[192px]">
          {/* Y축 5개 점선 */}
          <div className="absolute inset-0 flex flex-col justify-between" aria-hidden="true">
            {Array.from({ length: 5 }, (_, i) => (
              <div key={i} className="relative h-0 pl-12 max-sm:pl-10">
                <i className="block border-t border-dashed border-[var(--cb-line-2)]" />
                <span className="cb-faint absolute -top-2 left-0 w-10 text-right text-[11px] max-sm:w-8">
                  {formatAxisWon(maxVal * (1 - i / 4))}
                </span>
              </div>
            ))}
          </div>

          {/* 평균선 */}
          {hasAny && (
            <motion.div
              className="pointer-events-none absolute left-12 right-0 top-0 z-[2] h-0 border-t-[1.5px] border-dashed border-[var(--cb-c4)] max-sm:left-10"
              initial={false}
              animate={{ y: plotHeight * (1 - avg / maxVal) }}
              transition={{ duration: 0.6, ease: CB_EXPO }}
              aria-hidden="true"
            >
              <span className="absolute -top-[21px] right-0 rounded-md bg-[var(--cb-sea-soft)] px-[7px] py-px text-[11px] font-semibold text-[var(--cb-sea)]">
                평균 {formatAxisWon(avg)}
              </span>
            </motion.div>
          )}

          {/* 막대 영역 */}
          <div
            ref={colsRef}
            role="group"
            aria-label="월별 수입 차트"
            className="absolute inset-y-0 left-12 right-0 grid max-sm:left-10"
            style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
            onPointerMove={(e) => {
              if (e.pointerType === 'mouse') {
                const idx = nearest(e.clientX)
                if (idx !== safeShown) setShown(idx)
              }
            }}
            onPointerLeave={(e) => {
              if (e.pointerType === 'mouse') setShown(pinned)
            }}
            onClick={(e) => {
              const idx = nearest(e.clientX)
              setPinned(idx)
              setShown(idx)
              setCapKey((k) => k + 1)
            }}
          >
            {/* 슬라이딩 렌즈 */}
            {hasAny && active && (
              <motion.div
                className="pointer-events-none absolute inset-y-0 left-0 z-[1] flex justify-center"
                style={{ width: `calc(100% / ${colCount})` }}
                initial={false}
                animate={{ x: `${safeShown * 100}%` }}
                transition={glide}
                aria-hidden="true"
              >
                <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                  <motion.span
                    className="cb-lens absolute inset-0 rounded-full"
                    initial={false}
                    animate={{ y: `${activeVal <= 0 ? 94 : fillY(activeVal, maxVal)}%` }}
                    transition={glide}
                  >
                    <motion.span
                      key={capKey}
                      className="absolute left-1/2 top-[6px] -ml-[4px] h-2 w-2 rounded-full bg-white shadow-[0_0_0_3px_rgba(255,255,255,.3)]"
                      initial={{ scale: capKey ? 1.6 : 1 }}
                      animate={{ scale: 1 }}
                      transition={{ duration: 0.45, ease: CB_BACK }}
                    />
                  </motion.span>
                </span>
              </motion.div>
            )}

            {months.map((m, i) => {
              const val = values[i] ?? 0
              const yPct = val <= 0 ? 94 : fillY(val, maxVal)
              return (
                <button
                  key={m.month}
                  ref={(el) => {
                    btns.current[i] = el
                  }}
                  type="button"
                  tabIndex={i === pinned ? 0 : -1}
                  aria-label={`${m.month} ${metric === 'received' ? '입금' : '청구'} ${formatWon(val)}`}
                  onFocus={() => setShown(i)}
                  onBlur={() => setShown(pinned)}
                  onKeyDown={onKey(i)}
                  className="group relative flex h-full justify-center rounded-[10px] focus-visible:outline-offset-[-2px]"
                >
                  <span className="relative h-full w-[min(28px,66%)] overflow-hidden rounded-full">
                    <motion.span
                      className="cb-hatch absolute inset-0 rounded-full"
                      initial={false}
                      animate={{ y: `${yPct}%` }}
                      transition={{ duration: 0.65, ease: CB_EXPO, delay: i * 0.025 }}
                    />
                  </span>
                  <span
                    className={`absolute -bottom-[24px] text-[11px] transition-colors ${
                      i === safeShown && hasAny ? 'font-semibold' : 'cb-faint'
                    }`}
                  >
                    {m.label}
                  </span>
                </button>
              )
            })}

            {/* 슬라이딩 툴팁 */}
            {hasAny && active && (
              <motion.div
                className="pointer-events-none absolute left-0 top-0 z-[3]"
                style={{ width: `calc(100% / ${colCount})` }}
                initial={false}
                animate={{ x: `${safeShown * 100}%`, y: tipY }}
                transition={glide}
                aria-hidden="true"
              >
                <motion.div
                  className="cb-tip absolute left-1/2 top-0 min-w-[162px] rounded-xl px-3 py-2.5 text-xs"
                  initial={false}
                  animate={{ x: `-${10 + (safeShown / Math.max(colCount - 1, 1)) * 80}%` }}
                  transition={glide}
                >
                  <p className="mb-1.5 font-semibold">
                    {active.month.replace('-', '년 ')}월
                  </p>
                  <dl className="m-0 grid gap-1">
                    <div className="flex justify-between gap-4">
                      <dt className="opacity-70">입금</dt>
                      <dd className="m-0 font-semibold">{formatWon(active.received)}</dd>
                    </div>
                    <div className="flex justify-between gap-4">
                      <dt className="opacity-70">청구</dt>
                      <dd className="m-0 font-semibold">{formatWon(active.billed)}</dd>
                    </div>
                  </dl>
                </motion.div>
              </motion.div>
            )}
          </div>
        </div>
      </div>
    </>
  )
}
