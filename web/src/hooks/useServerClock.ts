import { useEffect, useRef, useState } from 'react'

// The phone clock can be wrong (no network/NTP). Every stats snapshot carries
// the server's Unix timestamp, so we derive PC time from that instead.
export function useServerClock(serverTs?: number) {
  const offset = useRef(0)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    if (serverTs) offset.current = serverTs * 1000 - Date.now()
  }, [serverTs])

  useEffect(() => {
    const tick = () => setNow(new Date(Date.now() + offset.current))
    tick()
    const id = window.setInterval(tick, 1000)
    return () => window.clearInterval(id)
  }, [])

  return now
}
