export interface Host {
  hostname: string
  distro: string
  kernel: string
  os: string
  uptime: number
}

export interface CPU {
  model: string
  cores: number
  threads: number
  usage: number
  perCore: number[]
  load: [number, number, number]
  freqMHz: number
  tempC: number
}

export interface Mem {
  total: number
  used: number
  available: number
  percent: number
  swapTotal: number
  swapUsed: number
  swapPercent: number
}

export interface GPU {
  name: string
  usage: number
  memUsage: number
  vramUsed: number
  vramTotal: number
  tempC: number
  fanRPM: number
  powerW: number
  coreMHz: number
  memMHz: number
}

export interface Temp {
  label: string
  value: number
  max?: number
  chip: string
}

export interface Disk {
  label: string
  mount: string
  total: number
  used: number
  free: number
  percent: number
}

export interface NetIface {
  name: string
  up: boolean
  ip: string
  rxBps: number
  txBps: number
  rxTotal: number
  txTotal: number
  speedMbps: number
  signal: number
}

export interface Net {
  interfaces: NetIface[]
  rxBps: number
  txBps: number
  rxTotal: number
  txTotal: number
}

export interface Media {
  available: boolean
  status: string
  title: string
  artist: string
  album: string
  artUrl: string
  player: string
}

export interface Weather {
  tempC: number
  feelsC: number
  humidity: number
  code: number
  label: string
  isDay: boolean
  windKph: number
  sunrise: string
  sunset: string
  updated: number
  location: string
}

export interface Process {
  pid: number
  name: string
  cpu: number
  memMB: number
}

export interface Snapshot {
  ts: number
  host: Host
  cpu: CPU
  mem: Mem
  gpu?: GPU
  temps: Temp[]
  disks: Disk[]
  net: Net
  media: Media
  weather?: Weather
  processes: Process[]
  /** Backdrop revision; empty selects the built-in one. */
  wallpaper?: string
  /** Demo screenshots only: earlier samples for the history lines. */
  past?: { cpu: [number, number][]; gpu: [number, number][] }
}

export interface Button {
  id: string
  label: string
  icon: string
  confirm?: boolean
}

export interface AppConfig {
  hostname: string
  dock?: string
  buttons: Button[]
}
