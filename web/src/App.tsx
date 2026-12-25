import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Keys } from './components/Keys'
import { MediaPane } from './components/MediaPane'
import { MonthSheet } from './components/MonthSheet'
import { SidePane } from './components/SidePane'
import { SystemPane } from './components/SystemPane'
import type { Demo } from './demo'
import { GlassEngine } from './glass/engine'
import { useServerClock } from './hooks/useServerClock'
import { useStats } from './hooks/useStats'
import { getJSON } from './lib/api'
import { clockText, dateText } from './lib/format'
import type { AppConfig } from './types'

const LONG_LOSS_MS = 10 * 60_000
const SHIFT_MS = 3 * 60_000
const SHIFTS = [
  [-2, -2],
  [2, -2],
  [2, 2],
  [-2, 2],
]

/** True once `on` has stayed true for `ms`. */
function useAfter(on: boolean, ms: number) {
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    if (!on) return setPassed(false)
    const t = window.setTimeout(() => setPassed(true), ms)
    return () => window.clearTimeout(t)
  }, [on, ms])
  return on && passed
}

/** How much the browser enlarges text on its own. Android WebView applies the
    phone's font size setting to text only, which breaks a fitted layout. */
function textZoom() {
  const probe = document.createElement('span')
  probe.textContent = 'mmmmmmmmmm'
  probe.style.cssText = 'position:fixed;visibility:hidden;white-space:pre;font:100px monospace'
  document.body.append(probe)
  const shown = probe.getBoundingClientRect().width
  probe.remove()
  const plain = document.createElement('canvas').getContext('2d')
  if (!plain) return 1
  plain.font = '100px monospace'
  const zoom = shown / plain.measureText('mmmmmmmmmm').width
  return zoom > 0.4 && zoom < 4 ? zoom : 1
}

// The stage is designed at 908x424 and scaled to whatever the screen is.
function fit(safe: HTMLElement) {
  const w = safe.clientWidth || window.innerWidth
  const h = safe.clientHeight || window.innerHeight
  const unit = h > w ? w / 420 : Math.min(w / 908, h / 424)
  const style = document.documentElement.style
  style.fontSize = `${unit * 16}px`
  style.setProperty('--type', `${(unit * 16) / textZoom()}px`)
}

function useConfig(connected: boolean, demo?: Demo) {
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [failed, setFailed] = useState(false)
  // Asked again after every reconnect, so a restarted server's buttons show up.
  useEffect(() => {
    if (demo) return
    let timer = 0
    let stopped = false
    let delay = 1000
    const load = () =>
      getJSON<AppConfig>('/api/config').then(
        (c) => {
          if (stopped) return
          setConfig(c)
          setFailed(false)
        },
        () => {
          if (stopped) return
          setFailed(true)
          timer = window.setTimeout(load, delay)
          delay = Math.min(delay * 2, 15_000)
        },
      )
    void load()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [connected, demo])
  return { config: demo ? demo.config : config, failed }
}

export default function App({ demo }: { demo?: Demo }) {
  const live = useStats(!demo)
  const { stats, connected, linkLost } = demo ?? live
  const now = useServerClock(stats?.ts)
  const { config, failed } = useConfig(connected, demo)
  const lost = linkLost && !connected
  const longLost = useAfter(lost, LONG_LOSS_MS) || demo?.name === 'lost'
  const slow = useAfter(!stats, 15_000)
  const [sheet, setSheet] = useState(demo?.name === 'sheet')
  const closeSheet = useCallback(() => setSheet(false), [])
  const [dateDown, setDateDown] = useState(false)

  const root = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const safe = useRef<HTMLDivElement>(null)
  const engine = useRef<GlassEngine | null>(null)

  const hour = now.getHours()
  const night = hour >= 23 || hour < 6
  const time = stats ? clockText(now) : ''
  const hasData = Boolean(stats)
  const sheetOpen = sheet && hasData && !longLost

  useLayoutEffect(() => {
    const params = new URLSearchParams(location.search)
    fit(safe.current!)
    const resize = () => fit(safe.current!)
    // capture, so the stage is rescaled before the engine measures it
    window.addEventListener('resize', resize, true)
    const e = new GlassEngine(canvas.current!, root.current!, {
      strict: params.get('gl') !== 'soft',
      disabled: params.get('gl') === '0',
    })
    engine.current = e
    if (params.has('debug')) window.deckmon = e
    return () => {
      window.removeEventListener('resize', resize, true)
      e.dispose()
      engine.current = null
    }
  }, [])

  // Shapes follow the DOM; these are the only changes that can move them.
  const hasGpu = Boolean(stats?.gpu)
  const keys = config?.buttons.length ?? 0
  useLayoutEffect(() => {
    engine.current?.measure()
  }, [hasData, hasGpu, keys, sheetOpen, longLost, config?.dock])

  useLayoutEffect(() => {
    engine.current?.setClock(time, !sheetOpen)
    engine.current?.setNight(night)
  }, [time, night, sheetOpen, longLost])

  const wallpaper = stats?.wallpaper
  useEffect(() => {
    // Before the first snapshot, simply ask: a 404 gives the built-in backdrop,
    // and the desktop picture does not flash in after it.
    if (wallpaper === undefined) engine.current?.setBackdrop('/api/wallpaper')
    else engine.current?.setBackdrop(wallpaper && `/api/wallpaper?v=${wallpaper}`)
  }, [wallpaper])

  // Nudge everything by a couple of pixels now and then, against image retention.
  useEffect(() => {
    let step = 0
    let timer = 0
    const shift = () => {
      // with only the clock left on screen it can move further
      const reach = longLost ? 6 : 1
      const [x, y] = SHIFTS[step++ % SHIFTS.length]
      const el = root.current!
      el.style.setProperty('--shift-x', `${x * reach}px`)
      el.style.setProperty('--shift-y', `${y * reach}px`)
      engine.current?.measure(true)
      timer = window.setTimeout(shift, SHIFT_MS)
    }
    timer = window.setTimeout(shift, SHIFT_MS)
    return () => window.clearTimeout(timer)
  }, [longLost])

  useEffect(() => {
    if (demo && engine.current) return demo.stage(engine.current)
  }, [demo])

  const weather = stats?.weather
  const morph = sheetOpen ? '[data-sheet]' : undefined
  const classes = [
    'stage',
    lost && 'offline',
    night && 'night',
    sheetOpen && 'sheet-open',
    config?.dock === 'left' && 'dock-left',
  ]

  return (
    <div ref={root} className={classes.filter(Boolean).join(' ')}>
      <canvas ref={canvas} className="glass" aria-hidden="true" />
      <div ref={safe} className="safe" />

      {stats ? (
        <main className="layout">
          <section className="col-a">
            <time className="clock" data-clock dateTime={time}>
              {time}
            </time>
            <div className="day">
              {!longLost && (
                <button
                  type="button"
                  className={`date ${dateDown ? 'down' : ''}`}
                  aria-label={`${dateText(now)}, show calendar`}
                  onPointerDown={() => setDateDown(true)}
                  onPointerUp={() => setDateDown(false)}
                  onPointerCancel={() => setDateDown(false)}
                  onPointerLeave={() => setDateDown(false)}
                  onClick={() => setSheet((open) => !open)}
                >
                  <span className="when">{dateText(now)}</span>
                  {weather && (
                    <>
                      <span className="when">{Math.round(weather.tempC)}°</span>
                      {!lost && <span className="sky">{weather.label}</span>}
                    </>
                  )}
                </button>
              )}
              {lost && (
                <p className="lost" role="status">
                  PC not responding. Values from {clockText(new Date(stats.ts * 1000))}
                </p>
              )}
            </div>
            {!longLost && <SidePane stats={stats} morph={morph} />}
          </section>

          {!longLost && (
            <>
              <SystemPane stats={stats} morph={morph} />
              <section className="col-c">
                <MediaPane media={stats.media} disabled={lost} />
                <Keys
                  buttons={config?.buttons ?? []}
                  failed={failed}
                  engine={engine}
                  disabled={lost}
                  forced={demo?.keys}
                />
              </section>
              {sheetOpen && <MonthSheet now={now} onClose={closeSheet} />}
            </>
          )}
        </main>
      ) : (
        <div className="waiting" role="status">
          <p>Waiting for the PC</p>
          {(slow || demo?.name === 'slow') && <p className="hint">Check the USB cable</p>}
        </div>
      )}
    </div>
  )
}
