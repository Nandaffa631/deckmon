// The only animation loop in the app. It runs while something is moving and
// stops completely afterwards; data updates never wake it.
import { emptyScene, Renderer } from './renderer'
import { MAX_SHAPES } from './shaders'
import { Spring } from './spring'

// Geometry and material per kind, in layout px. A corner takes 1.53 times its
// radius to leave the side, as on the desktop. `top` is how bright the glass
// may get under text: panes carry coloured text, keys only white.
const KINDS = {
  pane: { corner: 36, bevel: 20, strength: 30, frost: 1, tint: 0.34, top: 0.235 },
  key: { corner: 36, bevel: 26, strength: 40, frost: 0.55, tint: 0.24, top: 0.32 },
}
// The wallpaper is shown as the desktop shows it. Only a bright one is turned
// down, and a nearly black one lifted, to bring its mean towards this.
const TARGET_LUMA = 0.3
const MIN_EXPOSURE = 0.7
const MAX_EXPOSURE = 1.25
const NIGHT = 0.62
const DROP_RADIUS = 46
// how far a pane has to travel to count as flowing
const FLOW = 60
// a picture that failed to load is asked for again, a few times
const RETRY_MS = 65_000
const RETRIES = 3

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

function exposureFor(image: HTMLImageElement) {
  const c = document.createElement('canvas')
  c.width = 16
  c.height = 8
  const ctx = c.getContext('2d', { willReadFrequently: true })
  if (!ctx) return 1
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, 0, 0, c.width, c.height)
  const px = ctx.getImageData(0, 0, c.width, c.height).data
  let sum = 0
  for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]
  const mean = sum / ((px.length / 4) * 255)
  return Math.min(MAX_EXPOSURE, Math.max(MIN_EXPOSURE, TARGET_LUMA / Math.max(mean, 0.01)))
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
  private holding: Hold | null = null
  private image: HTMLImageElement | null = null
  private backdropUrl = ''
  private retry = 0
  private exposure = 1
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
    this.resize()
    this.renderer.setImage(this.image)
  }

  private setFallback(on: boolean) {
    // an attribute, not a class: the page writes the class list anew when its state changes
    this.root.toggleAttribute('data-no-gl', on)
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
      if (shape && shape.el !== el) {
        // another element took this place on the screen: its glass flows there
        this.observer.unobserve(shape.el)
        this.observer.observe(el)
        shape.el = el
        shape.face = el.querySelector<HTMLElement>('[data-face]')
        shape.kind = kind
        shape.press.snap(0)
      }
      if (!shape) {
        shape = {
          el,
          face: el.querySelector<HTMLElement>('[data-face]'),
          kind,
          // settles with one small sway
          rect: next.map((v) => new Spring(v, 280, 26, 0.05)) as Shape['rect'],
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
      this.exposure = image ? exposureFor(image) : 1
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

  setNight(night: boolean) {
    if (night === this.night) return
    this.night = night
    this.invalidate()
  }

  // --- pressing ---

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
      if (before !== s.press.x) this.squeeze(s)
    }

    this.draw()
    this.frames++
    this.burstFrames++

    if (moving) this.raf = requestAnimationFrame(this.frame)
    else {
      this.last = 0
      this.burstMs = performance.now() - this.burstStart
      this.onIdle?.()
    }
  }

  /** What is printed on the glass moves with it. */
  private squeeze(s: Shape) {
    if (!s.face) return
    const amount = 0.045 * Math.min(1, (49 * this.unit) / Math.max(1, s.rect[2].to))
    s.face.style.transform = s.press.x ? `scale(${1 - amount * s.press.x})` : ''
  }

  private draw() {
    if (!this.renderer) return
    const s = this.scene
    const u = this.unit
    let i = 0
    s.held = 0
    let sheet: Shape | null = null
    for (const shape of this.shapes.values()) {
      if (i >= MAX_SHAPES) break
      if (shape.el.dataset.morph) {
        // cards that have flowed into the sheet are one piece of glass by now
        if (sheet?.rect.every((side, n) => Math.abs(side.x - shape.rect[n].x) < 0.5)) continue
        sheet = shape
      }
      const k = KINDS[shape.kind]
      const p = shape.press.x
      const [cx, cy] = shape.rect.map((v) => v.x)
      // a spring on its way to a small card can swing past zero
      const [hw, hh] = [Math.max(1, shape.rect[2].x), Math.max(1, shape.rect[3].x)]
      const away = Math.max(...shape.rect.map((side) => Math.abs(side.to - side.x)))
      // a pane is wide: the same squeeze in px, not in per cent
      const give = Math.min(1, 49 / (hw / u))
      s.rect.set([cx, cy, hw * (1 - 0.02 * p * give), hh * (1 - 0.055 * p * give)], i * 4)
      const corner = Math.min(k.corner * u, hw, hh)
      s.form.set([corner, Math.min(k.bevel * u, corner), (k.strength + 14 * Math.max(0, p)) * u, k.frost], i * 4)
      s.skin.set([k.tint, k.top, p, shape.fault ? 1 : 0], i * 4)
      s.live.set([shape.hold, Math.min(1, away / (FLOW * u))], i * 2)
      s.held = Math.max(s.held, shape.hold)
      i++
    }
    s.count = i
    s.unit = u
    s.exposure = this.exposure
    s.dim = this.night ? NIGHT : 1
    s.drop = [this.drop.x.x, this.drop.y.x, Math.max(0, this.drop.r.x)]
    this.renderer.draw(s)
  }

  /** Demo and screenshot support: jump every spring to where it is heading. */
  freeze(finger?: { x: number; y: number }, held?: [string, number]) {
    if (held) {
      this.holding = null
      this.setHold(...held)
    }
    if (finger) {
      this.drop.x.snap(finger.x)
      this.drop.y.snap(finger.y)
      this.drop.r.snap(DROP_RADIUS * this.unit)
    }
    for (const s of this.shapes.values()) {
      s.rect.forEach((r) => r.snap())
      s.press.snap()
      this.squeeze(s)
    }
    this.draw()
  }
}
