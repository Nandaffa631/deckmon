import { useEffect, useState } from 'react'

const QUERY = '(prefers-reduced-motion: reduce)'

function query(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia(QUERY).matches
}

/**
 * Tracks the OS "reduce motion" preference so JS-driven motion (counters,
 * sparkline interpolation, dock magnification) can snap instead of animate.
 */
export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(query)

  useEffect(() => {
    if (!window.matchMedia) return
    const mq = window.matchMedia(QUERY)
    const update = () => setReduced(mq.matches)
    update()
    mq.addEventListener('change', update)
    return () => mq.removeEventListener('change', update)
  }, [])

  return reduced
}
