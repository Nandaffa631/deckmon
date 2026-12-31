import { useHistory } from '../hooks/useHistory'
import { fullTone, loadTone } from '../lib/constants'
import { gigabytes, liveGigabytes, short, size } from '../lib/format'
import type { Snapshot } from '../types'
import { Column, Gauge, History, Load, Temperature } from './bits'

// Sensors that are missing (common on Windows) are left out, never shown as 0.
const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(', ')

export function SystemPanes({ stats, morph }: { stats: Snapshot; morph?: string }) {
  const { cpu, gpu, mem, ts } = stats
  const cpuHistory = useHistory(ts, cpu.usage, stats.past?.cpu)
  const gpuHistory = useHistory(ts, gpu?.usage, stats.past?.gpu)

  return (
    <>
      <section className="pane cpu" data-glass="pane" data-id="pane:cpu" data-morph={morph}>
        <div className="data">
          <header className="line">
            <h2>CPU</h2>
            <span className="note">
              {join(
                cpu.freqMHz > 0 && `${short(cpu.freqMHz / 1000)} GHz`,
                cpu.load[0] > 0 && `load ${cpu.load[0].toFixed(1)}`,
              )}
            </span>
          </header>
          <div className="readout">
            <Load value={cpu.usage} tone={loadTone(cpu.usage)} />
            {cpu.tempC > 0 && <Temperature celsius={cpu.tempC} />}
            <History samples={cpuHistory} />
          </div>
          <div className="threads" role="img" aria-label={`${cpu.perCore?.length ?? 0} threads`}>
            {(cpu.perCore ?? []).map((v, i) => (
              <Column key={i} value={v} />
            ))}
          </div>
        </div>
      </section>

      {gpu && (
        <section className="pane gpu" data-glass="pane" data-id="pane:gpu" data-morph={morph}>
          <div className="data">
            <header className="line">
              <h2>GPU</h2>
              <span className="note">
                {join(gpu.fanRPM > 0 && `${gpu.fanRPM} rpm`, gpu.powerW > 0 && `${Math.round(gpu.powerW)} W`)}
              </span>
            </header>
            <div className="readout">
              <Load value={gpu.usage} tone={loadTone(gpu.usage)} />
              {gpu.tempC > 0 && <Temperature celsius={gpu.tempC} />}
              <History samples={gpuHistory} />
            </div>
            {gpu.vramTotal > 0 &&
              (gpu.vramUsed > 0 ? (
                <Gauge
                  label="Video memory"
                  value={liveGigabytes(gpu.vramUsed)}
                  of={`of ${size(gpu.vramTotal)}`}
                  percent={(gpu.vramUsed / gpu.vramTotal) * 100}
                />
              ) : (
                <Gauge label="Video memory" value={size(gpu.vramTotal)} />
              ))}
          </div>
        </section>
      )}

      <section className="pane memory" data-glass="pane" data-id="pane:memory" data-morph={morph}>
        <div className="data">
          <Gauge
            title
            label="Memory"
            note={mem.swapPercent > 1 && `Swap ${size(mem.swapUsed)}`}
            value={liveGigabytes(mem.used)}
            of={`of ${gigabytes(mem.total)} GB`}
            percent={mem.percent}
            tone={fullTone(mem.percent)}
          />
        </div>
      </section>
    </>
  )
}
