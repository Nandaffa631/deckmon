import { useEffect, useState } from 'preact/hooks'
import type { Snapshot } from '../types'

const RECONNECT_BASE_MS = 1000
const RECONNECT_MAX_MS = 5000
/** Keep a just-lost link "up" briefly so normal reconnects never flash a toast. */
const LOSS_GRACE_MS = 2700
/** REST fallback cadence while the EventSource is down. */
const POLL_INTERVAL_MS = 2000
/** The server sends every second or so; this much silence means a stall. */
const STREAM_STALL_MS = 6000

export function useStats(enabled = true) {
  const [stats, setStats] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [linkLost, setLinkLost] = useState(false)

  useEffect(() => {
    if (!enabled) return
    let stopped = false
    let es: EventSource | null = null
    let reconnectTimer: number | null = null
    let stallTimer = 0
    let graceTimer: number | null = null
    let pollTimer: number | null = null
    let pollAbort: AbortController | null = null
    let pollGeneration = 0
    let attempt = 0
    let lastSignalAt = 0
    let lastTs = 0
    let streamEverLive = false
    let isConnected = false
    let isLost = false

    const setLink = (up: boolean) => {
      if (isConnected === up) return
      isConnected = up
      setConnected(up)
    }

    const setLost = (lost: boolean) => {
      if (isLost === lost) return
      isLost = lost
      setLinkLost(lost)
    }

    const clearGrace = () => {
      if (graceTimer !== null) window.clearTimeout(graceTimer)
      graceTimer = null
    }

    const closeStream = () => {
      window.clearTimeout(stallTimer)
      const current = es
      es = null
      if (!current) return
      current.onopen = null
      current.onmessage = null
      current.onerror = null
      current.close()
    }

    const stopPolling = () => {
      pollGeneration += 1
      if (pollTimer !== null) {
        window.clearTimeout(pollTimer)
        pollTimer = null
      }
      if (pollAbort) {
        pollAbort.abort()
        pollAbort = null
      }
    }

    const streamHealthy = () =>
      es !== null &&
      es.readyState === EventSource.OPEN &&
      Date.now() - lastSignalAt < STREAM_STALL_MS

    const markLive = (source: 'stream' | 'poll') => {
      clearGrace()
      setLink(true)
      setLost(false)
      if (source === 'stream') {
        streamEverLive = true
        attempt = 0
        stopPolling()
      }
    }

    const startGrace = () => {
      if (stopped || !isConnected || graceTimer !== null) return
      graceTimer = window.setTimeout(markDown, LOSS_GRACE_MS)
    }

    const applySnapshot = (next: Snapshot, source: 'stream' | 'poll') => {
      // ts 0: the collector has not sampled yet
      if (!next.ts) return
      // a jump far backwards means the PC clock was corrected
      if (next.ts >= lastTs || lastTs - next.ts > 60) {
        lastTs = next.ts
        setStats(next)
      }
      markLive(source)
    }

    const schedulePoll = (delay: number) => {
      if (stopped) return
      if (pollTimer !== null) window.clearTimeout(pollTimer)
      pollTimer = window.setTimeout(() => {
        pollTimer = null
        void pollOnce()
      }, delay)
    }

    const pollOnce = async () => {
      if (stopped || streamHealthy()) {
        stopPolling()
        return
      }

      const controller = new AbortController()
      const generation = pollGeneration
      pollAbort = controller
      const timeout = window.setTimeout(() => controller.abort(), 4000)

      try {
        const res = await fetch('/api/stats', {
          cache: 'no-store',
          signal: controller.signal,
        })
        if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
        const next = (await res.json()) as Snapshot
        // A live SSE always wins over the fallback.
        if (stopped || generation !== pollGeneration || streamHealthy()) return
        applySnapshot(next, 'poll')
      } catch {
        // Keep the link marked lost and try again on the next tick. If polling
        // was the only lifeline, start its grace period now.
        startGrace()
      } finally {
        window.clearTimeout(timeout)
        if (pollAbort === controller) pollAbort = null
        if (!stopped && generation === pollGeneration && !streamHealthy()) {
          schedulePoll(POLL_INTERVAL_MS)
        }
      }
    }

    const startPolling = () => {
      if (stopped) return
      if (pollTimer !== null || pollAbort !== null) return
      schedulePoll(POLL_INTERVAL_MS)
    }

    function markDown() {
      graceTimer = null
      if (stopped || !isConnected) return
      setLink(false)
      if (streamEverLive) setLost(true)
      startPolling()
    }

    const scheduleReconnect = () => {
      if (stopped || reconnectTimer !== null) return
      const base = Math.min(
        RECONNECT_MAX_MS,
        RECONNECT_BASE_MS * 2 ** Math.min(attempt, 3),
      )
      attempt += 1
      const jittered = base * (0.8 + Math.random() * 0.4)
      const delay = Math.max(250, Math.min(RECONNECT_MAX_MS, Math.round(jittered)))
      reconnectTimer = window.setTimeout(() => {
        reconnectTimer = null
        connect()
      }, delay)
    }

    const failStream = () => {
      if (stopped) return
      closeStream()
      startGrace()
      // No established stream yet: fall back to the REST endpoint immediately,
      // but do not call it a "lost link" (that would flash on initial load).
      if (!streamEverLive) startPolling()
      scheduleReconnect()
    }

    // Silence is a failure too; rearmed by every message instead of polled.
    const heard = () => {
      lastSignalAt = Date.now()
      window.clearTimeout(stallTimer)
      stallTimer = window.setTimeout(failStream, STREAM_STALL_MS)
    }

    function connect() {
      if (stopped || es !== null) return
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }

      const current = new EventSource('/api/stream')
      es = current
      heard()

      current.onopen = () => {
        if (stopped || es !== current) return
        heard()
        markLive('stream')
      }

      current.onmessage = (event) => {
        if (stopped || es !== current) return
        heard()
        try {
          const next = JSON.parse(event.data) as Snapshot
          applySnapshot(next, 'stream')
        } catch {
          // a garbled message: the next one will do
        }
      }

      current.onerror = () => {
        if (stopped || es !== current) return
        failStream()
      }
    }

    const reconnectNow = () => {
      if (stopped) return
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      closeStream()
      attempt = 0
      connect()
    }

    // Focus/visibility can fire together, so only replace a socket that is not
    // healthy and has had a moment to settle.
    const nudge = () => {
      if (stopped || streamHealthy()) return
      if (es !== null && Date.now() - lastSignalAt < 750) return
      reconnectNow()
    }

    const handleOnline = () => {
      reconnectNow()
      if (!isConnected) startPolling()
    }
    const handleFocus = () => nudge()
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') nudge()
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('focus', handleFocus)
    document.addEventListener('visibilitychange', handleVisibility)

    connect()

    return () => {
      stopped = true
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('focus', handleFocus)
      document.removeEventListener('visibilitychange', handleVisibility)
      closeStream()
      stopPolling()
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }
      clearGrace()
    }
  }, [enabled])

  return { stats, connected, linkLost }
}
