import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'

type TickerProps = {
  value: number
  /** Formats the in-flight value. Keep it cheap, it runs a few times per frame. */
  format?: (value: number) => string
  duration?: number
  className?: string
  /** Skip the count-up on first mount (useful for temperatures / idle values). */
  animateOnMount?: boolean
}

/**
 * NumberTicker-style animated value: eases from the previous value to the new
 * one at ~30 fps so SSE updates never jump. Tabular numerals are the caller's
 * job via CSS. Honors reduced motion by snapping straight to the target.
 */
export function Ticker({
  value,
  format = (n) => String(Math.round(n)),
  duration = 560,
  className,
  animateOnMount = true,
}: TickerProps) {
  const reduced = useReducedMotion()
  const [display, setDisplay] = useState(() =>
    animateOnMount && !reduced ? 0 : Number.isFinite(value) ? value : 0,
  )
  const shown = useRef(display)
  const formatRef = useRef(format)
  const raf = useRef(0)

  formatRef.current = format

  useEffect(() => {
    const target = Number.isFinite(value) ? value : 0
    window.cancelAnimationFrame(raf.current)

    if (reduced) {
      shown.current = target
      setDisplay(target)
      return
    }

    const from = shown.current
    if (from === target) return

    const start = performance.now()
    let lastPaint = 0
    const step = 1000 / 30

    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration)
      const eased = 1 - Math.pow(1 - t, 3)
      const next = from + (target - from) * eased
      shown.current = next

      if (t >= 1 || now - lastPaint >= step) {
        lastPaint = now
        setDisplay(next)
      }
      if (t < 1) raf.current = window.requestAnimationFrame(tick)
    }

    raf.current = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(raf.current)
  }, [value, duration, reduced])

  return <span className={className}>{formatRef.current(display)}</span>
}
