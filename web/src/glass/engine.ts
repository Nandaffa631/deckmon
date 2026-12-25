// The only animation loop in the app. It runs while something is moving and
// stops completely afterwards; data updates never wake it.
import { emptyScene, Renderer } from './renderer'
import { distanceField } from './sdf'
import { MAX_RIPPLES, MAX_SHAPES, RIPPLE_LIFE } from './shaders'
import { Spring } from './spring'

// Geometry and material per kind, in layout px.
const KINDS = {
  pane: { radius: 22, bevel: 18, strength: 26, frost: 1, tint: 0.66, lift: 0 },
  key: { radius: 27, bevel: 25, strength: 38, frost: 0.28, tint: 0.34, lift: 0.028 },
}
// Brightness of the backdrop. This is the value for the built-in one and for
// bright pictures; dark pictures are lifted, up to MAX_EXPOSURE.
const EXPOSURE = 0.6
const MAX_EXPOSURE = 1.3
const TARGET_LUMA = 0.16
const NIGHT = 0.6
const DROP_RADIUS = 46
// a picture that failed to load is asked for again, a few times
const RETRY_MS = 65_000
const RETRIES = 3
const GLYPH_PAD = 28
const CLOCK_SIZE = 112
const CLOCK_MARGIN = 6
const CLOCK_FONT = `600 ${CLOCK_SIZE}px "Barlow Semi Condensed"`

interface Shape {
  el: HTMLElement
  face: HTMLElement | null
  kind: keyof typeof KINDS
  rect: [Spring, Spring, Spring, Spring] // centre x/y, half w/h
  press: Spring
  fault: boolean
  hold: number
}

interface Hold {
  id: string
  start: number
  ms: number
  done: () => void
}

export interface EngineStats {
  /** Finger droplet: x, y, radius in CSS px. */
  drop: number[]
  frames: number
  running: boolean
  burstFrames: number
  burstMs: number
}

// On a near-black wallpaper there is nothing for the glass to bend, so the
// exposure follows the picture's mean brightness.
function exposureFor(image: HTMLImageElement) {
  const c = document.createElement('canvas')
  c.width = 16
  c.height = 8
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return EXPOSURE
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, c.width, c.height)
  const px = ctx.getImageData(0, 0, c.width, c.height).data
  let sum = 0
  for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
  const mean = sum / ((px.length / 4) * 255)
  return Math.min(MAX_EXPOSURE, Math.max(EXPOSURE, TARGET_LUMA / Math.max(mean, 0.01)))
}

// Where an element will rest, ignoring the transform of its entrance animation.
// (Its parent's box still carries the pixel shift.)
function layoutBox(el: HTMLElement) {
  const parent = el.offsetParent!.getBoundingClientRect()
  return new DOMRect(parent.left + el.offsetLeft, parent.top + el.offsetTop, el.offsetWidth, el.offsetHeight)
}

export class GlassEngine {
  private renderer: Renderer | null = null
  private scene = emptyScene()
  private shapes = new Map<string, Shape>()
  private unit = 1
  private raf = 0
  private last = 0
  private frames = 0
  private burstStart = 0
  private burstFrames = 0
  private burstMs = 0
  private drop = {
    x: new Spring(0, 420, 32, 0.05),
    y: new Spring(0, 420, 32, 0.05),
    r: new Spring(0, 520, 28, 0.05),
    pointer: null as number | null,
  }
  private ripples: { x: number; y: number; born: number; at?: number }[] = []
  private holding: Hold | null = null
  private clockText = ''
  private clockShown = new Spring(0, 260, 32, 0.004)
  private clockVisible = true
  private glyphKey = ''
  private image: HTMLImageElement | null = null
  private backdropUrl = ''
  private retry = 0
  private exposure = EXPOSURE
  private night = false
  private reduced: MediaQueryList
  private observer: ResizeObserver
  private disposers: (() => void)[] = []
  /** Called when the loop stops, for the debug overlay. */
  onIdle?: () => void

  constructor(
    private canvas: HTMLCanvasElement,
    private root: HTMLElement,
    private options: { strict: boolean; disabled: boolean },
  ) {
    this.reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    this.observer = new ResizeObserver(() => this.measure())
    this.start()

    const listen = <K extends keyof WindowEventMap>(type: K, fn: (e: WindowEventMap[K]) => void) => {
      window.addEventListener(type, fn, { passive: true, capture: true })
      this.disposers.push(() => window.removeEventListener(type, fn, { capture: true }))
    }
    listen('pointerdown', (e) => this.touch(e))
    listen('pointermove', (e) => this.slide(e))
    listen('pointerup', (e) => this.lift(e))
    listen('pointercancel', (e) => this.lift(e))
    listen('resize', () => this.resize())

    const lost = (e: Event) => {
      e.preventDefault()
      this.renderer = null
      this.setFallback(true)
    }
    const restored = () => this.start()
    canvas.addEventListener('webglcontextlost', lost)
    canvas.addEventListener('webglcontextrestored', restored)
    this.disposers.push(() => {
      canvas.removeEventListener('webglcontextlost', lost)
      canvas.removeEventListener('webglcontextrestored', restored)
    })
  }

  private start() {
    this.renderer = this.options.disabled ? null : Renderer.create(this.canvas, this.options.strict)
    this.setFallback(!this.renderer)
    if (!this.renderer) return
    this.glyphKey = ''
    this.resize()
    this.renderer.setImage(this.image)
  }

  private setFallback(on: boolean) {
    this.root.classList.toggle('no-gl', on)
  }

  get gpu(): string {
    return this.renderer ? this.renderer.info : 'no WebGL2 (CSS fallback)'
  }

  stats(): EngineStats {
    return { drop: [this.drop.x.x, this.drop.y.x, this.drop.r.x], frames: this.frames, running: this.raf !== 0, burstFrames: this.burstFrames, burstMs: this.burstMs }
  }

  dispose() {
    cancelAnimationFrame(this.raf)
    clearTimeout(this.retry)
    this.observer.disconnect()
    this.disposers.forEach((fn) => fn())
  }

  resize() {
    this.unit = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16
    this.renderer?.resize(this.canvas.clientWidth, this.canvas.clientHeight, window.devicePixelRatio || 1)
    this.measure(true)
  }

  /** Reads shape positions from the DOM. Draws only if something moved. */
  measure(snap = false) {
    const seen = new Set<string>()
    let changed = false
    this.root.querySelectorAll<HTMLElement>('[data-glass]').forEach((el) => {
      const id = el.dataset.id!
      const kind = el.dataset.glass as keyof typeof KINDS
      // a pane can be told to flow onto another element (the month sheet)
      const goal = el.dataset.morph ? this.root.querySelector<HTMLElement>(el.dataset.morph) : null
      const b = goal ? layoutBox(goal) : el.getBoundingClientRect()
      const next = [b.left + b.width / 2, b.top + b.height / 2, b.width / 2, b.height / 2]
      seen.add(id)
      let shape = this.shapes.get(id)
      if (!shape || shape.el !== el) {
        if (shape) this.observer.unobserve(shape.el)
        shape = {
          el,
          face: el.querySelector<HTMLElement>('[data-face]'),
          kind,
          rect: next.map((v) => new Spring(v, 300, 30, 0.05)) as Shape['rect'],
          press: new Spring(0, 900, 42),
          fault: false,
          hold: 0,
        }
        this.shapes.set(id, shape)
        this.observer.observe(el)
        changed = true
        return
      }
      shape.rect.forEach((s, i) => {
        if (Math.abs(s.to - next[i]) < 0.1) return
        s.to = next[i]
        if (snap || this.reduced.matches) s.snap()
        changed = true
      })
    })
    for (const [id, shape] of this.shapes) {
      if (seen.has(id)) continue
      this.observer.unobserve(shape.el)
      this.shapes.delete(id)
      changed = true
    }
    if (this.paintClock()) changed = true
    if (changed || snap) this.invalidate()
  }

  /** The wallpaper URL, or '' for the built-in backdrop. */
  setBackdrop(url: string) {
    if (url === this.backdropUrl) return
    this.backdropUrl = url
    clearTimeout(this.retry)
    const apply = (image: HTMLImageElement | null) => {
      if (url !== this.backdropUrl) return
      this.image = image
      this.exposure = image ? exposureFor(image) : EXPOSURE
      this.root.style.setProperty('--wallpaper', image ? `url("${url}")` : 'none')
      this.renderer?.setImage(image)
      this.invalidate()
    }
    if (!url) return apply(null)
    const load = (retries: number) => {
      const image = new Image()
      image.onload = () => apply(image)
      image.onerror = () => {
        apply(null)
        if (retries > 0 && url === this.backdropUrl) this.retry = window.setTimeout(() => load(retries - 1), RETRY_MS)
      }
      image.src = url
    }
    load(RETRIES)
  }

  setClock(text: string, visible: boolean) {
    this.clockVisible = visible
    this.clockText = text
    if (this.paintClock()) this.invalidate()
    else this.aimClock()
  }

  setNight(night: boolean) {
    if (night === this.night) return
    this.night = night
    this.invalidate()
  }

  private aimClock() {
    const target = this.clockVisible && this.glyphKey ? 1 : 0
    if (this.clockShown.to === target) return
    this.clockShown.to = target
    if (this.reduced.matches) this.clockShown.snap()
    this.invalidate()
  }

  // Rebuilds the numeral field when the text or its place changed.
  private paintClock(): boolean {
    const el = this.root.querySelector<HTMLElement>('[data-clock]')
    if (!el || !this.clockText || !this.renderer || !document.fonts.check(CLOCK_FONT)) {
      if (el && this.clockText && this.renderer) {
        document.fonts.load(CLOCK_FONT).then(() => this.measure(), () => {})
      }
      const had = this.glyphKey !== ''
      if (!el || !this.clockText) this.glyphKey = ''
      this.aimClock()
      return had && this.glyphKey === ''
    }
    const box = el.getBoundingClientRect()
    const pad = GLYPH_PAD * this.unit
    const rect = [box.left - pad, box.top - pad, box.width + pad * 2, box.height + pad * 2] as const
    const key = [this.clockText, this.renderer.scale, ...rect.map((v) => v.toFixed(1))].join()
    if (key === this.glyphKey) {
      this.aimClock()
      return false
    }
    this.glyphKey = key

    const scale = this.renderer.scale
    const w = Math.ceil(rect[2] * scale)
    const h = Math.ceil(rect[3] * scale)
    const c = document.createElement('canvas')
    c.width = w
    c.height = h
    const ctx = c.getContext('2d', { willReadFrequently: true })!
    ctx.scale(scale, scale)
    ctx.textAlign = 'center'
    // fixed cells, so the digits do not shuffle from minute to minute
    let digit = 0
    let colon = 0
    const setFont = (size: number) => {
      ctx.font = CLOCK_FONT.replace(`${CLOCK_SIZE}px`, `${size}px`)
      digit = Math.max(...'0123456789'.split('').map((d) => ctx.measureText(d).width))
      colon = ctx.measureText(':').width * 1.15
    }
    const size = CLOCK_SIZE * this.unit
    setFont(size)
    // the widest time has to stay inside its column, clear of the next pane
    const room = (box.width - CLOCK_MARGIN * this.unit) / (digit * 4 + colon)
    if (room < 1) setFont(size * room)
    const ascent = ctx.measureText('0').actualBoundingBoxAscent
    const baseline = rect[3] / 2 + ascent / 2
    let x = pad
    for (const ch of this.clockText) {
      const cell = ch === ':' ? colon : digit
      // the font's colon sits low; centre it on the figures
      ctx.fillText(ch, x + cell / 2, ch === ':' ? baseline - ascent * 0.09 : baseline)
      x += cell
    }
    this.renderer.setGlyph(distanceField(ctx.getImageData(0, 0, w, h).data, w, h, scale), w, h)
    this.scene.glyphRect = [rect[0], rect[1], w / scale, h / scale]
    this.scene.scrim = [box.left + box.width * 0.45, box.top + box.height * 0.75, box.width * 0.95, box.height * 1.35]
    this.aimClock()
    return true
  }

  // --- keys ---

  press(id: string, down: boolean) {
    const s = this.shapes.get(id)
    if (!s) return
    // quick and firm going in, looser coming out so it overshoots a little
    s.press.k = down ? 900 : 520
    s.press.c = down ? 42 : 20
    s.press.to = down ? 1 : 0
    if (this.reduced.matches) s.press.snap()
    this.invalidate()
  }

  hold(id: string, ms: number, done: () => void) {
    this.holding = { id, ms, done, start: performance.now() }
    this.invalidate()
  }

  cancelHold(id: string) {
    if (this.holding?.id === id) this.holding = null
    this.setHold(id, 0)
    this.invalidate()
  }

  fault(id: string, on: boolean) {
    const s = this.shapes.get(id)
    if (!s || s.fault === on) return
    s.fault = on
    this.invalidate()
  }

  private setHold(id: string, value: number) {
    const s = this.shapes.get(id)
    if (!s) return
    s.hold = value
    if (value) s.el.style.setProperty('--hold', value.toFixed(3))
    else s.el.style.removeProperty('--hold')
  }

  // --- the finger ---

  private touch(e: PointerEvent) {
    if (this.reduced.matches || this.drop.pointer !== null) return
    const { x, y, r } = this.drop
    this.drop.pointer = e.pointerId
    // a droplet still draining somewhere else must not fly over to the finger
    if (r.x < 4 || Math.hypot(e.clientX - x.x, e.clientY - y.x) > 2 * DROP_RADIUS * this.unit) {
      r.snap(0)
      x.snap(e.clientX)
      y.snap(e.clientY)
    } else {
      x.to = e.clientX
      y.to = e.clientY
    }
    r.k = 520
    r.c = 28
    r.to = DROP_RADIUS * this.unit
    this.ripples.push({ x: e.clientX, y: e.clientY, born: performance.now() })
    if (this.ripples.length > MAX_RIPPLES) this.ripples.shift()
    this.invalidate()
  }

  private slide(e: PointerEvent) {
    if (e.pointerId !== this.drop.pointer) return
    this.drop.x.to = e.clientX
    this.drop.y.to = e.clientY
    this.invalidate()
  }

  private lift(e: PointerEvent) {
    if (e.pointerId !== this.drop.pointer) return
    this.drop.pointer = null
    const { x, y, r } = this.drop
    r.k = 240
    r.c = 30
    r.to = 0
    // drain into the nearest glass, if there is one close by
    let best = 80 * this.unit
    for (const s of this.shapes.values()) {
      const [cx, cy, hw, hh] = s.rect.map((v) => v.to)
      const px = Math.min(cx + hw, Math.max(cx - hw, x.to))
      const py = Math.min(cy + hh, Math.max(cy - hh, y.to))
      const d = Math.hypot(px - x.to, py - y.to)
      if (d > 0 && d < best) {
        best = d
        x.to = px
        y.to = py
      }
    }
    this.invalidate()
  }

  // --- the loop ---

  invalidate() {
    if (this.raf) return
    if (!this.last) {
      this.burstStart = performance.now()
      this.burstFrames = 0
    }
    this.raf = requestAnimationFrame(this.frame)
  }

  private frame = (now: number) => {
    this.raf = 0
    // a fresh start counts as one 60 Hz step, so the first frame already moves
    // capped only against a stall: a slow GPU drops frames, not speed
    const dt = this.last ? Math.min((now - this.last) / 1000, 0.1) : 1 / 60
    this.last = now
    let moving = false
    const step = (s: Spring) => {
      if (s.x !== s.to || s.v !== 0) moving = s.step(dt) || moving
    }

    step(this.drop.x)
    step(this.drop.y)
    step(this.drop.r)
    step(this.clockShown)

    if (this.holding) {
      const h = this.holding
      const p = Math.min(1, Math.max(0.001, (now - h.start) / h.ms))
      this.setHold(h.id, p)
      if (p >= 1) {
        this.holding = null
        h.done()
      } else moving = true
    }

    for (const s of this.shapes.values()) {
      s.rect.forEach(step)
      const before = s.press.x
      step(s.press)
      if (s.face && before !== s.press.x) {
        s.face.style.transform = s.press.x ? `scale(${1 - 0.045 * s.press.x})` : ''
      }
    }

    this.ripples = this.ripples.filter((r) => r.at !== undefined || now - r.born < RIPPLE_LIFE * 1000)
    if (this.ripples.some((r) => r.at === undefined)) moving = true

    this.draw(now)
    this.frames++
    this.burstFrames++

    if (moving) this.raf = requestAnimationFrame(this.frame)
    else {
      this.last = 0
      this.burstMs = performance.now() - this.burstStart
      this.onIdle?.()
    }
  }

  private draw(now: number) {
    if (!this.renderer) return
    const s = this.scene
    const u = this.unit
    let i = 0
    for (const shape of this.shapes.values()) {
      if (i >= MAX_SHAPES) break
      const k = KINDS[shape.kind]
      const p = shape.press.x
      const [cx, cy, hw, hh] = shape.rect.map((v) => v.x)
      const sx = 1 - 0.018 * p
      const sy = 1 - 0.065 * p
      s.rect.set([cx, cy, hw * sx, hh * sy], i * 4)
      const radius = Math.min(k.radius * u, hw, hh)
      s.form.set([radius, Math.min(k.bevel * u, radius), (k.strength + 12 * Math.max(0, p)) * u, k.frost], i * 4)
      s.skin.set([k.tint, k.lift, p, shape.fault ? 1 : 0], i * 4)
      s.hold[i] = shape.el.dataset.hold === undefined ? 0 : shape.hold || -1
      i++
    }
    s.count = i
    s.unit = u
    s.exposure = this.night ? this.exposure * NIGHT : this.exposure
    s.night = this.night ? 1 : 0
    s.drop = [this.drop.x.x, this.drop.y.x, Math.max(0, this.drop.r.x)]
    for (let r = 0; r < MAX_RIPPLES; r++) {
      const ripple = this.ripples[r]
      const age = ripple ? (ripple.at ?? Math.max(0, now - ripple.born) / 1000) : -1
      s.ripples.set([ripple?.x ?? 0, ripple?.y ?? 0, age], r * 3)
    }
    s.glyphAlpha = this.clockShown.x
    this.renderer.draw(s)
  }

  /** Demo and screenshot support: jump every spring to where it is heading. */
  freeze(finger?: { x: number; y: number }, rippleAge?: number, held?: [string, number]) {
    if (held) {
      this.holding = null
      this.setHold(...held)
    }
    if (finger) {
      this.drop.x.snap(finger.x)
      this.drop.y.snap(finger.y)
      this.drop.r.snap(DROP_RADIUS * this.unit)
      if (rippleAge !== undefined) {
        this.ripples = [{ x: finger.x, y: finger.y, born: 0, at: rippleAge }]
      }
    }
    this.clockShown.snap()
    for (const s of this.shapes.values()) {
      s.rect.forEach((r) => r.snap())
      s.press.snap()
      if (s.face) s.face.style.transform = s.press.x ? `scale(${1 - 0.045 * s.press.x})` : ''
    }
    this.draw(performance.now())
  }
}
