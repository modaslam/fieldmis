import { useTranslation } from 'react-i18next'
import { useAccess } from './AccessContext'

// Shown only to users who reach more than one reporting place.
export default function PlacePicker() {
  const { t } = useTranslation()
  const { reporting, place, types, setPlaceId } = useAccess()
  if (reporting.length < 2) return null
  const label = (typeKey: string) => types.find((x) => x.key === typeKey)?.label ?? ''
  return (
    <label className="flex items-center gap-2 text-sm">
      <span className="sr-only">{t('layout.place')}</span>
      <select className="rounded border border-slate-300 p-2" value={place?.id ?? ''}
        onChange={(e) => setPlaceId(e.target.value)}>
        {reporting.map((p) => (
          <option key={p.id} value={p.id}>{label(p.type_key)} · {p.name}</option>
        ))}
      </select>
    </label>
  )
}
