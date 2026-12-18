import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from './useReducedMotion'

const SAMPLE_MS = 1000 / 30

/**
 * Interpolates between consecutive equal-length series so the Sparkline
 * morphs instead of snapping once per SSE tick. When the series grows (or is
 * reset) we snap, because the x positions themselves are changing.
 *
 * Values are sanitised so a missing sensor (`NaN`/`Infinity`) renders as a
 * flat sample instead of poisoning the SVG points.
 */
export function useAnimatedSeries(target: number[], duration = 560): number[] {
  const reduced = useReducedMotion()
  const [shown, setShown] = useState<number[]>(() => sanitize(target))
  const shownRef = useRef<number[]>(shown)
  const raf = useRef(0)

  useEffect(() => {
    window.cancelAnimationFrame(raf.current)

    const next = sanitize(target)
    const from = shownRef.current
    const same =
      next.length === from.length && next.every((value, i) => value === from[i])

    if (reduced || next.length !== from.length || same) {
      shownRef.current = next
      if (!same) setShown(next)
      return
    }

    const start = performance.now()
    const span = Math.max(1, duration)
    let lastPaint = 0

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / span)
      const eased = 1 - Math.pow(1 - t, 3)
      const frame = next.map((value, i) => from[i] + (value - from[i]) * eased)
      shownRef.current = frame

      if (t >= 1 || now - lastPaint >= SAMPLE_MS) {
        lastPaint = now
        setShown(frame)
      }
      if (t < 1) raf.current = window.requestAnimationFrame(tick)
    }

    raf.current = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf.current)
  }, [target, duration, reduced])

  return shown
}

function sanitize(series: number[] | undefined): number[] {
  if (!Array.isArray(series)) return []
  return series.map((value) => (Number.isFinite(value) ? value : 0))
}
