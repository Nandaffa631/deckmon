import type { RefObject } from 'preact'
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks'
import { Camera, Check, Circle, Folder, Lock, Monitor, Terminal, VolumeX } from 'lucide-preact'
import type { LucideIcon } from 'lucide-preact'
import type { GlassEngine } from '../glass/engine'
import { post } from '../lib/api'
import { tidyLabel } from '../lib/format'
import type { Button } from '../types'
import { usePress } from './usePress'

const ICONS: Record<string, LucideIcon> = { Camera, Folder, Lock, Monitor, Terminal, VolumeX }

const HOLD_MS = 600
const REPEAT_MS = 500

export type Phase = 'idle' | 'sending' | 'done' | 'failed' | 'early'

function Key({
  button,
  engine,
  disabled,
  forced,
}: {
  button: Button
  engine: RefObject<GlassEngine | null>
  disabled: boolean
  forced?: Phase
}) {
  const [state, setPhase] = useState<Phase>('idle')
  const [down, setDown] = useState(false)
  const phase = forced ?? state
  const timers = useRef({ slow: 0, reset: 0 })
  const firedAt = useRef(-REPEAT_MS)
  const fired = useRef(false)
  const dropped = useRef(false)
  const mounted = useRef(true)
  const isLock = button.icon === 'Lock' || button.id === 'lock'
  // Locking by accident is annoying, so it (and anything marked confirm) is held.
  const needsHold = isLock || button.confirm === true

  useEffect(
    () => () => {
      mounted.current = false
      window.clearTimeout(timers.current.slow)
      window.clearTimeout(timers.current.reset)
    },
    [],
  )

  useEffect(() => {
    engine.current?.fault(button.id, phase === 'failed')
  }, [engine, button.id, phase])

  const show = (next: Phase, ms: number) => {
    // a command can answer after the key has left the screen
    if (!mounted.current) return
    window.clearTimeout(timers.current.reset)
    setPhase(next)
    timers.current.reset = window.setTimeout(() => setPhase('idle'), ms)
  }

  const fire = async () => {
    if (performance.now() - firedAt.current < REPEAT_MS) return
    firedAt.current = performance.now()
    window.clearTimeout(timers.current.reset)
    window.clearTimeout(timers.current.slow)
    setPhase('idle')
    timers.current.slow = window.setTimeout(() => setPhase('sending'), 300)
    try {
      await post(`/api/action/${encodeURIComponent(button.id)}`)
      window.clearTimeout(timers.current.slow)
      show('done', isLock ? 1000 : 700)
    } catch {
      window.clearTimeout(timers.current.slow)
      show('failed', 3000)
    }
    engine.current?.cancelHold(button.id)
  }

  const release = () => {
    setDown(false)
    engine.current?.press(button.id, false)
  }

  const abandonHold = () => {
    if (needsHold && !fired.current) engine.current?.cancelHold(button.id)
  }

  // The link can drop under a finger that is still down. Let go at once, and
  // make the lift that follows do nothing, even if the link is back by then.
  useLayoutEffect(() => {
    if (!disabled) return
    dropped.current = true
    release()
    abandonHold()
  }, [disabled])

  const handlers = usePress({
    onDown: () => {
      if (disabled) return
      dropped.current = false
      fired.current = false
      setDown(true)
      engine.current?.press(button.id, true)
      navigator.vibrate?.(10)
      if (needsHold) {
        engine.current?.hold(button.id, HOLD_MS, () => {
          fired.current = true
          void fire()
        })
      }
    },
    onUp: () => {
      // always let go first: a key must never stay squished
      release()
      if (disabled || dropped.current) return abandonHold()
      if (!needsHold) void fire()
      else if (!fired.current) {
        engine.current?.cancelHold(button.id)
        show('early', 1200)
      }
    },
    onCancel: () => {
      release()
      abandonHold()
    },
    onKey: () => {
      if (!disabled) void fire()
    },
  })

  const Icon = phase === 'done' ? Check : (ICONS[button.icon] ?? Circle)
  const label =
    phase === 'failed'
      ? "Didn't run"
      : phase === 'sending'
        ? 'Sending'
        : phase === 'early'
          ? 'Hold'
          : phase === 'done' && isLock
            ? 'Locked'
            : tidyLabel(button.label)

  return (
    <button
      type="button"
      className={`key ${phase} ${down ? 'down' : ''}`}
      data-glass="key"
      data-id={button.id}
      data-hold={needsHold ? '' : undefined}
      aria-disabled={disabled || undefined}
      {...handlers}
    >
      <span className="face" data-face>
        <Icon aria-hidden="true" />
        <span aria-live="polite">{label}</span>
      </span>
    </button>
  )
}

export function Keys({
  buttons,
  failed,
  engine,
  disabled,
  forced,
}: {
  buttons: Button[]
  failed: boolean
  engine: RefObject<GlassEngine | null>
  disabled: boolean
  forced?: Record<string, Phase>
}) {
  if (!buttons.length) {
    return <p className="keys-missing">{failed ? 'Actions unavailable' : ''}</p>
  }
  return (
    <div className="keys" role="group" aria-label="Actions">
      {buttons.map((button) => (
        <Key key={button.id} button={button} engine={engine} disabled={disabled} forced={forced?.[button.id]} />
      ))}
    </div>
  )
}
