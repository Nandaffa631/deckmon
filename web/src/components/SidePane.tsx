import type { ComponentChildren } from 'preact'
import { DISK_TEMP, fullTone, tempTone } from '../lib/constants'
import { diskSize, rate, size, tidyLabel } from '../lib/format'
import type { NetIface, Snapshot } from '../types'
import { Meter } from './bits'
import { Down, Up } from './icons'

// Containers, bridges and tunnels are not "the network" a person means.
const VIRTUAL = /^(docker|br-|veth|virbr|tun|tap|tailscale|vethernet|loopback)/i

/** '' while there is no connection. */
function networkName(interfaces: NetIface[] | null): string {
  const real = interfaces?.find((i) => i.up && i.ip && !VIRTUAL.test(i.name))
  if (!real) return ''
  return /^(wl|wi-?fi)|wireless/i.test(real.name) ? 'Wi-Fi' : 'Wired'
}

function Rate({ icon, bytes }: { icon: ComponentChildren; bytes: number }) {
  const [value, unit] = rate(bytes)
  return (
    <span className="rate">
      {icon}
      {value}
      <small>{unit}</small>
    </span>
  )
}

export function SidePane({ stats, morph }: { stats: Snapshot; morph?: string }) {
  const disk = stats.disks?.[0]
  const nvme = stats.temps?.find((t) => t.chip === 'nvme')
  const network = networkName(stats.net.interfaces)

  return (
    <section className="pane side" data-glass="pane" data-id="pane:side" data-morph={morph}>
      <div className="data">
        <header className="line">
          <h2>Busiest</h2>
          <span className="note">{stats.host.os === 'windows' ? '% of CPU' : '% of one core'}</span>
        </header>
        <ol className="table">
          {(stats.processes ?? []).slice(0, 3).map((p) => (
            <li key={p.pid}>
              <span className="name">{p.name}</span>
              <span className="note">{size(p.memMB * 1024 * 1024)}</span>
              <span className="value">{Math.round(p.cpu)}%</span>
            </li>
          ))}
        </ol>
        <div className="rest">
          {disk && (
            <div className="gauge disk">
              <div className="table">
                <span className="label">{tidyLabel(disk.label)}</span>
                {nvme && nvme.value >= DISK_TEMP ? (
                  <span className={`note ${tempTone(nvme.value)}`}>NVMe {Math.round(nvme.value)}°</span>
                ) : (
                  <span className="note">{diskSize(disk.free)} free</span>
                )}
                <span className={`value ${fullTone(disk.percent)}`}>{Math.round(disk.percent)}%</span>
              </div>
              <Meter value={disk.percent} tone={fullTone(disk.percent)} />
            </div>
          )}
          <div className="network">
            <span className="label">{network || 'Network'}</span>
            {!network ? (
              <span className="note">Offline</span>
            ) : (
              <>
                <Rate icon={<Down label="Down" />} bytes={stats.net.rxBps} />
                <Rate icon={<Up label="Up" />} bytes={stats.net.txBps} />
              </>
            )}
          </div>
        </div>
      </div>
    </section>
  )
}
