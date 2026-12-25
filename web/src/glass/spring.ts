// A damped spring driven by elapsed time, so it looks the same at any frame
// rate and ends exactly on its target.
export class Spring {
  v = 0
  to: number

  constructor(
    public x: number,
    public k = 520,
    public c = 34,
    private eps = 0.002,
  ) {
    this.to = x
  }

  snap(value = this.to) {
    this.x = this.to = value
    this.v = 0
  }

  /** Advances by dt seconds. Returns false once it has settled. */
  step(dt: number): boolean {
    // Small fixed sub-steps keep stiff springs stable after a slow frame.
    for (let left = dt; left > 0; left -= 0.004) {
      const h = Math.min(left, 0.004)
      this.v += (-this.k * (this.x - this.to) - this.c * this.v) * h
      this.x += this.v * h
    }
    if (Math.abs(this.x - this.to) < this.eps && Math.abs(this.v) < this.eps * 20) {
      this.snap()
      return false
    }
    return true
  }
}
