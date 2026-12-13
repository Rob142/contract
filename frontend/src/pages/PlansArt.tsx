import { useId } from 'react'

const contours = Array.from({ length: 37 }, (_, index) => {
  const level = index / 36
  const points = Array.from({ length: 121 }, (_, point) => {
    const t = 2 * Math.PI * point / 120
    const detail = 1 + .20 * Math.cos(3 * t + .15 + level * .9) + .105 * Math.sin(5 * t + .35) + .045 * Math.cos(8 * t)
    const x = 359 + Math.sin(level * 3.1) * 29 + (26 + 285 * level) * Math.cos(t) * detail + (20 + 32 * level) * Math.sin(t)
    const y = 133 + Math.sin(level * 5.4) * 25 + (14 + 115 * level) * Math.sin(t) * detail - (4 + 54 * level) * Math.cos(t)
    return (point === 0 ? 'M' : 'L') + x.toFixed(1) + ' ' + y.toFixed(1)
  })
  return points.join('') + 'Z'
})

export function PlansArt() {
  const silver = useId()
  return (
    <svg className="plan-contours" viewBox="0 0 660 262" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={silver} x1="0%" y1="100%" x2="100%" y2="0%">
          <stop stopColor="#555751" />
          <stop offset=".38" stopColor="#bcbbb0" />
          <stop offset=".62" stopColor="#74776f" />
          <stop offset=".83" stopColor="#eeeae1" />
          <stop offset="1" stopColor="#898b86" />
        </linearGradient>
      </defs>
      <g stroke={'url(#' + silver + ')'}>
        {contours.map((path, index) => (
          <path key={path} d={path} opacity={.79 - index / 36 * .47} strokeWidth={index % 6 === 0 ? 1.04 : .63} />
        ))}
      </g>
      <g stroke="#e2dfd1" opacity=".38" strokeWidth=".65">
        <path d="M490 35h14m-7-7v14m70 157h14m-7-7v14m-298-25h10m-5-5v10" />
        <circle cx="436" cy="105" r="2" />
      </g>
    </svg>
  )
}
