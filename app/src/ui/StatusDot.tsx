export type StatusTone = 'accent' | 'amber' | 'red'

const toneClass: Record<StatusTone, string> = { accent: 'bg-accent', amber: 'bg-amber', red: 'bg-red' }

/** The 8px status dot. With a label the state is read out; without one the text beside it says it. */
export default function StatusDot({ tone, label }: { tone: StatusTone; label?: string }) {
  return (
    <>
      <span aria-hidden="true" className={`inline-block size-2 shrink-0 rounded-full ${toneClass[tone]}`} />
      {label && <span className="sr-only">{label}</span>}
    </>
  )
}
