import type { ComponentChildren } from 'preact'
import { useEffect, useRef, useState } from 'preact/hooks'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-preact'
import { post } from '../lib/api'
import type { Media } from '../types'
import { usePress } from './usePress'

function Transport({
  label,
  disabled,
  onRun,
  children,
}: {
  label: string
  disabled: boolean
  onRun: () => void
  children: ComponentChildren
}) {
  const [down, setDown] = useState(false)
  const run = () => {
    if (!disabled) onRun()
  }
  const handlers = usePress({
    onDown: () => {
      if (disabled) return
      setDown(true)
      navigator.vibrate?.(10)
    },
    onUp: () => {
      setDown(false)
      run()
    },
    onCancel: () => setDown(false),
    onKey: run,
  })
  return (
    <button
      type="button"
      className={down ? 'down' : ''}
      aria-label={label}
      aria-disabled={disabled || undefined}
      {...handlers}
    >
      {children}
    </button>
  )
}

export function MediaPane({ media, disabled }: { media: Media; disabled: boolean }) {
  // Play/pause swaps at once and is reconciled with what the PC reports.
  const [guess, setGuess] = useState<'Playing' | 'Paused' | null>(null)
  const [failed, setFailed] = useState(false)
  const timers = useRef({ guess: 0, failed: 0 })

  useEffect(
    () => () => {
      window.clearTimeout(timers.current.guess)
      window.clearTimeout(timers.current.failed)
    },
    [],
  )

  useEffect(() => {
    if (guess && media.status === guess) setGuess(null)
  }, [guess, media.status])

  const send = async (action: string) => {
    setFailed(false)
    try {
      await post(`/api/media/${action}`)
    } catch {
      setGuess(null)
      setFailed(true)
      window.clearTimeout(timers.current.failed)
      timers.current.failed = window.setTimeout(() => setFailed(false), 3000)
    }
  }

  const playing = (guess ?? media.status) === 'Playing'
  const none = !media.available || disabled

  return (
    <div className="pane media" data-glass="pane" data-id="media">
      <div className="data">
        <p className="title">{media.available ? media.title || media.player : 'Nothing playing'}</p>
        <p className={`artist ${failed ? 'fault' : ''}`} aria-live="polite">
          {failed ? "Didn't run" : media.available ? media.artist : ''}
        </p>
      </div>
      <div className="transport">
        <Transport label="Previous" disabled={none} onRun={() => send('previous')}>
          <SkipBack />
        </Transport>
        <Transport
          label={playing ? 'Pause' : 'Play'}
          disabled={none}
          onRun={() => {
            setGuess(playing ? 'Paused' : 'Playing')
            window.clearTimeout(timers.current.guess)
            timers.current.guess = window.setTimeout(() => setGuess(null), 2500)
            void send('play-pause')
          }}
        >
          {playing ? <Pause /> : <Play />}
        </Transport>
        <Transport label="Next" disabled={none} onRun={() => send('next')}>
          <SkipForward />
        </Transport>
      </div>
    </div>
  )
}
