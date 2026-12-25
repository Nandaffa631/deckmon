import { useMemo, useRef } from 'preact/hooks'

export type Sample = readonly [ts: number, value: number]

/** One sample per snapshot timestamp, keeping the last `span` seconds. */
export function useHistory(ts: number, value: number | undefined, seed: Sample[] = [], span = 60): Sample[] {
  const samples = useRef<Sample[]>(seed)
  return useMemo(() => {
    const last = samples.current[samples.current.length - 1]
    if (value !== undefined && Number.isFinite(value) && (!last || ts > last[0])) {
      samples.current = [...samples.current.filter(([t]) => t > ts - span), [ts, value]]
    }
    return samples.current
  }, [ts, value, span])
}
