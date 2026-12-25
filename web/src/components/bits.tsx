import { useEffect, useRef } from 'preact/hooks'
import type { Sample } from '../hooks/useHistory'
import type { Tone } from '../lib/constants'

const clamp = (v: number) => Math.min(100, Math.max(0, v || 0))

// Small changes jump; only a real step is worth 200 ms of compositing.
function useEase(value: number) {
  const previous = useRef(value)
  const ease = Math.abs(value - previous.current) >= 5
  useEffect(() => {
    previous.current = value
  })
  return ease ? 'transform .2s cubic-bezier(.2,.8,.2,1)' : 'none'
}

export function Meter({ value, tone = '' }: { value: number; tone?: Tone }) {
  const transition = useEase(value)
  return (
    <span className={`meter ${tone}`}>
      <i style={{ transform: `scaleX(${clamp(value) / 100})`, transition }} />
    </span>
  )
}

export function Column({ value }: { value: number }) {
  const transition = useEase(value)
  return (
    <span className={`column ${value >= 85 ? 'hot' : ''}`}>
      <i style={{ transform: `scaleY(${Math.max(4, clamp(value)) / 100})`, transition }} />
    </span>
  )
}

export function Figure({
  value,
  unit,
  size,
  tone = '',
}: {
  value: string | number
  unit?: string
  size: 'xl' | 'l' | 'm'
  tone?: Tone
}) {
  return (
    <span className={`figure ${size} ${tone}`}>
      {value}
      {unit ? <small>{unit}</small> : null}
    </span>
  )
}

/** The last minute on a fixed 0-100 scale; a gap in time is a gap in the line. */
export function History({ samples }: { samples: Sample[] }) {
  const now = samples.length ? samples[samples.length - 1][0] : 0
  let path = ''
  let previous = -Infinity
  for (const [t, v] of samples) {
    const x = 120 - (now - t) * 2
    const y = 42 - clamp(v) * 0.4
    path += `${t - previous > 3 ? 'M' : 'L'}${x.toFixed(1)} ${y.toFixed(1)}`
    previous = t
  }
  return (
    <svg className="history" viewBox="0 0 120 44" preserveAspectRatio="none" aria-hidden="true">
      <path className="floor" d="M0 43.5H120" />
      <path d={path} />
    </svg>
  )
}
