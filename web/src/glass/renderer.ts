import { blur, cover, MAX_RIPPLES, MAX_SHAPES, procedural, scene, vertex } from './shaders'

// Canvas pixels per CSS px. The glass is soft by nature; text is DOM and stays
// at full resolution.
const MAX_SCALE = 1.25

export interface SceneData {
  unit: number
  exposure: number
  night: number
  count: number
  rect: Float32Array
  form: Float32Array
  skin: Float32Array
  hold: Float32Array
  drop: [number, number, number]
  ripples: Float32Array
  glyphRect: [number, number, number, number]
  glyphAlpha: number
  scrim: [number, number, number, number]
}

export function emptyScene(): SceneData {
  return {
    unit: 1,
    exposure: 0.6,
    night: 0,
    count: 0,
    rect: new Float32Array(MAX_SHAPES * 4),
    form: new Float32Array(MAX_SHAPES * 4),
    skin: new Float32Array(MAX_SHAPES * 4),
    hold: new Float32Array(MAX_SHAPES),
    drop: [0, 0, 0],
    ripples: new Float32Array(MAX_RIPPLES * 3),
    glyphRect: [0, 0, 1, 1],
    glyphAlpha: 0,
    scrim: [0, 0, 1, 1],
  }
}

interface Target {
  tex: WebGLTexture
  fbo: WebGLFramebuffer
  w: number
  h: number
}

interface Program {
  id: WebGLProgram
  loc: (name: string) => WebGLUniformLocation | null
}

export class Renderer {
  scale = 1
  private sharp!: Target
  private soft!: Target
  private softSwap!: Target
  private far!: Target
  private farSwap!: Target
  private image: HTMLImageElement | null = null
  private glyph: WebGLTexture

  private constructor(
    private gl: WebGL2RenderingContext,
    private canvas: HTMLCanvasElement,
    private programs: Record<'cover' | 'procedural' | 'blur' | 'scene', Program>,
  ) {
    this.glyph = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 1, 1, 0, gl.RGBA, gl.FLOAT, new Float32Array([100, 0, 1, 0]))
  }

  /** Returns null when the device cannot do it; the CSS fallback takes over. */
  static create(canvas: HTMLCanvasElement, strict: boolean): Renderer | null {
    const gl = canvas.getContext('webgl2', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'low-power',
      failIfMajorPerformanceCaveat: strict,
    })
    if (!gl || gl.isContextLost()) return null

    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!
      gl.shaderSource(s, src)
      gl.compileShader(s)
      return s
    }
    const vs = compile(gl.VERTEX_SHADER, vertex)
    const link = (src: string): Program | null => {
      const id = gl.createProgram()!
      const fs = compile(gl.FRAGMENT_SHADER, src)
      gl.attachShader(id, vs)
      gl.attachShader(id, fs)
      gl.linkProgram(id)
      if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
        console.error('shader', gl.getShaderInfoLog(fs), gl.getProgramInfoLog(id))
        return null
      }
      const cache = new Map<string, WebGLUniformLocation | null>()
      return {
        id,
        loc: (name) => {
          if (!cache.has(name)) cache.set(name, gl.getUniformLocation(id, name))
          return cache.get(name)!
        },
      }
    }
    const a = link(cover)
    const b = link(procedural)
    const c = link(blur)
    const d = link(scene)
    if (!a || !b || !c || !d) return null
    return new Renderer(gl, canvas, { cover: a, procedural: b, blur: c, scene: d })
  }

  get info(): string {
    const gl = this.gl
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    return String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
  }

  private texture(): WebGLTexture {
    const gl = this.gl
    const tex = gl.createTexture()!
    gl.bindTexture(gl.TEXTURE_2D, tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    return tex
  }

  private target(w: number, h: number): Target {
    const gl = this.gl
    const tex = this.texture()
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null)
    const fbo = gl.createFramebuffer()!
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0)
    return { tex, fbo, w, h }
  }

  private drop(t?: Target) {
    if (!t) return
    this.gl.deleteTexture(t.tex)
    this.gl.deleteFramebuffer(t.fbo)
  }

  resize(cssW: number, cssH: number, dpr: number) {
    this.scale = Math.min(dpr, MAX_SCALE)
    const w = Math.max(1, Math.round(cssW * this.scale))
    const h = Math.max(1, Math.round(cssH * this.scale))
    if (this.canvas.width === w && this.canvas.height === h && this.sharp) return
    this.canvas.width = w
    this.canvas.height = h
    for (const t of [this.sharp, this.soft, this.softSwap, this.far, this.farSwap]) this.drop(t)
    const div = (n: number) => [Math.max(1, w >> n), Math.max(1, h >> n)] as const
    this.sharp = this.target(w, h)
    this.soft = this.target(...div(2))
    this.softSwap = this.target(...div(2))
    this.far = this.target(...div(3))
    this.farSwap = this.target(...div(3))
    this.paintBackdrop()
  }

  /** null selects the built-in backdrop. */
  setImage(image: HTMLImageElement | null) {
    this.image = image
    this.paintBackdrop()
  }

  private pass(program: Program, to: Target, from?: WebGLTexture, step?: [number, number]) {
    const gl = this.gl
    gl.bindFramebuffer(gl.FRAMEBUFFER, to.fbo)
    gl.viewport(0, 0, to.w, to.h)
    gl.useProgram(program.id)
    gl.uniform2f(program.loc('uSize'), to.w, to.h)
    if (from) {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, from)
      gl.uniform1i(program.loc('uImage'), 0)
      gl.uniform2f(program.loc('uStep'), ...(step ?? [0, 0]))
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  // Runs only when the wallpaper or the size changes.
  private paintBackdrop() {
    if (!this.sharp) return
    const gl = this.gl
    if (this.image) {
      gl.activeTexture(gl.TEXTURE0)
      const source = this.texture()
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, this.image)
      gl.useProgram(this.programs.cover.id)
      gl.uniform2f(this.programs.cover.loc('uImageSize'), this.image.naturalWidth, this.image.naturalHeight)
      this.pass(this.programs.cover, this.sharp, source)
      gl.deleteTexture(source)
    } else {
      this.pass(this.programs.procedural, this.sharp)
    }

    const b = this.programs.blur
    const gauss = (a: Target, swap: Target) => {
      this.pass(b, swap, a.tex, [1 / a.w, 0])
      this.pass(b, a, swap.tex, [0, 1 / a.h])
    }
    this.pass(b, this.soft, this.sharp.tex)
    gauss(this.soft, this.softSwap)
    this.pass(b, this.far, this.soft.tex)
    gauss(this.far, this.farSwap)
    gauss(this.far, this.farSwap)
  }

  setGlyph(data: Float32Array, w: number, h: number) {
    const gl = this.gl
    gl.activeTexture(gl.TEXTURE3)
    gl.bindTexture(gl.TEXTURE_2D, this.glyph)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.FLOAT, data)
  }

  draw(s: SceneData) {
    const gl = this.gl
    const p = this.programs.scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(p.id)
    const units = [this.sharp.tex, this.soft.tex, this.far.tex, this.glyph]
    const names = ['uSharp', 'uSoft', 'uBlur', 'uGlyph']
    units.forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(p.loc(names[i]), i)
    })
    gl.uniform2f(p.loc('uSize'), this.canvas.width, this.canvas.height)
    gl.uniform1f(p.loc('uScale'), this.scale)
    gl.uniform1f(p.loc('uUnit'), s.unit)
    gl.uniform1f(p.loc('uExposure'), s.exposure)
    gl.uniform1f(p.loc('uNight'), s.night)
    gl.uniform1i(p.loc('uCount'), s.count)
    gl.uniform4fv(p.loc('uRect'), s.rect)
    gl.uniform4fv(p.loc('uForm'), s.form)
    gl.uniform4fv(p.loc('uSkin'), s.skin)
    gl.uniform1fv(p.loc('uHold'), s.hold)
    gl.uniform3f(p.loc('uDrop'), ...s.drop)
    gl.uniform3fv(p.loc('uRipple'), s.ripples)
    gl.uniform4f(p.loc('uGlyphRect'), ...s.glyphRect)
    gl.uniform1f(p.loc('uGlyphAlpha'), s.glyphAlpha)
    gl.uniform4f(p.loc('uScrim'), ...s.scrim)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
