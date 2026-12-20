import { useTranslation } from 'react-i18next'
import Select from '../ui/Select'
import { useAccess } from './AccessContext'

// Shown only to users who reach more than one reporting place.
export default function PlacePicker() {
  const { t } = useTranslation()
  const { reporting, place, types, setPlaceId } = useAccess()
  if (reporting.length < 2) return null
  const label = (typeKey: string) => types.find((x) => x.key === typeKey)?.label ?? ''
  return (
    <Select label={t('layout.place')} className="[&>label]:sr-only" value={place?.id ?? ''}
      onChange={(e) => setPlaceId(e.target.value)}>
      {reporting.map((p) => (
        <option key={p.id} value={p.id}>{label(p.type_key)} · {p.name}</option>
      ))}
    </Select>
  )
}
