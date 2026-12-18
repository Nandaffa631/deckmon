import type { CSSProperties, ReactNode } from 'react'

export function Card({
  title,
  accent,
  right,
  children,
  className = '',
}: {
  title: string
  accent: string
  right?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={`card ${className}`} style={{ '--accent': accent } as CSSProperties}>
      <header className="card-head">
        <span className="card-title">{title}</span>
        {right ? <span className="card-right">{right}</span> : null}
      </header>
      <div className="card-body">{children}</div>
    </section>
  )
}
