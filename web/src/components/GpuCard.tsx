import { Card } from './Card'
import { Gauge } from './Gauge'
import { Sparkline } from './Sparkline'
import { Ticker } from './Ticker'
import type { GPU } from '../types'
import { bytes } from '../lib/format'

export function GpuCard({ gpu, history }: { gpu?: GPU; history: number[] }) {
  return (
    <Card title="GPU" accent="#ff4fd8" right={gpu?.name ?? 'NO GPU'}>
      {gpu ? (
        <>
          <div className="gpu-top">
            <Gauge value={gpu.usage} label="LOAD" color="#ff4fd8" />
            <div className="stat-stack">
              <div className="stat">
                <span>TEMP</span>
                <b>{gpu.tempC ? `${Math.round(gpu.tempC)}°C` : '--'}</b>
              </div>
              <div className="stat">
                <span>FAN</span>
                <b>{gpu.fanRPM ? `${gpu.fanRPM} RPM` : '--'}</b>
              </div>
              <div className="stat">
                <span>PWR</span>
                <b>{gpu.powerW ? `${Math.round(gpu.powerW)} W` : '--'}</b>
              </div>
            </div>
            <div className="cpu-spark">
              <Sparkline data={history} color="#ff4fd8" height={34} />
              <span className="micro">60s</span>
            </div>
          </div>

          <div className="vram">
            <div className="bar">
              <i
                style={{
                  transform: `scaleX(${
                    gpu.vramTotal && Number.isFinite(gpu.vramUsed)
                      ? Math.max(0, Math.min(1, gpu.vramUsed / gpu.vramTotal))
                      : 0
                  })`,
                  background: '#ff4fd8',
                  boxShadow: '0 0 6px #ff4fd8',
                }}
              />
            </div>
            <div className="bar-labels">
              <span>VRAM</span>
              <b>
                {bytes(gpu.vramUsed)} / {bytes(gpu.vramTotal)}
              </b>
            </div>
          </div>

          <div className="gpu-clocks">
            CORE {gpu.coreMHz || '--'} MHz <span>·</span> MEM {gpu.memMHz || '--'} MHz{' '}
            <span>·</span> BUSY <Ticker value={gpu.memUsage} animateOnMount={false} />%
          </div>
        </>
      ) : (
        <div className="empty">NO GPU SENSOR</div>
      )}
    </Card>
  )
}
