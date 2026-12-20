import { useState, type ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Camera, ChevronLeft, ChevronRight, Download } from 'lucide-react'
import { formatNumber } from '../core/placeSettings'
import Button from './Button'
import Choice from './Choice'
import { chartTheme } from './chartTheme'
import DataTable from './DataTable'
import DayMark from './DayMark'
import DayNav from './DayNav'
import Dialog from './Dialog'
import EmptyState from './EmptyState'
import Figure, { FigureStrip } from './Figure'
import FootBar from './FootBar'
import IconButton from './IconButton'
import Notice from './Notice'
import NumberField from './NumberField'
import PageHeader from './PageHeader'
import PhotoButtons from './PhotoButtons'
import Row from './Row'
import Section from './Section'
import Select from './Select'
import SplitView from './SplitView'
import StatusDot from './StatusDot'
import Tabs from './Tabs'
import TextArea from './TextArea'
import TextField from './TextField'
import TotalRow from './TotalRow'

/** One state of a part, with its name above. */
function Sample({ state, children }: { state: string; children: ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="mb-2 text-13 text-ink-3">{state}</p>
      {children}
    </div>
  )
}

function States({ children }: { children: ReactNode }) {
  return <div className="flex flex-wrap items-start gap-x-6 gap-y-4 pt-4">{children}</div>
}

const noop = () => {}

/**
 * Every shared part in every state on one page (task T42). Reached at /gallery
 * in development builds and the end-to-end test build only; see main.tsx.
 */
export default function Gallery() {
  const { t, i18n } = useTranslation()
  const g = (k: string, o: Record<string, unknown> = {}) => t(`gallery.${k}`, o)
  const s = (k: string) => t(`gallery.state.${k}`)
  const n = (x: number) => formatNumber(x, i18n.language)
  const [rice, setRice] = useState('12,5')
  const [beans, setBeans] = useState('')
  const [menu, setMenu] = useState<Record<string, boolean>>({ dish1: true })
  const [tab, setTab] = useState('used')
  const [dialog, setDialog] = useState(false)

  const tableRows = [
    { item: g('rice'), qty: 25, unit: g('kg'), price: 31.25 },
    { item: g('beans'), qty: 10, unit: g('kg'), price: 18 },
    { item: g('oil'), qty: 5, unit: g('litre'), price: 11.5 },
  ]

  // The sample chart: five days, enrolment dashed, one missing day.
  const served = [201, 214, null, 198, 209]
  const enrolled = 248
  const W = 520, H = 180, L = 36, R = 12, T = 12, B = 28
  const lo = 180, hi = 260
  const x = (i: number) => L + (i * (W - L - R)) / (served.length - 1)
  const y = (v: number) => T + ((hi - v) * (H - T - B)) / (hi - lo)
  const days = ['14', '15', '16', '17', '18']
  const pts = served.map((v, i) => (v === null ? null : [x(i), y(v)] as const))

  return (
    <main className="mx-auto max-w-[1180px] px-4 pb-16 md:px-8">
      <PageHeader title={g('title')} subtitle={g('subtitle')} />

      <div className="grid gap-x-12 md:grid-cols-2">
        <Section title={g('part.buttons')}>
          <States>
            <Sample state={s('default')}><div className="flex flex-wrap gap-2">
              <Button variant="primary">{g('submit')}</Button>
              <Button>{g('edit')}</Button>
              <Button variant="quiet">{g('addLine')}</Button>
              <Button variant="danger">{g('reject')}</Button>
            </div></Sample>
            <Sample state={s('focus')}><div className="flex flex-wrap gap-2">
              <Button variant="primary" data-show="focus">{g('submit')}</Button>
              <Button data-show="focus">{g('edit')}</Button>
            </div></Sample>
            <Sample state={s('pressed')}><div className="flex flex-wrap gap-2">
              <Button variant="primary" data-show="pressed">{g('submit')}</Button>
              <Button data-show="pressed">{g('edit')}</Button>
              <Button variant="quiet" data-show="pressed">{g('addLine')}</Button>
              <Button variant="danger" data-show="pressed">{g('reject')}</Button>
            </div></Sample>
            <Sample state={s('disabled')}><div className="flex flex-wrap gap-2">
              <Button variant="primary" disabled>{g('submit')}</Button>
              <Button disabled>{g('edit')}</Button>
              <Button variant="quiet" disabled>{g('addLine')}</Button>
              <Button variant="danger" disabled>{g('reject')}</Button>
            </div></Sample>
            <Sample state={s('small')}><div className="flex flex-wrap gap-2">
              <Button size="small">{g('filter')}</Button>
              <Button size="small" variant="primary">{g('save')}</Button>
            </div></Sample>
          </States>
        </Section>

        <Section title={g('part.iconButtons')}>
          <States>
            <Sample state={s('default')}><div className="flex">
              <IconButton icon={ChevronLeft} label={g('previousDay')} />
              <IconButton icon={Camera} label={g('takePhoto')} />
              <IconButton icon={Download} label={g('download')} />
            </div></Sample>
            <Sample state={s('focus')}><IconButton icon={ChevronLeft} label={g('previousDay')} data-show="focus" /></Sample>
            <Sample state={s('pressed')}><IconButton icon={ChevronLeft} label={g('previousDay')} data-show="pressed" /></Sample>
            <Sample state={s('disabled')}><IconButton icon={ChevronRight} label={g('nextDay')} disabled /></Sample>
          </States>
        </Section>

        <Section title={g('part.fields')}>
          <div className="grid gap-4 pt-4 sm:grid-cols-2">
            <Sample state={s('default')}><TextField label={g('name')} defaultValue={g('nameValue')} hint={g('nameHint')} /></Sample>
            <Sample state={s('focus')}><TextField label={g('name')} defaultValue={g('nameValue')} data-show="focus" /></Sample>
            <Sample state={s('error')}><TextField label={g('name')} defaultValue="" error={g('nameError')} /></Sample>
            <Sample state={s('disabled')}><TextField label={g('name')} defaultValue={g('nameValue')} disabled /></Sample>
            <Sample state={s('default')}>
              <Select label={g('unit')} defaultValue="kg">
                <option value="kg">{g('kg')}</option><option value="l">{g('litre')}</option>
              </Select>
            </Sample>
            <Sample state={s('dense')}>
              <Select label={g('period')} dense defaultValue="this">
                <option value="this">{g('thisMonth')}</option><option value="last">{g('lastMonth')}</option>
              </Select>
            </Sample>
            <Sample state={s('default')}><TextArea label={g('reason')} defaultValue={g('reasonValue')} /></Sample>
            <Sample state={s('empty')}><TextArea label={g('reason')} defaultValue="" /></Sample>
          </div>
        </Section>

        <Section title={g('part.numbers')}>
          <States>
            <Sample state={s('filled')}><NumberField label={g('rice')} value={rice} onChange={setRice} unit={g('kg')} expected /></Sample>
            <Sample state={s('empty')}><NumberField label={g('beans')} value={beans} onChange={setBeans} unit={g('kg')} expected /></Sample>
            <Sample state={s('focus')}><NumberField label={g('oil')} value="4" onChange={noop} unit={g('litre')} data-show="focus" /></Sample>
            <Sample state={s('error')}><NumberField label={g('oil')} value="4..5" onChange={noop} unit={g('litre')} invalid /></Sample>
            <Sample state={s('disabled')}><NumberField label={g('oil')} value="3" onChange={noop} unit={g('litre')} disabled /></Sample>
            <Sample state={s('readOnly')}><NumberField label={g('oil')} value="3" onChange={noop} unit={g('litre')} readOnly /></Sample>
          </States>
        </Section>

        <Section title={g('part.choices')}>
          <States>
            <Sample state={`${s('on')}, ${s('default')}`}><div className="flex flex-wrap gap-2">
              {['dish1', 'dish2', 'dish3'].map((d) => (
                <Choice key={d} label={g(d)} on={Boolean(menu[d])} onChange={(on) => setMenu({ ...menu, [d]: on })} />
              ))}
            </div></Sample>
            <Sample state={s('focus')}><Choice label={g('dish2')} on={false} onChange={noop} data-show="focus" /></Sample>
            <Sample state={s('pressed')}><Choice label={g('dish2')} on={false} onChange={noop} data-show="pressed" /></Sample>
            <Sample state={s('disabled')}><Choice label={g('dish3')} on={false} onChange={noop} disabled /></Sample>
          </States>
        </Section>

        <Section title={g('part.rows')}>
          <div className="pt-2">
            <Section title={g('placeA')} note={g('entered', { n: 2, of: 3 })} level={3}>
              <Row name={g('group1')} note={g('of', { n: 42 })} inputId="g-row-1"
                trailing={<NumberField id="g-row-1" value="38" onChange={noop} kind="int" expected />} />
              <Row name={g('group2')} note={g('of', { n: 40 })} inputId="g-row-2"
                trailing={<NumberField id="g-row-2" value="" onChange={noop} kind="int" expected />} />
              <Row name={g('group3')} note={g('of', { n: 39 })} inputId="g-row-3"
                trailing={<NumberField id="g-row-3" value="35" onChange={noop} kind="int" expected />} />
              <TotalRow label={g('totalServed')} note={g('of', { n: 121 })} figure={n(73)} alignWithField />
            </Section>
            <div className="pt-6">
              <Row name={g('oil')} sub={g('lowLeft')} subTone="amber" trailing={`${n(3)} ${g('litre')}`} />
              <Row name={g('beans')} sub={g('negative')} subTone="red" trailing={<span className="text-red">{n(-2)} {g('kg')}</span>} />
              <Row name={g('rice')} sub={g('deliveredOn')} onClick={noop} trailing={`${n(25)} ${g('kg')}`} />
            </div>
            <div className="pt-6" role="list" aria-label={g('part.split')}>
              <div role="listitem"><Row name={g('placeA')} note={g('level')} onClick={noop} selected /></div>
              <div role="listitem"><Row name={g('group1')} note={g('level')} onClick={noop} indent={1} /></div>
              <div role="listitem"><Row name={g('group2')} note={g('level')} onClick={noop} indent={1} /></div>
            </div>
          </div>
        </Section>

        <Section title={g('part.split')}>
          <div className="pt-4">
            <SplitView selected backLabel={g('back')} onBack={noop} title={g('placeA')} subtitle={g('level')}
              list={<div role="list" aria-label={g('part.split')}>
                <div role="listitem"><Row name={g('placeA')} note={g('level')} onClick={noop} selected /></div>
                <div role="listitem"><Row name={g('group1')} note={g('level')} onClick={noop} /></div>
              </div>}>
              <p className="py-3 text-15 text-ink-2">{g('saved')}</p>
            </SplitView>
          </div>
        </Section>

        <Section title={g('part.tabs')}>
          <div className="pt-4">
            <Tabs label={g('stock')} value={tab} onChange={setTab}
              tabs={[{ id: 'used', label: g('used') }, { id: 'received', label: g('received') }]}>
              <p className="py-4 text-15 text-ink-2">{tab === 'used' ? g('usedPanel') : g('receivedPanel')}</p>
            </Tabs>
          </div>
        </Section>

        <Section title={g('part.dayNav')}>
          <States>
            <Sample state={s('default')}>
              <div className="w-80"><DayNav title={g('date')} day="2026-12-17" max="2026-12-18" onChange={noop}
                labels={{ previous: g('previousDay'), next: g('nextDay'), date: g('pickDate') }} /></div>
            </Sample>
            <Sample state={s('disabled')}>
              <div className="w-80"><DayNav title={g('date')} day="2026-12-18" max="2026-12-18" onChange={noop}
                labels={{ previous: g('previousDay'), next: g('nextDay'), date: g('pickDate') }} /></div>
            </Sample>
          </States>
        </Section>

        <Section title={g('part.foot')}>
          <div className="relative px-4 md:px-8">
            <FootBar figure={<><span className="text-22 font-semibold">{n(201)}</span><span className="text-ink-2"> {g('of', { n: n(248) })}</span></>}
              sub={g('notEntered')}>
              <Button variant="primary">{g('submitDay')}</Button>
            </FootBar>
          </div>
        </Section>

        <Section title={g('part.header')}>
          <PageHeader title={g('date')} subtitle={g('place')}
            actions={<><Select label={g('period')} dense defaultValue="this"><option value="this">{g('thisMonth')}</option></Select></>} />
          <PageHeader title={g('invoices')} back={{ label: g('back'), onClick: noop }}
            actions={<Button size="small" variant="primary">{g('addInvoice')}</Button>} />
        </Section>
      </div>

      {/* No Section rule here: the strip draws its own ink rule above, as under a PageHeader. */}
      <div className="pt-8">
        <h2 className="pb-3 text-16 font-semibold text-ink">{g('part.figures')}</h2>
        <div>
          <FigureStrip>
            <Figure large label={g('servedMonth')} value={n(4812)} compare={g('ofEnrolled', { n: n(5208) })} />
            <Figure label={g('daysEntered')} value={g('daysValue')} compare={g('oneMissing')} bad />
            <Figure label={g('average')} value={`${n(92)}%`} compare={g('averageCompare')} />
            <Figure label={g('itemsLow')} value={n(2)} compare={g('itemsLowCompare')} />
          </FigureStrip>
        </div>
      </div>

      <div className="grid gap-x-12 md:grid-cols-2">
        <Section title={g('part.notices')}>
          <div className="space-y-3 pt-4">
            <Notice tone="amber" action={{ label: g('sendNow'), onClick: noop }}>{g('waiting')}</Notice>
            <Notice tone="red" action={{ label: g('open'), onClick: noop }}>{g('missingDay')}</Notice>
            <Notice tone="amber">{g('waiting')}</Notice>
            <Notice tone="accent">{g('saved')}</Notice>
            <div className="flex flex-wrap gap-x-6 gap-y-2 pt-2 text-14 text-ink-2">
              <span className="flex items-center gap-2"><StatusDot tone="accent" />{g('dotSent')}</span>
              <span className="flex items-center gap-2"><StatusDot tone="amber" />{g('dotWaiting')}</span>
              <span className="flex items-center gap-2"><StatusDot tone="red" />{g('dotMissing')}</span>
            </div>
          </div>
        </Section>

        <Section title={g('part.days')}>
          <States>
            <Sample state={s('default')}><div className="flex gap-1">
              <DayMark state="entered" label={g('dayEntered')} onClick={noop} />
              <DayMark state="missing" label={g('dayMissing')} onClick={noop} />
              <DayMark state="entered" today label={g('dayToday')} onClick={noop} />
              <DayMark state="off" label={g('dayOff')} onClick={noop} />
            </div></Sample>
          </States>
          <div className="flex flex-wrap gap-x-5 gap-y-1 pt-3 text-13 text-ink-2">
            <span className="flex items-center gap-1"><DayMark state="entered" label={g('keyEntered')} />{g('keyEntered')}</span>
            <span className="flex items-center gap-1"><DayMark state="missing" label={g('keyMissing')} />{g('keyMissing')}</span>
            <span className="flex items-center gap-1"><DayMark state="off" label={g('keyOff')} />{g('keyOff')}</span>
            <span className="flex items-center gap-1"><DayMark state="entered" today label={g('keyToday')} />{g('keyToday')}</span>
          </div>
        </Section>

        <Section title={g('part.dialog')}>
          <div className="pt-4">
            <Button onClick={() => setDialog(true)}>{g('openDialog')}</Button>
            <Dialog open={dialog} onClose={() => setDialog(false)} title={g('dialogTitle')}
              actions={<><Button onClick={() => setDialog(false)}>{g('cancel')}</Button><Button variant="primary" onClick={() => setDialog(false)}>{g('save')}</Button></>}>
              <TextArea label={g('reason')} defaultValue="" />
            </Dialog>
          </div>
        </Section>

        <Section title={g('part.empty')}>
          <EmptyState action={{ label: g('addInvoice'), onClick: noop }}>{g('emptyText')}</EmptyState>
          <EmptyState>{g('emptyText')}</EmptyState>
        </Section>

        <Section title={g('part.table')}>
          <div className="pt-4">
            <DataTable testId="gallery-table" fileName="gallery" rows={tableRows} rowKey={(r) => r.item}
              columns={[
                { key: 'item', header: g('item'), kind: 'text', value: (r) => r.item },
                { key: 'qty', header: g('qty'), kind: 'number', right: true, value: (r) => r.qty, render: (r) => n(r.qty) },
                { key: 'unit', header: g('unit'), kind: 'text', unit: true, value: (r) => r.unit },
                { key: 'price', header: g('price'), kind: 'number', right: true, value: (r) => r.price, render: (r) => n(r.price) },
              ]} />
            <TotalRow label={g('total')} figure={n(60.75)} />
          </div>
        </Section>

        <Section title={g('part.photo')}>
          <div className="flex flex-wrap gap-2 pt-4">
            <PhotoButtons takeLabel={g('takePhoto')} chooseLabel={g('choosePhoto')} onPick={noop} onError={noop} />
          </div>
        </Section>
      </div>

      <Section title={g('part.chart')} note={g('scaleNote')}>
        <figure className="pt-4">
          <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={g('chartLabel')} className="w-full max-w-[720px]">
            {[180, 200, 220, 240, 260].map((v) => (
              <g key={v}>
                {v !== lo && <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} {...chartTheme.grid} />}
                <text x={L - 8} y={y(v) + 4} textAnchor="end" {...chartTheme.axisText}>{n(v)}</text>
              </g>
            ))}
            <line x1={L} x2={W - R} y1={y(lo)} y2={y(lo)} {...chartTheme.baseline} />
            <line x1={L} x2={W - R} y1={y(enrolled)} y2={y(enrolled)} {...chartTheme.comparison} />
            <polyline points={pts.slice(0, 2).map((p) => p!.join(',')).join(' ')} {...chartTheme.series} />
            <polyline points={pts.slice(3).map((p) => p!.join(',')).join(' ')} {...chartTheme.series} />
            {pts.map((p, i) => p && <circle key={i} cx={p[0]} cy={p[1]} {...chartTheme.seriesPoint} />)}
            <circle cx={x(2)} cy={y(lo) - 10} {...chartTheme.problemPoint} />
            <text x={x(2) + 9} y={y(lo) - 6} {...chartTheme.problemLabel}>{g('missing')}</text>
            {days.map((d, i) => <text key={d} x={x(i)} y={H - 8} textAnchor="middle" {...chartTheme.axisText}>{d}</text>)}
          </svg>
          <figcaption className="flex gap-5 pt-3 text-13 text-ink-2">
            <span><i className={`${chartTheme.legend.series} mr-1.5`} />{g('seriesServed')}</span>
            <span><i className={`${chartTheme.legend.comparison} mr-1.5`} />{g('seriesEnrolled')}</span>
          </figcaption>
        </figure>
      </Section>
    </main>
  )
}
