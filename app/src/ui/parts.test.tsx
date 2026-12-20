// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { Camera } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import '../core/i18n'
import Button from './Button'
import Choice from './Choice'
import DayMark from './DayMark'
import Dialog from './Dialog'
import EmptyState from './EmptyState'
import Figure from './Figure'
import Icon from './Icon'
import IconButton from './IconButton'
import Notice from './Notice'
import NumberField from './NumberField'
import PageHeader from './PageHeader'
import Row from './Row'
import Section from './Section'
import SplitView from './SplitView'
import Select from './Select'
import StatusDot from './StatusDot'
import Tabs from './Tabs'
import TextArea from './TextArea'
import TextField from './TextField'
import TotalRow from './TotalRow'

afterEach(cleanup)

describe('Icon', () => {
  it('fixes the size at 20 and the stroke at 1.5, hidden from screen readers', () => {
    const { container } = render(<Icon icon={Camera} />)
    const svg = container.querySelector('svg')!
    expect(svg.getAttribute('width')).toBe('20')
    expect(svg.getAttribute('stroke-width')).toBe('1.5')
    expect(svg.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('Button', () => {
  it('is a plain button by default and does nothing when disabled', async () => {
    const onClick = vi.fn()
    render(<><Button onClick={onClick}>Send</Button><Button disabled onClick={onClick}>Off</Button></>)
    expect(screen.getByRole('button', { name: 'Send' }).getAttribute('type')).toBe('button')
    await userEvent.click(screen.getByRole('button', { name: 'Off' }))
    expect(onClick).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Send' }))
    expect(onClick).toHaveBeenCalledOnce()
  })
  it('IconButton takes its accessible name from the label', () => {
    render(<IconButton icon={Camera} label="Take a photo" />)
    expect(screen.getByRole('button', { name: 'Take a photo' })).toBeTruthy()
  })
})

describe('fields', () => {
  it('TextField wires its label and error to the input', () => {
    render(<TextField label="Name" value="" onChange={() => {}} error="Needed" />)
    const input = screen.getByLabelText('Name')
    expect(input.tagName).toBe('INPUT')
    expect(input.getAttribute('aria-invalid')).toBe('true')
    expect(screen.getByText('Needed').id).toBe(input.getAttribute('aria-describedby'))
  })
  it('TextField without an error is not marked invalid', () => {
    render(<TextField label="Name" value="" onChange={() => {}} />)
    expect(screen.getByLabelText('Name').getAttribute('aria-invalid')).toBeNull()
  })
  it('Select and TextArea wire their labels', () => {
    render(<>
      <Select label="Unit" value="kg" onChange={() => {}}><option value="kg">kg</option></Select>
      <TextArea label="Reason" value="" onChange={() => {}} />
    </>)
    expect(screen.getByLabelText('Unit').tagName).toBe('SELECT')
    expect(screen.getByLabelText('Reason').tagName).toBe('TEXTAREA')
  })
})

describe('NumberField', () => {
  function Controlled({ kind }: { kind?: 'int' | 'decimal' }) {
    const [v, setV] = useState('')
    return <NumberField label="Rice used" value={v} onChange={setV} kind={kind} unit="kg" expected />
  }
  it('keeps what was typed, a decimal comma included, as text', async () => {
    render(<Controlled />)
    const box = screen.getByLabelText('Rice used') as HTMLInputElement
    expect(box.type).toBe('text')
    expect(box.inputMode).toBe('decimal')
    await userEvent.type(box, '2,5')
    expect(box.value).toBe('2,5')
    await userEvent.clear(box)
    await userEvent.type(box, '2.5')
    expect(box.value).toBe('2.5')
  })
  it('asks for the number keypad for whole numbers and suggests Next', () => {
    render(<Controlled kind="int" />)
    const box = screen.getByLabelText('Rice used') as HTMLInputElement
    expect(box.inputMode).toBe('numeric')
    expect(box.getAttribute('enterkeyhint')).toBe('next')
  })
  it('marks an expected empty box, and stops marking it once filled', async () => {
    render(<Controlled />)
    const box = screen.getByLabelText('Rice used')
    expect(box.getAttribute('data-empty')).toBe('true')
    await userEvent.type(box, '4')
    expect(box.getAttribute('data-empty')).toBeNull()
  })
  it('shows the unit after the box', () => {
    render(<Controlled />)
    expect(screen.getByText('kg')).toBeTruthy()
  })
  it('moves to the next open box on Next (Enter), skipping locked ones, and lets go after the last', async () => {
    render(
      <>
        <NumberField label="A" value="" onChange={() => {}} />
        <NumberField label="B" value="" onChange={() => {}} disabled />
        <NumberField label="C" value="" onChange={() => {}} />
      </>,
    )
    screen.getByLabelText('A').focus()
    await userEvent.keyboard('{Enter}')
    expect(document.activeElement).toBe(screen.getByLabelText('C'))
    await userEvent.keyboard('{Enter}')
    expect(document.activeElement).not.toBe(screen.getByLabelText('C'))
  })
  it('can take its label from a row instead', () => {
    render(<Row name="Beans" inputId="beans" trailing={<NumberField id="beans" value="" onChange={() => {}} />} />)
    expect(screen.getByLabelText('Beans').tagName).toBe('INPUT')
  })
})

describe('Choice', () => {
  it('is a toggle button that reports its state', async () => {
    function C() {
      const [on, setOn] = useState(false)
      return <Choice label="Rice and beans" on={on} onChange={setOn} />
    }
    render(<C />)
    const b = screen.getByRole('button', { name: 'Rice and beans' })
    expect(b.getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(b)
    expect(b.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('Tabs', () => {
  function T() {
    const [v, setV] = useState('used')
    return (
      <Tabs label="Stock" value={v} onChange={setV} tabs={[{ id: 'used', label: 'Used' }, { id: 'received', label: 'Received' }]}>
        <p>panel {v}</p>
      </Tabs>
    )
  }
  it('marks the selected tab and labels the panel with it', () => {
    render(<T />)
    expect(screen.getByRole('tab', { name: 'Used' }).getAttribute('aria-selected')).toBe('true')
    expect(screen.getByRole('tabpanel', { name: 'Used' }).textContent).toBe('panel used')
  })
  it('moves with the arrow keys', async () => {
    render(<T />)
    screen.getByRole('tab', { name: 'Used' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    const received = screen.getByRole('tab', { name: 'Received' })
    expect(received.getAttribute('aria-selected')).toBe('true')
    expect(document.activeElement).toBe(received)
    await userEvent.keyboard('{ArrowRight}')
    expect(screen.getByRole('tab', { name: 'Used' }).getAttribute('aria-selected')).toBe('true')
  })
})

describe('Dialog', () => {
  function D({ onClose = () => {} }: { onClose?: () => void }) {
    const [open, setOpen] = useState(false)
    const close = () => { setOpen(false); onClose() }
    return (
      <>
        <Button onClick={() => setOpen(true)}>Edit</Button>
        <Dialog open={open} onClose={close} title="Why the change"
          actions={<><Button onClick={close}>Cancel</Button><Button variant="primary">Save</Button></>}>
          <TextArea label="Reason" value="" onChange={() => {}} />
        </Dialog>
      </>
    )
  }
  it('is a labelled modal dialog that takes the focus', async () => {
    render(<D />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog', { name: 'Why the change' })
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(dialog.contains(document.activeElement)).toBe(true)
  })
  it('keeps Tab and Shift+Tab inside', async () => {
    render(<D />)
    await userEvent.click(screen.getByRole('button', { name: 'Edit' }))
    const dialog = screen.getByRole('dialog')
    for (let i = 0; i < 8; i++) {
      await userEvent.tab()
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
    for (let i = 0; i < 8; i++) {
      await userEvent.tab({ shift: true })
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
  })
  it('closes on Escape and gives the focus back', async () => {
    const onClose = vi.fn()
    render(<D onClose={onClose} />)
    const opener = screen.getByRole('button', { name: 'Edit' })
    await userEvent.click(opener)
    await userEvent.keyboard('{Escape}')
    expect(onClose).toHaveBeenCalledOnce()
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(opener)
  })
})

describe('layout parts', () => {
  it('Section names its region with the title', () => {
    render(<Section title="Hill Top" note="3 of 4"><Row name="Year 1" /></Section>)
    expect(screen.getByRole('region', { name: 'Hill Top' })).toBeTruthy()
    expect(screen.getByText('3 of 4')).toBeTruthy()
  })
  it('a Row with onClick is one button', async () => {
    const onClick = vi.fn()
    render(<Row name="Rice" sub="kg" onClick={onClick} trailing="12" />)
    await userEvent.click(screen.getByRole('button', { name: /Rice/ }))
    expect(onClick).toHaveBeenCalledOnce()
  })
  it('a selected Row is marked as current and a tree Row is indented', () => {
    render(<><Row name="Hill Top" onClick={() => undefined} selected /><Row name="Year 1" onClick={() => undefined} indent={2} /></>)
    expect(screen.getByRole('button', { name: 'Hill Top' }).getAttribute('aria-current')).toBe('true')
    const year = screen.getByRole('button', { name: 'Year 1' })
    expect(year.getAttribute('aria-current')).toBeNull()
    expect(year.style.paddingLeft).toBe('32px')
  })
  it('SplitView shows the list, and the detail with a back control once something is chosen', async () => {
    const onBack = vi.fn()
    const { rerender } = render(<SplitView list={<p>the list</p>} selected={false} backLabel="Back" onBack={onBack} empty={<p>pick one</p>}><p>the detail</p></SplitView>)
    expect(screen.getByText('the list')).toBeTruthy()
    expect(screen.queryByText('the detail')).toBeNull()
    expect(screen.getByText('pick one')).toBeTruthy()
    rerender(<SplitView list={<p>the list</p>} selected title="Hill Top" subtitle="Level" backLabel="Back" onBack={onBack}><p>the detail</p></SplitView>)
    expect(screen.getByRole('heading', { name: 'Hill Top' })).toBeTruthy()
    expect(screen.getByText('the detail')).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(onBack).toHaveBeenCalledOnce()
  })
  it('Notice can be a done message in the accent, read out as an alert when asked', () => {
    render(<><Notice tone="accent">Saved</Notice><Notice tone="red" role="alert">Refused</Notice></>)
    expect(screen.getByRole('status').textContent).toContain('Saved')
    expect(screen.getByRole('alert').textContent).toContain('Refused')
  })
  it('TotalRow carries the double rule', () => {
    render(<TotalRow label="Total" figure="201" note="of 248" />)
    expect(screen.getByText('201')).toBeTruthy()
    expect(screen.getByTestId('total-row').className).toContain('border-double')
  })
  it('PageHeader puts the title in the top heading and wires the back control', async () => {
    const back = vi.fn()
    render(<PageHeader title="Invoices" subtitle="December" back={{ label: 'Back', onClick: back }} />)
    expect(screen.getByRole('heading', { level: 1, name: 'Invoices' })).toBeTruthy()
    await userEvent.click(screen.getByRole('button', { name: 'Back' }))
    expect(back).toHaveBeenCalledOnce()
  })
  it('Figure shows label, number and comparison', () => {
    render(<Figure label="Served today" value="201" compare="of 248 enrolled" />)
    expect(screen.getByRole('group', { name: 'Served today' }).textContent).toContain('201')
  })
  it('Notice is a status message with its action', async () => {
    const act = vi.fn()
    render(<Notice tone="amber" action={{ label: 'Send now', onClick: act }}>3 waiting to send</Notice>)
    expect(screen.getByRole('status').textContent).toContain('3 waiting to send')
    await userEvent.click(screen.getByRole('button', { name: 'Send now' }))
    expect(act).toHaveBeenCalledOnce()
  })
  it('StatusDot with a label is read out; without one it is hidden', () => {
    const { container } = render(<><StatusDot tone="red" label="Missing" /><StatusDot tone="accent" /></>)
    expect(screen.getByText('Missing')).toBeTruthy()
    expect(container.querySelectorAll('[aria-hidden="true"]').length).toBe(2)
  })
  it('DayMark is labelled, and a button when it can be tapped', async () => {
    const onClick = vi.fn()
    render(<><DayMark state="missing" label="Wednesday 16 December, missing" onClick={onClick} /><DayMark state="entered" today label="Thursday 17 December, entered" /></>)
    await userEvent.click(screen.getByRole('button', { name: 'Wednesday 16 December, missing' }))
    expect(onClick).toHaveBeenCalledOnce()
    expect(screen.getByRole('img', { name: 'Thursday 17 December, entered' })).toBeTruthy()
  })
  it('EmptyState says one sentence and offers one button', () => {
    render(<EmptyState action={{ label: 'Add an item', onClick: () => {} }}>No items yet</EmptyState>)
    expect(screen.getByText('No items yet')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Add an item' })).toBeTruthy()
  })
})
