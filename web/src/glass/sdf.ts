// Turns the clock text into a signed-distance field, so the numerals are real
// glass in the same field as everything else. Runs once a minute.

const FAR = 1e12

/** Felzenszwalb & Huttenlocher's exact squared distance transform, 1D. */
function edt1d(f: Float64Array, d: Float64Array, v: Int32Array, z: Float64Array, n: number) {
  let k = 0
  v[0] = 0
  z[0] = -FAR
  z[1] = FAR
  for (let q = 1; q < n; q++) {
    let s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    while (s <= z[k]) {
      k--
      s = (f[q] + q * q - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k])
    }
    v[++k] = q
    z[k] = s
    z[k + 1] = FAR
  }
  k = 0
  for (let q = 0; q < n; q++) {
    while (z[k + 1] < q) k++
    d[q] = (q - v[k]) * (q - v[k]) + f[v[k]]
  }
}

function edt(grid: Float64Array, w: number, h: number) {
  const n = Math.max(w, h)
  const f = new Float64Array(n)
  const d = new Float64Array(n)
  const v = new Int32Array(n)
  const z = new Float64Array(n + 1)
  for (let x = 0; x < w; x++) {
    for (let y = 0; y < h; y++) f[y] = grid[y * w + x]
    edt1d(f, d, v, z, h)
    for (let y = 0; y < h; y++) grid[y * w + x] = d[y]
  }
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) f[x] = grid[y * w + x]
    edt1d(f, d, v, z, w)
    for (let x = 0; x < w; x++) grid[y * w + x] = d[x]
  }
}

function boxBlur(src: Float32Array, w: number, h: number, r: number) {
  const tmp = new Float32Array(w * h)
  const out = new Float32Array(w * h)
  const pass = (a: Float32Array, b: Float32Array, len: number, lines: number, step: number, line: number) => {
    for (let l = 0; l < lines; l++) {
      const at = (i: number) => a[l * line + Math.min(len - 1, Math.max(0, i)) * step]
      let sum = 0
      for (let i = -r; i <= r; i++) sum += at(i)
      for (let i = 0; i < len; i++) {
        b[l * line + i * step] = sum / (2 * r + 1)
        sum += at(i + r + 1) - at(i - r)
      }
    }
  }
  pass(src, tmp, w, h, 1, w)
  pass(tmp, out, h, w, w, 1)
  return out
}

/**
 * Builds [distance, gradient x, gradient y, 0] texels from the alpha of a
 * canvas. Distances are in CSS px, negative inside.
 */
export function distanceField(alpha: Uint8ClampedArray, w: number, h: number, scale: number): Float32Array {
  const outer = new Float64Array(w * h)
  const inner = new Float64Array(w * h)
  for (let i = 0; i < w * h; i++) {
    const a = alpha[i * 4 + 3] / 255
    // partial coverage places the edge between pixel centres
    outer[i] = a >= 1 ? 0 : a <= 0 ? FAR : Math.max(0, 0.5 - a) ** 2
    inner[i] = a >= 1 ? FAR : a <= 0 ? 0 : Math.max(0, a - 0.5) ** 2
  }
  edt(outer, w, h)
  edt(inner, w, h)

  const dist = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) dist[i] = (Math.sqrt(outer[i]) - Math.sqrt(inner[i])) / scale

  // Normals come from a softened copy so strokes look rounded, not creased.
  const r = Math.max(1, Math.round(1.6 * scale))
  const soft = boxBlur(boxBlur(dist, w, h, r), w, h, r)

  const out = new Float32Array(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      const gx = soft[y * w + Math.min(w - 1, x + 1)] - soft[y * w + Math.max(0, x - 1)]
      const gy = soft[Math.min(h - 1, y + 1) * w + x] - soft[Math.max(0, y - 1) * w + x]
      const len = Math.hypot(gx, gy) || 1
      out[i * 4] = dist[i]
      out[i * 4 + 1] = gx / len
      out[i * 4 + 2] = gy / len
    }
  }
  return out
}
