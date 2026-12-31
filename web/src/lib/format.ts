const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
export const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

/** At most one decimal, and none when it would be ".0". */
export const short = (n: number) => String(Math.round(n * 10) / 10)

export const gigabytes = (bytes: number) => short(bytes / 1024 ** 3)
/** Always one decimal, for a live value whose neighbours must not move. */
export const liveGigabytes = (bytes: number) => (bytes / 1024 ** 3).toFixed(1)

export function size(bytes: number): string {
  const gb = bytes / 1024 ** 3
  if (gb >= 1000) return `${short(gb / 1024)} TB`
  if (gb >= 10) return `${Math.round(gb)} GB`
  if (gb >= 1) return `${short(gb)} GB`
  return `${Math.round(bytes / 1024 ** 2)} MB`
}

/** Disks are counted in decimal, as they are sold and as the desktop shows them. */
export function diskSize(bytes: number): string {
  const gb = bytes / 1e9
  if (gb >= 1000) return `${short(gb / 1000)} TB`
  return gb >= 10 ? `${Math.round(gb)} GB` : `${short(gb)} GB`
}

/** Value and unit. Never more than three figures, so two rates fit side by side. */
export function rate(bytesPerSecond: number): [string, string] {
  const kb = (bytesPerSecond || 0) / 1024
  const scaled = (n: number) => (n < 9.95 ? short(n) : String(Math.round(n)))
  if (kb < 999.5) return [String(Math.round(kb)), 'KB/s']
  if (kb < 999.5 * 1024) return [scaled(kb / 1024), 'MB/s']
  return [scaled(kb / 1024 / 1024), 'GB/s']
}

export const clockText = (d: Date) =>
  `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

export const dateText = (d: Date) =>
  `${DAYS[d.getDay()]}, ${d.getDate()} ${MONTHS[d.getMonth()]}`

// Older config files shipped shouting labels; show them in sentence case.
const OLD_LABELS: Record<string, string> = {
  LOCK: 'Lock',
  SHOT: 'Screenshot',
  TERM: 'Terminal',
  FILES: 'Files',
  MUTE: 'Mute',
  DESK: 'Desktop',
  ROOT: 'Main disk',
}
export const tidyLabel = (label: string) => OLD_LABELS[label] ?? label
