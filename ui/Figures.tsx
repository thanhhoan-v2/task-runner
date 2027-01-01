import { useEffect, useState } from 'react'

export const Cost = ({ usd }: { usd: number | null }) =>
  usd === null ? null : (
    <span className="num" title="Cost at API list prices. On a subscription this counts as usage, not a bill.">
      ${usd.toFixed(2)}
    </span>
  )

export function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  const seconds = Math.max(0, Math.floor((now - Date.parse(since)) / 1000))
  return (
    <span className="num live">
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')}
    </span>
  )
}
