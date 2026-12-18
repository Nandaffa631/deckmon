import {
  Cloud,
  CloudFog,
  CloudLightning,
  CloudRain,
  CloudSnow,
  CloudSun,
  Moon,
  Sun,
  Wifi,
  WifiOff,
} from 'lucide-react'
import type { Snapshot } from '../types'
import { clock, dateLine, uptime } from '../lib/format'

function WeatherIcon({ code, isDay }: { code: number; isDay: boolean }) {
  const Icon =
    code >= 95
      ? CloudLightning
      : code >= 71
        ? CloudSnow
        : code >= 51
          ? CloudRain
          : code >= 45
            ? CloudFog
            : code >= 3
              ? Cloud
              : code === 2
                ? CloudSun
                : isDay
                  ? Sun
                  : Moon
  return <Icon size={16} />
}

export function Header({
  stats,
  now,
  connected,
}: {
  stats: Snapshot
  now: Date
  connected: boolean
}) {
  const weather = stats.weather

  return (
    <header className="topbar">
      <div className="brand">
        <div className="brand-mark">▚</div>
        <div className="brand-copy">
          <div className="brand-name">DECKMON</div>
          <div className="brand-host">
            {stats.host.hostname} <span>·</span> {stats.host.distro}
          </div>
        </div>
      </div>

      <div className="clock">
        <span className="clock-time">{clock(now)}</span>
        <span className="clock-date">{dateLine(now)}</span>
      </div>

      <div className="top-right">
        {weather ? (
          <div className="weather">
            <WeatherIcon code={weather.code} isDay={weather.isDay} />
            <span className="weather-temp">{Math.round(weather.tempC)}°</span>
            <span className="weather-label">{weather.label}</span>
          </div>
        ) : null}

        <div
          className={`link ${connected ? 'ok' : 'bad'}`}
          aria-label={connected ? 'Link online' : 'Link lost, reconnecting'}
        >
          {connected ? <Wifi size={14} aria-hidden="true" /> : <WifiOff size={14} aria-hidden="true" />}
          <span>{connected ? 'LINK' : 'LOST'}</span>
        </div>

        <div className="uptime">UP {uptime(stats.host.uptime)}</div>
      </div>
    </header>
  )
}
