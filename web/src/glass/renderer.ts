import { blur, cover, MAX_SHAPES, procedural, scene, vertex } from './shaders'

// Canvas pixels per CSS px. The glass is soft by nature; text is DOM and stays
// at full resolution.
const MAX_SCALE = 1.25

export interface SceneData {
  unit: number
  exposure: number
  dim: number
  count: number
  rect: Float32Array
  form: Float32Array
  skin: Float32Array
  live: Float32Array
  drop: [number, number, number]
  held: number
}

export function emptyScene(): SceneData {
  return {
    unit: 1,
    exposure: 1,
    dim: 1,
    count: 0,
    rect: new Float32Array(MAX_SHAPES * 4),
    form: new Float32Array(MAX_SHAPES * 4),
    skin: new Float32Array(MAX_SHAPES * 4),
    live: new Float32Array(MAX_SHAPES * 2),
    drop: [0, 0, 0],
    held: 0,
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
  private image: HTMLImageElement | null = null

  private constructor(
    private gl: WebGL2RenderingContext,
    private canvas: HTMLCanvasElement,
    private programs: Record<'cover' | 'procedural' | 'blur' | 'scene', Program>,
  ) {}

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
    for (const t of [this.sharp, this.soft, this.softSwap]) this.drop(t)
    const quarter = [Math.max(1, w >> 2), Math.max(1, h >> 2)] as const
    this.sharp = this.target(w, h)
    this.soft = this.target(...quarter)
    this.softSwap = this.target(...quarter)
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

    // smaller copies for the steep edges
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.sharp.tex)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR)
    gl.generateMipmap(gl.TEXTURE_2D)

    // the same softness as the desktop's glass
    const { blur } = this.programs
    this.pass(blur, this.soft, this.sharp.tex)
    this.pass(blur, this.softSwap, this.soft.tex, [1 / this.soft.w, 0])
    this.pass(blur, this.soft, this.softSwap.tex, [0, 1 / this.soft.h])
  }

  draw(s: SceneData) {
    const gl = this.gl
    const p = this.programs.scene
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, this.canvas.width, this.canvas.height)
    gl.useProgram(p.id)
    const units = [this.sharp.tex, this.soft.tex]
    const names = ['uSharp', 'uSoft']
    units.forEach((tex, i) => {
      gl.activeTexture(gl.TEXTURE0 + i)
      gl.bindTexture(gl.TEXTURE_2D, tex)
      gl.uniform1i(p.loc(names[i]), i)
    })
    gl.uniform2f(p.loc('uSize'), this.canvas.width, this.canvas.height)
    gl.uniform1f(p.loc('uScale'), this.scale)
    gl.uniform1f(p.loc('uUnit'), s.unit)
    gl.uniform1f(p.loc('uExposure'), s.exposure)
    gl.uniform1f(p.loc('uDim'), s.dim)
    gl.uniform1i(p.loc('uCount'), s.count)
    gl.uniform4fv(p.loc('uRect'), s.rect)
    gl.uniform4fv(p.loc('uForm'), s.form)
    gl.uniform4fv(p.loc('uSkin'), s.skin)
    gl.uniform2fv(p.loc('uLive'), s.live)
    gl.uniform3f(p.loc('uDrop'), ...s.drop)
    gl.uniform1f(p.loc('uHeld'), s.held)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }
}
