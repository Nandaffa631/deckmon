import { useCallback, useEffect, useRef, useState } from 'react'
import { Camera, Circle, Folder, Lock, Monitor, Terminal, VolumeX } from 'lucide-react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import type { LucideIcon } from 'lucide-react'
import { post } from '../lib/api'
import { useReducedMotion } from '../hooks/useReducedMotion'
import type { Button } from '../types'

const icons: Record<string, LucideIcon> = {
  Camera,
  Folder,
  Lock,
  Monitor,
  Terminal,
  VolumeX,
}

export function MacroGrid({ buttons }: { buttons: Button[] }) {
  const [pressed, setPressed] = useState<string | null>(null)
  const [sending, setSending] = useState<string | null>(null)
  const reduced = useReducedMotion()
  const gridRef = useRef<HTMLDivElement>(null)
  const keyRefs = useRef(new Map<string, HTMLButtonElement>())
  const raf = useRef(0)
  const pressTimer = useRef(0)

  const resetMagnification = useCallback(() => {
    window.cancelAnimationFrame(raf.current)
    keyRefs.current.forEach((el) => el.style.setProperty('--mag', '0'))
  }, [])

  // Both the proximity rAF and the press-flash timer must die with the dock.
  useEffect(
    () => () => {
      resetMagnification()
      window.clearTimeout(pressTimer.current)
    },
    [resetMagnification],
  )

  // Subtle proximity magnification. CSS vars are written straight to the
  // buttons, so pointer movement never triggers a React render.
  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (reduced || event.pointerType === 'touch') return
    const grid = gridRef.current
    if (!grid) return

    const px = event.clientX
    const py = event.clientY
    if (!Number.isFinite(px) || !Number.isFinite(py)) return

    window.cancelAnimationFrame(raf.current)
    raf.current = window.requestAnimationFrame(() => {
      const rect = grid.getBoundingClientRect()
      if (!rect.width || !rect.height) return

      keyRefs.current.forEach((el) => {
        const width = el.offsetWidth
        const height = el.offsetHeight
        if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
          el.style.setProperty('--mag', '0')
          return
        }

        const cx = rect.left + el.offsetLeft + width / 2
        const cy = rect.top + el.offsetTop + height / 2
        const distance = Math.hypot(px - cx, py - cy)
        const radius = Math.max(96, width * 2.2)
        if (!Number.isFinite(distance) || !Number.isFinite(radius) || radius <= 0) {
          el.style.setProperty('--mag', '0')
          return
        }

        const falloff = Math.max(0, 1 - distance / radius)
        const eased = falloff * falloff * (3 - 2 * falloff)
        el.style.setProperty('--mag', eased.toFixed(3))
      })
    })
  }

  const fire = async (button: Button) => {
    setPressed(button.id)
    setSending(button.id)
    try {
      await post(`/api/action/${button.id}`)
    } catch {
      // ignored: the UI reflects the press anyway
    }
    setSending((current) => (current === button.id ? null : current))
    window.clearTimeout(pressTimer.current)
    pressTimer.current = window.setTimeout(
      () => setPressed((p) => (p === button.id ? null : p)),
      450,
    )
  }

  return (
    <div className="macro-card" role="group" aria-label="Macro dock">
      <div className="macro-head">
        <span>MACROS</span>
        <span className="micro">{buttons.length} KEYS</span>
      </div>
      {buttons.length === 0 ? (
        <div className="empty">NO MACROS</div>
      ) : (
        <div
          className="macro-grid"
          ref={gridRef}
          onPointerMove={handlePointerMove}
          onPointerLeave={resetMagnification}
          onPointerCancel={resetMagnification}
        >
          {buttons.map((button) => {
            const Icon = icons[button.icon] ?? Circle
            const active = pressed === button.id
            return (
              <button
                key={button.id}
                type="button"
                className={`macro ${active ? 'pressed' : ''}`}
                ref={(el) => {
                  if (el) keyRefs.current.set(button.id, el)
                  else keyRefs.current.delete(button.id)
                }}
                style={
                  {
                    '--key': button.color,
                    borderColor: `${button.color}55`,
                    color: button.color,
                    background: `${button.color}0a`,
                  } as CSSProperties
                }
                aria-busy={sending === button.id || undefined}
                onClick={() => fire(button)}
                onFocus={(event) => {
                  if (event.currentTarget.matches(':focus-visible')) {
                    keyRefs.current.get(button.id)?.style.setProperty('--mag', '0.85')
                  }
                }}
                onBlur={() => keyRefs.current.get(button.id)?.style.setProperty('--mag', '0')}
              >
                <Icon size={17} aria-hidden="true" />
                <span>{button.label}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
