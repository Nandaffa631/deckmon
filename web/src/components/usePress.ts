import { useRef } from 'preact/hooks'

interface PressHandlers {
  onDown: () => void
  /** Finger lifted inside the control. */
  onUp: () => void
  /** Finger slid off, or the system took the touch away. */
  onCancel: () => void
  /** Keyboard activation. */
  onKey: () => void
}

type Pointer = PointerEvent & { currentTarget: HTMLElement }

/** Act visually on the way down, run the action on release inside the target. */
export function usePress({ onDown, onUp, onCancel, onKey }: PressHandlers) {
  const pointer = useRef<number | null>(null)

  const cancel = (e: Pointer) => {
    if (pointer.current !== e.pointerId) return
    pointer.current = null
    onCancel()
  }

  return {
    onPointerDown: (e: Pointer) => {
      if (pointer.current !== null || e.button > 0) return
      pointer.current = e.pointerId
      onDown()
    },
    onPointerMove: (e: Pointer) => {
      if (pointer.current !== e.pointerId) return
      const r = e.currentTarget.getBoundingClientRect()
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) cancel(e)
    },
    onPointerUp: (e: Pointer) => {
      if (pointer.current !== e.pointerId) return
      pointer.current = null
      onUp()
    },
    onPointerCancel: cancel,
    onClick: (e: MouseEvent) => {
      if (e.detail === 0) onKey()
    },
    onContextMenu: (e: MouseEvent) => e.preventDefault(),
  }
}
