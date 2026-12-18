export function bytes(n: number, digits = 1): string {
  if (!n || n < 1) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  const i = Math.min(units.length - 1, Math.floor(Math.log(n) / Math.log(1024)))
  const value = n / Math.pow(1024, i)
  return `${value.toFixed(i === 0 ? 0 : digits)} ${units[i]}`
}

export function rate(n: number): string {
  return `${bytes(n)}/s`
}

export function uptime(sec: number): string {
  if (!sec) return '--'
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}D ${h}H`
  if (h > 0) return `${h}H ${m}M`
  return `${m}M`
}

export function clock(d: Date): string {
  return d.toLocaleTimeString('en-GB', { hour12: false })
}

export function dateLine(d: Date): string {
  return d
    .toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' })
    .toUpperCase()
}
