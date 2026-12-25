import { useHistory } from '../hooks/useHistory'
import { fullTone, loadTone, tempTone } from '../lib/constants'
import { gigabytes, liveGigabytes, short, size } from '../lib/format'
import type { Snapshot } from '../types'
import { Column, Figure, History, Meter } from './bits'

// Sensors that are missing (common on Windows) are left out, never shown as 0.
const join = (...parts: (string | false)[]) => parts.filter(Boolean).join(', ')

export function SystemPane({ stats, morph }: { stats: Snapshot; morph?: string }) {
  const { cpu, gpu, mem, ts } = stats
  const cpuHistory = useHistory(ts, cpu.usage, stats.past?.cpu)
  const gpuHistory = useHistory(ts, gpu?.usage, stats.past?.gpu)

  return (
    <div className="pane system" data-glass="pane" data-id="main" data-morph={morph}>
      <div className="data">
        <section className={`cpu ${gpu ? '' : 'alone'}`}>
          <header>
            <h2>CPU</h2>
            <span>
              {join(
                cpu.freqMHz > 0 && `${short(cpu.freqMHz / 1000)} GHz`,
                cpu.load[0] > 0 && `load ${cpu.load[0].toFixed(1)}`,
              )}
            </span>
          </header>
          <div className="readout">
            <Figure size="xl" value={Math.round(cpu.usage)} unit="%" tone={loadTone(cpu.usage)} />
            {cpu.tempC > 0 && (
              <Figure size="l" value={Math.round(cpu.tempC)} unit="°C" tone={tempTone(cpu.tempC)} />
            )}
            <History samples={cpuHistory} />
          </div>
          <div className="threads" role="img" aria-label={`${cpu.perCore?.length ?? 0} threads`}>
            {(cpu.perCore ?? []).map((v, i) => (
              <Column key={i} value={v} />
            ))}
          </div>
        </section>

        {gpu && (
          <section className="gpu">
            <header>
              <h2>GPU</h2>
              <span>
                {join(gpu.fanRPM > 0 && `${gpu.fanRPM} rpm`, gpu.powerW > 0 && `${Math.round(gpu.powerW)} W`)}
              </span>
            </header>
            <div className="readout">
              <Figure size="xl" value={Math.round(gpu.usage)} unit="%" tone={loadTone(gpu.usage)} />
              {gpu.tempC > 0 && (
                <Figure size="l" value={Math.round(gpu.tempC)} unit="°C" tone={tempTone(gpu.tempC)} />
              )}
              <History samples={gpuHistory} />
            </div>
            {gpu.vramTotal > 0 && (
              <div className="vram">
                <span>Video memory</span>
                {gpu.vramUsed > 0 ? (
                  <>
                    <Meter value={(gpu.vramUsed / gpu.vramTotal) * 100} />
                    <span>
                      <b>{liveGigabytes(gpu.vramUsed)}</b> of {size(gpu.vramTotal)}
                    </span>
                  </>
                ) : (
                  <b>{size(gpu.vramTotal)}</b>
                )}
              </div>
            )}
          </section>
        )}

        <section className="memory">
          <header>
            <h2>Memory</h2>
            {mem.swapPercent > 1 && <span>Swap {size(mem.swapUsed)}</span>}
          </header>
          <div className="readout">
            <Figure size="m" value={liveGigabytes(mem.used)} tone={fullTone(mem.percent)} />
            <span className="of">of {gigabytes(mem.total)} GB</span>
          </div>
          <Meter value={mem.percent} tone={fullTone(mem.percent)} />
        </section>
      </div>
    </div>
  )
}
