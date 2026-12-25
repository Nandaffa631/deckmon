import { useEffect } from 'preact/hooks'
import { MONTHS } from '../lib/format'

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']

/** A month on glass over the data. Any tap closes it, or 20 s without one. */
export function MonthSheet({ now, onClose }: { now: Date; onClose: () => void }) {
  useEffect(() => {
    const close = window.setTimeout(onClose, 20_000)
    // added a tick later, or the tap that opened the sheet would close it
    const arm = window.setTimeout(() => window.addEventListener('click', onClose))
    return () => {
      window.clearTimeout(close)
      window.clearTimeout(arm)
      window.removeEventListener('click', onClose)
    }
  }, [onClose])

  const year = now.getFullYear()
  const month = now.getMonth()
  const blank = (new Date(year, month, 1).getDay() + 6) % 7
  const length = new Date(year, month + 1, 0).getDate()

  return (
    <div className="sheet" data-sheet role="dialog" aria-label={`${MONTHS[month]} ${year}`}>
      <h2>
        {MONTHS[month]} {year}
      </h2>
      <div className="month">
        {DAYS.map((d) => (
          <span className="weekday" key={d}>
            {d}
          </span>
        ))}
        {Array.from({ length: blank }, (_, i) => (
          <span key={`blank-${i}`} />
        ))}
        {Array.from({ length }, (_, i) => (
          <span key={i} className={i + 1 === now.getDate() ? 'today' : ''}>
            {i + 1}
          </span>
        ))}
      </div>
    </div>
  )
}
