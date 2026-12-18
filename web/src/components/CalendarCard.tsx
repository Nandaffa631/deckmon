import { Card } from './Card'

const DOW = ['M', 'T', 'W', 'T', 'F', 'S', 'S']
const MONTHS = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
]

export function CalendarCard({ now }: { now: Date }) {
  const year = now.getFullYear()
  const month = now.getMonth()
  const today = now.getDate()

  // Monday-first offset.
  const startDow = (new Date(year, month, 1).getDay() + 6) % 7
  const daysInMonth = new Date(year, month + 1, 0).getDate()

  const cells: (number | null)[] = Array(startDow).fill(null)
  for (let d = 1; d <= daysInMonth; d++) cells.push(d)
  while (cells.length < 42) cells.push(null)

  return (
    <Card
      title="CALENDAR"
      accent="#7df9ff"
      right={`${MONTHS[month]} ${year}`}
      className="calendar-card"
    >
      <div className="cal-grid">
        {DOW.map((d, i) => (
          <span className="cal-dow" key={`dow-${i}`}>
            {d}
          </span>
        ))}
        {cells.map((day, i) => (
          <span
            className={`cal-day ${day === null ? 'out' : ''} ${
              day === today ? 'today' : ''
            }`}
            key={i}
          >
            {day ?? ''}
          </span>
        ))}
      </div>
    </Card>
  )
}
