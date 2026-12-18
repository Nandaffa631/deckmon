import { Card } from './Card'
import { Bar } from './Bar'
import { Sparkline } from './Sparkline'
import type { Snapshot } from '../types'
import { bytes, rate } from '../lib/format'

export function StorageNetCard({
  stats,
  rxHistory,
}: {
  stats: Snapshot
  rxHistory: number[]
}) {
  const disk = stats.disks[0]
  const nvme = stats.temps.find((t) => t.chip === 'nvme')
  const iface = stats.net.interfaces.find((i) => i.up && i.ip) ?? stats.net.interfaces[0]

  return (
    <Card title="STORAGE / NET" accent="#ffb347" right={iface?.name ?? '--'}>
      <div className="two-col">
        <div className="mini">
          {disk ? (
            <Bar
              label={disk.label}
              value={disk.percent}
              detail={`${bytes(disk.used)} / ${bytes(disk.total)}`}
              color="#ffb347"
            />
          ) : (
            <div className="empty">NO DISK</div>
          )}
          <div className="micro">NVME {nvme ? `${Math.round(nvme.value)}°C` : '--'}</div>
        </div>

        <div className="mini">
          <div className="net-rates">
            <span className="down">↓ {rate(stats.net.rxBps)}</span>
            <span className="up">↑ {rate(stats.net.txBps)}</span>
          </div>
          <Sparkline data={rxHistory} color="#39ff88" height={30} />
          <div className="micro">
            {iface?.ip ?? 'NO IP'}
            {iface?.signal ? ` · ${iface.signal} dBm` : ''}
          </div>
        </div>
      </div>
    </Card>
  )
}
