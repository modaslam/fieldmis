import { useLayoutEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import Select from '../ui/Select'
import { useAccess } from './AccessContext'

// Shown only to users who reach more than one reporting place. When the level word and the
// name together do not fit the width left, the options read as the name alone; the browser
// ends the name in an ellipsis only if even that does not fit.
export default function PlacePicker() {
  const { t } = useTranslation()
  const { reporting, place, types, setPlaceId } = useAccess()
  const box = useRef<HTMLDivElement>(null)
  const [nameOnly, setNameOnly] = useState(false)
  const label = (typeKey: string) => types.find((x) => x.key === typeKey)?.label ?? ''
  const full = (p: { type_key: string; name: string }) => `${label(p.type_key)} · ${p.name}`
  const shown = place ? full(place) : ''

  useLayoutEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[data-select-text]')
    if (!el || !shown) return
    const measure = () => {
      const cs = getComputedStyle(el)
      const ctx = document.createElement('canvas').getContext('2d')
      if (!ctx) return
      ctx.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`
      const room = el.clientWidth
      setNameOnly(ctx.measureText(shown).width > room)
    }
    measure()
    const ro = new ResizeObserver(measure)
    ro.observe(el)
    return () => ro.disconnect()
  }, [shown])

  if (reporting.length < 2) return null
  return (
    <div ref={box}>
      <Select label={t('layout.place')} hideLabel inline={{ text: nameOnly && place ? place.name : shown }} value={place?.id ?? ''}
        onChange={(e) => setPlaceId(e.target.value)}>
        {reporting.map((p) => (
          <option key={p.id} value={p.id}>{nameOnly ? p.name : full(p)}</option>
        ))}
      </Select>
    </div>
  )
}
