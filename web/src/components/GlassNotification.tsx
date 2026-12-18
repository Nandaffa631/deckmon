import { useEffect, useRef, useState } from 'react'
import { Wifi, WifiOff } from 'lucide-react'
import { useReducedMotion } from '../hooks/useReducedMotion'

type Tone = 'alert' | 'ok'

type GlassNotificationProps = {
  open: boolean
  tone: Tone
  title: string
  detail?: string
  /** Auto-dismiss after this many ms. Omit for persistent alerts. */
  duration?: number
  onDismiss?: () => void
}

/**
 * Floating glass toast. Enter/exit are animated in CSS; this component keeps
 * the node mounted until the exit animation has finished and owns the
 * auto-dismiss timer (paused on hover/focus).
 */
export function GlassNotification({
  open,
  tone,
  title,
  detail,
  duration,
  onDismiss,
}: GlassNotificationProps) {
  const reduced = useReducedMotion()
  const [present, setPresent] = useState(open)
  const [leaving, setLeaving] = useState(false)
  const [paused, setPaused] = useState(false)
  const remaining = useRef<number | null>(null)
  const dismissRef = useRef(onDismiss)

  dismissRef.current = onDismiss

  // Mount / unmount with a real exit state instead of popping off the page.
  useEffect(() => {
    if (open) {
      setPresent(true)
      setLeaving(false)
      return
    }
    if (!present) return

    setLeaving(true)
    const id = window.setTimeout(
      () => {
        setLeaving(false)
        setPresent(false)
      },
      reduced ? 0 : 210,
    )
    return () => window.clearTimeout(id)
  }, [open, present, reduced])

  // Reset the lifetime whenever the toast is (re)opened.
  useEffect(() => {
    if (!open) {
      remaining.current = null
      return
    }
    remaining.current = duration ?? null
    setPaused(false)
  }, [open, duration])

  // Auto-dismiss timer with pause/resume support.
  useEffect(() => {
    if (!open || duration == null || paused) return

    const total = remaining.current ?? duration
    if (total <= 0) {
      dismissRef.current?.()
      return
    }

    const started = performance.now()
    const id = window.setTimeout(() => {
      remaining.current = 0
      dismissRef.current?.()
    }, total)

    return () => {
      window.clearTimeout(id)
      remaining.current = Math.max(0, total - (performance.now() - started))
    }
  }, [open, duration, paused])

  if (!present) return null

  const Icon = tone === 'alert' ? WifiOff : Wifi
  const dismissible = duration != null

  return (
    <div
      className="glass-toast"
      data-tone={tone}
      data-leaving={leaving ? 'true' : 'false'}
      role={tone === 'alert' ? 'alert' : 'status'}
      tabIndex={dismissible ? 0 : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className="toast-icon" aria-hidden="true">
        <Icon size={15} />
      </span>
      <span className="toast-copy">
        <span className="toast-title">{title}</span>
        {detail ? <span className="toast-detail">{detail}</span> : null}
      </span>
      {dismissible ? (
        <span className="toast-progress" aria-hidden="true">
          <i
            style={{
              animationDuration: `${duration}ms`,
              animationPlayState: paused || !open ? 'paused' : 'running',
            }}
          />
        </span>
      ) : null}
    </div>
  )
}
