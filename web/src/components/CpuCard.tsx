import { Card } from './Card'
import { Gauge } from './Gauge'
import { Sparkline } from './Sparkline'
import { Ticker } from './Ticker'
import type { CPU } from '../types'

function coreScale(value: number): number {
  if (!Number.isFinite(value)) return 0.02
  return Math.max(0.02, Math.min(1, value / 100))
}

export function CpuCard({ cpu, history }: { cpu: CPU; history: number[] }) {
  return (
    <Card
      title="CPU"
      accent="#7df9ff"
      right={`${cpu.threads}T / ${cpu.cores}C`}
    >
      <div className="cpu-top">
        <Gauge value={cpu.usage} label="LOAD" color="#7df9ff" />
        <div className="stat-stack">
          <div className="stat">
            <span>TEMP</span>
            <b>
              {cpu.tempC ? (
                <>
                  <Ticker value={cpu.tempC} animateOnMount={false} />°C
                </>
              ) : (
                '--'
              )}
            </b>
          </div>
          <div className="stat">
            <span>FREQ</span>
            <b>
              {cpu.freqMHz ? (
                <>
                  <Ticker
                    value={cpu.freqMHz}
                    animateOnMount={false}
                    format={(n) => (n / 1000).toFixed(2)}
                  />
                  G
                </>
              ) : (
                '--'
              )}
            </b>
          </div>
          <div className="stat">
            <span>LOAD</span>
            <b>
              <Ticker
                value={cpu.load[0]}
                animateOnMount={false}
                format={(n) => n.toFixed(2)}
              />
            </b>
          </div>
        </div>
        <div className="cpu-spark">
          <Sparkline data={history} color="#7df9ff" height={34} />
          <span className="micro">60s</span>
        </div>
      </div>

      <div className="cores">
        {cpu.perCore.map((v, i) => (
          <div className="core" key={i}>
            <div className="core-bar">
              <i
                style={{
                  transform: `scaleY(${coreScale(v)})`,
                  background: v > 85 ? '#ff4fd8' : v > 60 ? '#ffb347' : '#39ff88',
                  boxShadow: `0 0 3px ${v > 85 ? '#ff4fd8' : v > 60 ? '#ffb347' : '#39ff88'}`,
                }}
              />
            </div>
            <span>{i}</span>
          </div>
        ))}
      </div>

      <div className="cpu-model">{cpu.model}</div>
    </Card>
  )
}
