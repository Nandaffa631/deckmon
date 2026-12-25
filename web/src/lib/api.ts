export async function getJSON<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: 'no-store' })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
  return (await res.json()) as T
}

export async function post(url: string): Promise<void> {
  // The header tells the server this came from our page, not another site.
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'X-DeckMon': '1' },
    signal: AbortSignal.timeout(6000),
  })
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`)
}
