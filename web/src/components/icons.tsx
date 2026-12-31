// One hand for every picture on the screen: a 64 grid and a 5 wide round line,
// the drawing used on the desk's other small screens. Media controls are solid,
// as in the desktop's player.
import type { ComponentChildren } from 'preact'

export type Icon = (props: { label?: string }) => preact.JSX.Element

const line =
  (children: ComponentChildren): Icon =>
  ({ label }) => (
    <svg viewBox="0 0 64 64" role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : 'true'}>
      {children}
    </svg>
  )

const solid =
  (children: ComponentChildren): Icon =>
  () => (
    <svg className="solid" viewBox="0 0 64 64" aria-hidden="true">
      {children}
    </svg>
  )

export const Lock = line(
  <>
    <rect x="11" y="27" width="42" height="31" rx="9" />
    <path d="M20 27v-8a12 12 0 0 1 24 0v8M32 40v6" />
  </>,
)
export const Camera = line(
  <>
    <path d="M7 19v-5a7 7 0 0 1 7-7h5M45 7h5a7 7 0 0 1 7 7v5M57 45v5a7 7 0 0 1-7 7h-5M19 57h-5a7 7 0 0 1-7-7v-5" />
    <circle cx="32" cy="32" r="11" />
  </>,
)
export const Terminal = line(
  <>
    <rect x="5" y="10" width="54" height="44" rx="9" />
    <path d="M16 23l10 9-10 9M32 42h15" />
  </>,
)
export const Folder = line(
  <path d="M6 48V18a8 8 0 0 1 8-8h9a7 7 0 0 1 5.3 2.4L32 17h18a8 8 0 0 1 8 8v23a8 8 0 0 1-8 8H14a8 8 0 0 1-8-8zM6 28h52" />,
)
export const Mute = line(<path d="M8 24h9l13-11v38L17 40H8zM42 25l14 14M56 25L42 39" />)
export const Monitor = line(
  <>
    <rect x="6" y="9" width="52" height="36" rx="7" />
    <path d="M32 45v11M21 57h22" />
  </>,
)
export const Check = line(<path d="M12 34l13 13 27-30" />)
export const Circle = line(<circle cx="32" cy="32" r="22" />)
export const Thermometer = line(
  <>
    <path d="M40 35V14a8 8 0 0 0-16 0v21a14 14 0 1 0 16 0z" />
    <path d="M32 46V25" stroke-width="7" />
  </>,
)
export const Down = line(<path d="M32 10v43M14 36l18 18 18-18" />)
export const Up = line(<path d="M32 54V11M14 28l18-18 18 18" />)

export const Play = solid(<path d="M18 12v40l33-20z" />)
export const Pause = solid(<path d="M19 13h7v38h-7zM38 13h7v38h-7z" />)
export const Previous = solid(<path d="M8 15v34M32 17v30L14 32zM55 17v30L37 32z" />)
export const Next = solid(<path d="M56 15v34M32 17v30l18-15zM9 17v30l18-15z" />)
