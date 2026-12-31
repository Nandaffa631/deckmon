import { useEffect } from 'preact/hooks'
import { MONTHS } from '../lib/format'

const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

/** The desktop's calendar on glass over the data. Any tap closes it, or 20 s without one. */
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
  const lead = new Date(year, month, 1).getDay()
  const length = new Date(year, month + 1, 0).getDate()
  const cells = Math.ceil((lead + length) / 7) * 7

  return (
    <div className="sheet" data-sheet role="dialog" aria-label={`${MONTHS[month]} ${year}`}>
      <header className="line">
        <h2>{MONTHS[month]}</h2>
        <span className="year">{year}</span>
      </header>
      <div className="month">
        {DAYS.map((d) => (
          <span className="weekday" key={d} aria-label={d}>
            {d[0]}
          </span>
        ))}
        {Array.from({ length: cells }, (_, i) => {
          const day = new Date(year, month, i - lead + 1)
          const other = day.getMonth() !== month
          const today = !other && day.getDate() === now.getDate()
          return (
            <span
              key={i}
              className={other ? 'other' : today ? 'today' : ''}
              aria-hidden={other || undefined}
              aria-current={today ? 'date' : undefined}
            >
              {day.getDate()}
            </span>
          )
        })}
      </div>
    </div>
  )
}
