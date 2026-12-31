import { useEffect, useRef } from 'preact/hooks'
import type { Sample } from '../hooks/useHistory'
import { tempTone } from '../lib/constants'
import type { Tone } from '../lib/constants'
import { Thermometer } from './icons'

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

// The fill slides under its track instead of being stretched, so its end stays
// round at every value.
export function Meter({ value, tone = '' }: { value: number; tone?: Tone }) {
  const transition = useEase(value)
  return (
    <span className={`meter ${tone}`}>
      <i style={{ transform: `translateX(${clamp(value) - 100}%)`, transition }} />
    </span>
  )
}

export function Column({ value }: { value: number }) {
  const transition = useEase(value)
  return (
    <span className={`column ${value >= 85 ? 'busy' : ''}`}>
      <i style={{ transform: `translateY(${100 - Math.max(6, clamp(value))}%)`, transition }} />
    </span>
  )
}

/** The desktop's row: what it is on the left, how much on the right, the meter under both. */
export function Gauge({
  label,
  note,
  value,
  of,
  percent,
  tone = '',
  title,
}: {
  label: string
  note?: string | false
  value: string
  of?: string
  percent?: number
  tone?: Tone
  title?: boolean
}) {
  return (
    <div className="gauge">
      <div className="line">
        {title ? <h2>{label}</h2> : <span className="label">{label}</span>}
        {note && <span className="note">{note}</span>}
        <span className={`value ${tone}`}>
          {value}
          {of && <small> {of}</small>}
        </span>
      </div>
      {percent !== undefined && <Meter value={percent} tone={tone} />}
    </div>
  )
}

export function Load({ value, tone }: { value: number; tone: Tone }) {
  return (
    <span className={`load ${tone}`}>
      {Math.round(value)}
      <small>%</small>
    </span>
  )
}

export function Temperature({ celsius }: { celsius: number }) {
  const shown = Math.round(celsius)
  return (
    <span className={`temperature ${tempTone(celsius)}`} role="img" aria-label={`${shown} °C`}>
      <Thermometer />
      {shown}°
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
