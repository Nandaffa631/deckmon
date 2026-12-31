import type { RefObject } from 'preact'
import { useState } from 'preact/hooks'
import type { GlassEngine } from '../glass/engine'
import { clockText, dateText } from '../lib/format'
import type { Weather } from '../types'

/** The desktop's clock card. The whole card opens the calendar. */
export function ClockPane({
  now,
  weather,
  lostAt,
  alone,
  morph,
  engine,
  onOpen,
}: {
  now: Date
  weather?: Weather
  /** Time of the last values, once the PC has stopped answering. */
  lostAt?: Date
  /** Nothing else is left on the screen. */
  alone: boolean
  morph?: string
  engine: RefObject<GlassEngine | null>
  onOpen: () => void
}) {
  const [down, setDown] = useState(false)
  const press = (on: boolean) => {
    if (on === down || (on && alone)) return
    setDown(on)
    engine.current?.press('pane:clock', on)
  }
  return (
    <button
      type="button"
      className={`pane clock ${down ? 'down' : ''}`}
      data-glass="pane"
      data-id="pane:clock"
      data-morph={morph}
      disabled={alone}
      aria-label={`${clockText(now)}, ${dateText(now)}, show calendar`}
      onPointerDown={() => press(true)}
      onPointerUp={() => press(false)}
      onPointerCancel={() => press(false)}
      onPointerLeave={() => press(false)}
      onClick={onOpen}
    >
      <span className="face" data-face>
        <span className="date">{dateText(now)}</span>
        <time className="time" dateTime={clockText(now)}>
          {clockText(now)}
        </time>
        {lostAt ? (
          <span className="lost" role="status">
            PC offline since {clockText(lostAt)}
          </span>
        ) : (
          weather && (
            <span className="weather">
              <b>{Math.round(weather.tempC)}°</b> {weather.label}
            </span>
          )
        )}
      </span>
    </button>
  )
}
