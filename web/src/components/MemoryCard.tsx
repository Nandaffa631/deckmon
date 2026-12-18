import { Card } from './Card'
import { Bar } from './Bar'
import type { Mem, Process } from '../types'
import { bytes } from '../lib/format'

export function MemoryCard({ mem, processes }: { mem: Mem; processes: Process[] }) {
  return (
    <Card title="MEMORY" accent="#39ff88" right={bytes(mem.total)}>
      <Bar
        label="RAM"
        value={mem.percent}
        detail={`${bytes(mem.used)} / ${bytes(mem.total)}`}
        color="#39ff88"
      />
      <Bar
        label="SWAP"
        value={mem.swapPercent}
        detail={mem.swapTotal ? `${bytes(mem.swapUsed)} / ${bytes(mem.swapTotal)}` : 'NONE'}
        color="#ffb347"
      />
      <div className="proc-list">
        {processes.slice(0, 3).map((p) => (
          <div className="proc" key={p.pid}>
            <span>{p.name}</span>
            <b>{p.cpu.toFixed(0)}%</b>
            <em>{bytes(p.memMB * 1024 * 1024)}</em>
          </div>
        ))}
      </div>
    </Card>
  )
}
