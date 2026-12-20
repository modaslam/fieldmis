import Notice from '../../ui/Notice'

export type Message = { kind: 'ok' | 'error'; text: string } | null

/** What the last change did: a quiet line for done, a red one (read out at once) for refused. */
export default function Feedback({ message }: { message: Message }) {
  if (!message) return null
  return (
    <div className="pb-3">
      <Notice tone={message.kind === 'error' ? 'red' : 'accent'} role={message.kind === 'error' ? 'alert' : 'status'}>{message.text}</Notice>
    </div>
  )
}
