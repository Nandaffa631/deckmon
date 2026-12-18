import { useEffect, useState } from 'react'
import { Ticker } from './Ticker'

export function Gauge({
  value,
  label,
  color,
}: {
  value: number
  label: string
  color: string
}) {
  const r = 42
  const c = 2 * Math.PI * r
  const clamped = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  const offset = c * (1 - clamped / 100)

  // Prime the arc on mount so the first value sweeps in with the card reveal.
  const [primed, setPrimed] = useState(false)
  useEffect(() => {
    const id = window.requestAnimationFrame(() => setPrimed(true))
    return () => window.cancelAnimationFrame(id)
  }, [])

  return (
    <div
      className="gauge"
      role="img"
      aria-label={`${label} ${Math.round(clamped)} percent`}
    >
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} className="gauge-track" />
        <circle
          cx="50"
          cy="50"
          r={r}
          className="gauge-fill"
          stroke={color}
          strokeDasharray={c}
          strokeDashoffset={primed ? offset : c}
          style={{ filter: `drop-shadow(0 0 4px ${color})` }}
        />
      </svg>
      <div className="gauge-text">
        <Ticker className="gauge-value" value={clamped} />
        <span className="gauge-unit">%</span>
      </div>
      <span className="gauge-label">{label}</span>
    </div>
  )
}
