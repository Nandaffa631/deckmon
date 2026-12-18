import { useAnimatedSeries } from '../hooks/useAnimatedSeries'

export function Sparkline({
  data,
  color,
  height = 28,
}: {
  data: number[]
  color: string
  height?: number
}) {
  const shown = useAnimatedSeries(data)
  const max = Math.max(1, ...shown)
  const n = shown.length
  const points =
    n > 0
      ? shown
          .map((v, i) => `${(i / Math.max(1, n - 1)) * 100},${100 - (v / max) * 100}`)
          .join(' ')
      : '0,100 100,100'
  const area = `0,100 ${points} 100,100`

  return (
    <svg
      className="spark"
      viewBox="0 0 100 100"
      preserveAspectRatio="none"
      style={{ height }}
      aria-hidden="true"
    >
      <polygon points={area} fill={color} opacity="0.1" />
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="1.5"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}
