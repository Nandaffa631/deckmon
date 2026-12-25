import { ArrowDown, ArrowUp } from 'lucide-preact'
import { DISK_TEMP, fullTone, tempTone } from '../lib/constants'
import { rate, size, tidyLabel } from '../lib/format'
import type { NetIface, Snapshot } from '../types'
import { Figure, Meter } from './bits'

// Containers, bridges and tunnels are not "the network" a person means.
const VIRTUAL = /^(docker|br-|veth|virbr|tun|tap|tailscale|vethernet|loopback)/i

function networkName(interfaces: NetIface[] | null): string {
  const real = interfaces?.find((i) => i.up && i.ip && !VIRTUAL.test(i.name))
  if (!real) return 'Offline'
  return /^(wl|wi-?fi)|wireless/i.test(real.name) ? 'Wi-Fi' : 'Wired'
}

export function SidePane({ stats, morph }: { stats: Snapshot; morph?: string }) {
  const disk = stats.disks?.[0]
  const nvme = stats.temps?.find((t) => t.chip === 'nvme')
  const network = networkName(stats.net.interfaces)

  return (
    <div className="pane side" data-glass="pane" data-id="side" data-morph={morph}>
      <div className="data">
        <header>
          <h2>Busiest</h2>
          <span>{stats.host.os === 'windows' ? '% of CPU' : '% of one core'}</span>
        </header>
        <ol className="processes">
          {(stats.processes ?? []).slice(0, 3).map((p) => (
            <li key={p.pid}>
              <span className="name">{p.name}</span>
              <span className="used">{size(p.memMB * 1024 * 1024)}</span>
              <span className="share">{Math.round(p.cpu)}%</span>
            </li>
          ))}
        </ol>
        <div className="pair">
          <section>
            {disk && (
              <>
                <header>
                  <h2>{tidyLabel(disk.label)}</h2>
                </header>
                <Figure size="l" value={Math.round(disk.percent)} unit="%" tone={fullTone(disk.percent)} />
                <Meter value={disk.percent} tone={fullTone(disk.percent)} />
                {nvme && nvme.value >= DISK_TEMP ? (
                  <span className={tempTone(nvme.value)}>NVMe {Math.round(nvme.value)} °C</span>
                ) : (
                  <span>{size(disk.free)} free</span>
                )}
              </>
            )}
          </section>
          <section>
            <header>
              <h2>{network}</h2>
            </header>
            {network !== 'Offline' && (
              <>
                <p className="rate">
                  <ArrowDown aria-label="Down" />
                  {rate(stats.net.rxBps)}
                </p>
                <p className="rate">
                  <ArrowUp aria-label="Up" />
                  {rate(stats.net.txBps)}
                </p>
              </>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
