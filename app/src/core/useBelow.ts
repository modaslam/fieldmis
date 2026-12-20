import { useEffect, useState } from 'react'

/** True while the window is narrower than `px` CSS pixels. */
export function useBelow(px: number): boolean {
  const query = `(max-width: ${px - 0.02}px)`
  const [below, setBelow] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const on = () => setBelow(m.matches)
    on()
    m.addEventListener('change', on)
    return () => m.removeEventListener('change', on)
  }, [query])
  return below
}
