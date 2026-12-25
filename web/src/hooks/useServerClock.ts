import { useEffect, useRef, useState } from 'preact/hooks'

// The phone clock can be wrong (no network or NTP), so time is taken from the
// PC. It wakes once a minute, when the displayed text actually changes.
export function useServerClock(serverTs?: number) {
  const offset = useRef<number | null>(null)
  const retick = useRef(() => {})
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    let timer = 0
    const tick = () => {
      window.clearTimeout(timer)
      const t = Date.now() + (offset.current ?? 0)
      setNow(new Date(t))
      timer = window.setTimeout(tick, 60_000 - (t % 60_000) + 30)
    }
    retick.current = tick
    tick()
    // timers drift while the screen is off
    document.addEventListener('visibilitychange', tick)
    return () => {
      window.clearTimeout(timer)
      document.removeEventListener('visibilitychange', tick)
    }
  }, [])

  useEffect(() => {
    if (!serverTs) return
    const next = serverTs * 1000 - Date.now()
    const old = offset.current
    // ts is whole seconds and arrives late, so small drops are just jitter
    if (old !== null && next <= old && old - next < 5000) return
    offset.current = next
    if (old === null || Math.abs(next - old) > 500) retick.current()
  }, [serverTs])

  return now
}
