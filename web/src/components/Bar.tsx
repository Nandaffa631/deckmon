import { Ticker } from './Ticker'

export function Bar({
  label,
  value,
  detail,
  color,
}: {
  label: string
  value: number
  detail: string
  color: string
}) {
  const pct = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0))
  return (
    <div className="bar-row">
      <div className="bar-label">
        <span>{label}</span>
        <b>
          <Ticker value={pct} animateOnMount={false} />%
        </b>
      </div>
      <div
        className="bar"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(pct)}
      >
        <i
          style={{
            transform: `scaleX(${pct / 100})`,
            background: color,
            boxShadow: `0 0 6px ${color}`,
          }}
        />
      </div>
      <div className="bar-detail">{detail}</div>
    </div>
  )
}
