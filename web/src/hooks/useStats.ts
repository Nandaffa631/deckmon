import { useEffect, useRef, useState } from 'react'
import type { Snapshot } from '../types'

const RECONNECT_BASE_MS = 1000
const RECONNECT_MAX_MS = 5000
/** Keep a just-lost link "up" briefly so normal reconnects never flash a toast. */
const LOSS_GRACE_MS = 2700
/** REST fallback cadence while the EventSource is down. */
const POLL_INTERVAL_MS = 2000
/** The server emits once a second; this much silence means the stream stalled. */
const STREAM_STALL_MS = 6000
const MONITOR_INTERVAL_MS = 500

export function useStats() {
  const [stats, setStats] = useState<Snapshot | null>(null)
  const [connected, setConnected] = useState(false)
  const [linkLost, setLinkLost] = useState(false)
  const [lastError, setLastError] = useState<string | null>(null)
  const statsTsRef = useRef<number | null>(null)

  useEffect(() => {
    let stopped = false
    let es: EventSource | null = null
    let reconnectTimer: number | null = null
    let monitorTimer: number | null = null
    let pollTimer: number | null = null
    let pollAbort: AbortController | null = null
    let pollGeneration = 0
    let attempt = 0
    let lastSignalAt = 0
    let graceStartedAt: number | null = null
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

    const closeStream = () => {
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
      graceStartedAt = null
      setLastError(null)
      setLink(true)
      setLost(false)
      if (source === 'stream') {
        streamEverLive = true
        attempt = 0
        stopPolling()
      }
    }

    const startGrace = () => {
      if (stopped || !isConnected || graceStartedAt !== null) return
      graceStartedAt = Date.now()
    }

    const applySnapshot = (next: Snapshot, source: 'stream' | 'poll') => {
      if (statsTsRef.current === null || next.ts >= statsTsRef.current) {
        statsTsRef.current = next.ts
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

    const markDown = () => {
      if (stopped || !isConnected) return
      graceStartedAt = null
      setLink(false)
      if (streamEverLive) {
        setLost(true)
        setLastError('LINK LOST')
      }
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

    function connect() {
      if (stopped || es !== null) return
      if (reconnectTimer !== null) {
        window.clearTimeout(reconnectTimer)
        reconnectTimer = null
      }

      const current = new EventSource('/api/stream')
      es = current
      lastSignalAt = Date.now()

      current.onopen = () => {
        if (stopped || es !== current) return
        lastSignalAt = Date.now()
        markLive('stream')
      }

      current.onmessage = (event) => {
        if (stopped || es !== current) return
        lastSignalAt = Date.now()
        try {
          const next = JSON.parse(event.data) as Snapshot
          applySnapshot(next, 'stream')
        } catch {
          setLastError('BAD DATA')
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
    monitorTimer = window.setInterval(() => {
      if (stopped) return
      if (es !== null && Date.now() - lastSignalAt >= STREAM_STALL_MS) {
        failStream()
      }
      if (
        isConnected &&
        graceStartedAt !== null &&
        Date.now() - graceStartedAt >= LOSS_GRACE_MS
      ) {
        markDown()
      }
    }, MONITOR_INTERVAL_MS)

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
      if (monitorTimer !== null) {
        window.clearInterval(monitorTimer)
        monitorTimer = null
      }
    }
  }, [])

  return { stats, connected, linkLost, lastError }
}
