import { useEffect, useState } from 'react'

export function useSeries(value: number | undefined, max = 48) {
  const [series, setSeries] = useState<number[]>([])

  useEffect(() => {
    if (value === undefined || Number.isNaN(value)) return
    setSeries((prev) => [...prev.slice(-(max - 1)), value])
  }, [value, max])

  return series
}
