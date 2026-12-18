import { useCallback, useEffect, useRef, useState } from 'react'
import { BootScreen } from './components/BootScreen'
import { CalendarCard } from './components/CalendarCard'
import { CpuCard } from './components/CpuCard'
import { GlassNotification } from './components/GlassNotification'
import { GpuCard } from './components/GpuCard'
import { Header } from './components/Header'
import { MacroGrid } from './components/MacroGrid'
import { MediaCard } from './components/MediaCard'
import { MemoryCard } from './components/MemoryCard'
import { StorageNetCard } from './components/StorageNetCard'
import { useSeries } from './hooks/useSeries'
import { useServerClock } from './hooks/useServerClock'
import { useStats } from './hooks/useStats'
import { getJSON } from './lib/api'
import type { AppConfig, Button } from './types'

export default function App() {
  const { stats, connected, linkLost } = useStats()
  const now = useServerClock(stats?.ts)
  const [buttons, setButtons] = useState<Button[]>([])
  const [restored, setRestored] = useState(false)
  const [reconnectId, setReconnectId] = useState(0)
  const wasLost = useRef(false)

  const cpuHistory = useSeries(stats?.cpu.usage)
  const gpuHistory = useSeries(stats?.gpu?.usage)
  const rxHistory = useSeries(stats?.net.rxBps)

  useEffect(() => {
    getJSON<AppConfig>('/api/config')
      .then((cfg) => setButtons(cfg.buttons ?? []))
      .catch(() => {})
  }, [])

  // Announce recovery once, and only after a link that was actually reported
  // lost came back (never on the initial connection).
  useEffect(() => {
    if (connected) {
      if (wasLost.current) {
        wasLost.current = false
        setRestored(true)
        setReconnectId((id) => id + 1)
      }
    } else if (linkLost) {
      wasLost.current = true
    }
  }, [connected, linkLost])

  const dismissRestored = useCallback(() => setRestored(false), [])

  if (!stats) return <BootScreen connected={connected} />

  return (
    <div className={`app ${connected ? '' : 'offline'}`}>
      <Header stats={stats} now={now} connected={connected} />
      <div className="notif-anchor">
        <div className="notif-layer">
          <GlassNotification
            key={`restored-${reconnectId}`}
            open={restored && connected}
            tone="ok"
            title="LINK RESTORED"
            detail="TELEMETRY STREAM RESUMED"
            duration={3600}
            onDismiss={dismissRestored}
          />
          <GlassNotification
            open={linkLost && !connected}
            tone="alert"
            title="LINK LOST"
            detail="RECONNECTING TO TELEMETRY"
          />
        </div>
      </div>
      <main className="grid">
        <div className="col">
          <CpuCard cpu={stats.cpu} history={cpuHistory} />
          <MemoryCard mem={stats.mem} processes={stats.processes} />
        </div>
        <div className="col">
          <GpuCard gpu={stats.gpu} history={gpuHistory} />
          <StorageNetCard stats={stats} rxHistory={rxHistory} />
        </div>
        <div className="col right">
          <MediaCard media={stats.media} />
          <CalendarCard now={now} />
          <MacroGrid buttons={buttons} />
        </div>
      </main>
    </div>
  )
}
