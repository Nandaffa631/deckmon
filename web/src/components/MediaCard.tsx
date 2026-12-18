import { Music, Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { Card } from './Card'
import { post } from '../lib/api'
import type { Media } from '../types'

export function MediaCard({ media }: { media: Media }) {
  const isPlaying = media.status === 'Playing'
  const art = media.artUrl?.startsWith('http') ? media.artUrl : ''

  return (
    <Card
      title="MEDIA"
      accent="#39ff88"
      right={media.player || 'MPRIS'}
      className="media-card-fixed"
    >
      {media.available ? (
        <div className="media">
          {art ? (
            <img className="art-img" src={art} alt="" />
          ) : (
            <div className="art">
              <Music size={24} />
            </div>
          )}
          <div className="media-meta">
            <div className="media-title">{media.title || 'UNKNOWN'}</div>
            <div className="media-artist">{media.artist || '—'}</div>
            <div className="media-album">{media.album || ''}</div>
          </div>
          <div className="media-controls">
            <button onClick={() => post('/api/media/previous')} aria-label="Previous">
              <SkipBack size={15} />
            </button>
            <button
              className="play"
              onClick={() => post('/api/media/play-pause')}
              aria-label="Play or pause"
            >
              {isPlaying ? <Pause size={17} /> : <Play size={17} />}
            </button>
            <button onClick={() => post('/api/media/next')} aria-label="Next">
              <SkipForward size={15} />
            </button>
          </div>
        </div>
      ) : (
        <div className="empty">
          <Music size={16} /> NO PLAYER
        </div>
      )}
    </Card>
  )
}
