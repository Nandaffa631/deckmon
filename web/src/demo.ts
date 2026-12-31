// Development only: ?demo=state renders a fixed situation so it can be
// photographed; ?debug=1 shows what the device and the render loop are doing.
import type { Phase } from './components/Keys'
import type { GlassEngine } from './glass/engine'
import type { AppConfig, Snapshot } from './types'

export interface Demo {
  name: string
  stats: Snapshot | null
  connected: boolean
  linkLost: boolean
  config: AppConfig
  keys?: Record<string, Phase>
  stage: (engine: GlassEngine) => () => void
}

declare global {
  interface Window {
    deckmon?: GlassEngine
  }
}

const GB = 1024 ** 3

const sample: Snapshot = {
  ts: 0,
  host: { hostname: 'pc', distro: 'Linux Mint', kernel: '', os: 'linux', uptime: 8580 },
  cpu: {
    model: '',
    cores: 6,
    threads: 12,
    usage: 47,
    perCore: [62, 31, 55, 18, 91, 44, 27, 70, 12, 39, 58, 22],
    load: [1.93, 1.7, 1.5],
    freqMHz: 3420,
    tempC: 44,
  },
  mem: { total: 15.5 * GB, used: 5.1 * GB, available: 10.4 * GB, percent: 33, swapTotal: 2 * GB, swapUsed: 0, swapPercent: 0 },
  gpu: { name: '', usage: 14, memUsage: 0, vramUsed: 0.7 * GB, vramTotal: 8 * GB, tempC: 56, fanRPM: 1032, powerW: 37, coreMHz: 0, memMHz: 0 },
  temps: [],
  disks: [{ label: 'Main disk', mount: '/', total: 633e9, used: 336e9, free: 297e9, percent: 53 }],
  net: {
    interfaces: [{ name: 'wlan0', up: true, ip: '192.0.2.2', rxBps: 0, txBps: 0, rxTotal: 0, txTotal: 0, speedMbps: 0, signal: 0 }],
    rxBps: 1.24 * 1024 * 1024,
    txBps: 34 * 1024,
    rxTotal: 0,
    txTotal: 0,
  },
  media: { available: true, status: 'Playing', title: 'Weightless', artist: 'Marconi Union', album: '', artUrl: '', player: 'firefox' },
  weather: { tempC: 28.4, feelsC: 31, humidity: 70, code: 3, label: 'Overcast', isDay: true, windKph: 6, sunrise: '', sunset: '', updated: 0, location: '' },
  processes: [
    { pid: 1, name: 'firefox', cpu: 38, memMB: 1620 },
    { pid: 2, name: 'cinnamon', cpu: 7, memMB: 412 },
    { pid: 3, name: 'code', cpu: 4, memMB: 930 },
  ],
}

const config: AppConfig = {
  hostname: 'pc',
  buttons: [
    { id: 'lock', label: 'Lock', icon: 'Lock' },
    { id: 'shot', label: 'Screenshot', icon: 'Camera' },
    { id: 'term', label: 'Terminal', icon: 'Terminal' },
    { id: 'files', label: 'Files', icon: 'Folder' },
    { id: 'mute', label: 'Mute', icon: 'VolumeX' },
    { id: 'desk', label: 'Desktop', icon: 'Monitor' },
  ],
}

function centre(selector: string, fx = 0.5, fy = 0.5) {
  const r = document.querySelector(selector)?.getBoundingClientRect()
  return r ? { x: r.left + r.width * fx, y: r.top + r.height * fy } : { x: 0, y: 0 }
}

const key = (id: string) => `[data-id="${id}"]`

/** What each state does once the screen is up. */
function stage(name: string, engine: GlassEngine) {
  const run = () => {
    if (name === 'press') {
      engine.press('term', true)
      engine.freeze(centre(key('term'), 0.45, 0.62))
    } else if (name === 'drag') {
      engine.freeze(centre(key('pane:gpu'), 1.0, 0.5))
    } else if (name === 'clock') {
      engine.press('pane:clock', true)
      engine.freeze(centre(key('pane:clock'), 0.6, 0.55))
    } else if (name === 'hold') {
      engine.press('lock', true)
      engine.freeze(centre(key('lock'), 0.5, 0.6), ['lock', 0.65])
    } else {
      engine.freeze()
    }
  }
  // after fonts and the backdrop have had a moment
  const timer = setTimeout(run, 900)
  // headless screenshots resize the page at capture time, so pose again,
  // synchronously: no timer fires between that and the capture
  window.addEventListener('resize', run)
  return () => {
    clearTimeout(timer)
    window.removeEventListener('resize', run)
  }
}

/** Width of a sample in the clock's type, to confirm the figures are tabular. */
function width(text: string) {
  const span = document.createElement('span')
  span.style.cssText =
    'position:absolute;visibility:hidden;font:700 100px Inter;font-variant-numeric:tabular-nums'
  span.textContent = text
  document.body.append(span)
  const w = span.offsetWidth
  span.remove()
  return w
}

function debug(engine: GlassEngine) {
  const box = document.createElement('pre')
  box.className = 'debug'
  document.body.append(box)
  let logged = false
  const report = () => {
    const s = engine.stats()
    box.textContent = [
      `${innerWidth}x${innerHeight} @${devicePixelRatio}`,
      navigator.userAgent.replace(/^Mozilla\/5\.0 /, ''),
      engine.gpu,
      `GL frames ${s.frames}, loop ${s.running ? 'running' : 'stopped'}`,
      s.burstFrames ? `last burst ${s.burstFrames} frames in ${Math.round(s.burstMs)} ms` : '',
      `finger ${s.drop.map(Math.round).join(' ')}`,
      `tnum 1111=${width('1111')} 0000=${width('0000')}`,
    ]
      .filter(Boolean)
      .join('\n')
    if (!logged) console.log(box.textContent)
    logged = true
  }
  // written only when the loop stops, so the overlay never keeps it awake
  engine.onIdle = report
  setTimeout(report, 2000)
}

export async function prepare(params: URLSearchParams): Promise<Demo | undefined> {
  const name = params.get('demo')
  if (params.has('debug')) {
    // App creates the engine on mount
    const wait = () => (window.deckmon ? debug(window.deckmon) : void setTimeout(wait, 100))
    setTimeout(wait, 100)
  }
  if (!name) return undefined

  // the real wallpaper, everything else made up
  const real = await fetch('/api/stats')
    .then((r) => r.json() as Promise<Snapshot>)
    .catch(() => null)
  const stats: Snapshot = { ...sample, ts: Math.floor(Date.now() / 1000), wallpaper: real?.wallpaper ?? '' }
  if (params.get('wall') === 'builtin') stats.wallpaper = ''
  const past = (base: number, swing: number) =>
    Array.from({ length: 59 }, (_, i): [number, number] => [
      stats.ts - 59 + i,
      base + swing * (Math.sin(i / 4) * 0.6 + Math.sin(i / 1.7) * 0.4),
    ])
  stats.past = { cpu: past(38, 22), gpu: past(16, 9) }
  if (name === 'nomedia') stats.media = { ...sample.media, available: false, status: '' }
  if (name === 'nogpu') stats.gpu = undefined
  if (name === 'bare') {
    stats.weather = undefined
    stats.media = { ...sample.media, available: false, status: '' }
    stats.net = { ...sample.net, interfaces: [] }
    stats.cpu = { ...sample.cpu, tempC: 0, freqMHz: 0, load: [0, 0, 0] }
    stats.gpu = { ...sample.gpu!, tempC: 0, fanRPM: 0, powerW: 0, vramUsed: 0 }
  }
  if (name === 'hot') {
    // also the widest values each place has to hold
    stats.cpu = { ...sample.cpu, usage: 100, tempC: 92, load: [18.4, 12, 9], perCore: sample.cpu.perCore.map((v) => Math.min(100, v + 40)) }
    stats.gpu = { ...sample.gpu!, usage: 88, tempC: 83, fanRPM: 3280, powerW: 185, vramUsed: 7.4 * GB }
    stats.mem = { ...sample.mem, used: 14.1 * GB, percent: 91, swapUsed: 0.8 * GB, swapPercent: 40 }
    stats.temps = [{ label: '', chip: 'nvme', value: 81 }]
    stats.disks = [{ ...sample.disks[0], percent: 96, free: 24e9 }]
    stats.net = { ...sample.net, rxBps: 118 * 1024 * 1024, txBps: 999 * 1024 }
    stats.processes = [
      { pid: 1, name: 'chromium-browser', cpu: 1184, memMB: 11800 },
      { pid: 2, name: 'x', cpu: 100, memMB: 4 },
      { pid: 3, name: 'Isolated Web Co', cpu: 0, memMB: 999 },
    ]
    stats.weather = { ...sample.weather!, tempC: -12, label: 'Freezing drizzle' }
    stats.media = { ...sample.media, title: 'A very long track name that cannot possibly fit', artist: 'And an equally long artist name' }
  }
  const lost = name === 'offline' || name === 'lost'
  const waiting = name === 'waiting' || name === 'slow'
  return {
    name,
    stats: waiting ? null : stats,
    connected: !lost && !waiting,
    linkLost: lost,
    config,
    keys: name === 'failed' ? { term: 'failed', lock: 'done', shot: 'done', files: 'sending' } : undefined,
    stage: (engine) => stage(name, engine),
  }
}
