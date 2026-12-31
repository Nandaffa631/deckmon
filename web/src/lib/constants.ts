// When a number turns yellow (worth a look) or red (too hot).
export const HOT_TEMP = 80
export const FAULT_TEMP = 90
export const BUSY_LOAD = 85
export const FULL = 85
/** NVMe temperature is only worth showing once it is warm. */
export const DISK_TEMP = 60

export type Tone = '' | 'hot' | 'fault'

export const tempTone = (c: number): Tone => (c >= FAULT_TEMP ? 'fault' : c >= HOT_TEMP ? 'hot' : '')
export const loadTone = (pct: number): Tone => (pct >= BUSY_LOAD ? 'hot' : '')
export const fullTone = (pct: number): Tone => (pct >= FULL ? 'hot' : '')
