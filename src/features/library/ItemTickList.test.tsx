import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { ItemTickList, type TickEntry } from './ItemTickList'

const entry = (over: Partial<TickEntry> & Pick<TickEntry, 'key' | 'type' | 'name'>): TickEntry => ({
  plugin: '',
  detail: null,
  ...over,
})

const ENTRIES: TickEntry[] = [
  entry({ key: 'c', type: 'command', plugin: 'acme', name: 'ship', detail: 'Ship it', status: 'New' }),
  entry({ key: 's', type: 'skill', plugin: 'acme', name: 'lint', status: 'Unchanged', disabled: true }),
  entry({ key: 'free', type: 'skill', name: 'pdf', detail: 'Read PDFs', status: 'Update' }),
  entry({ key: 'm', type: 'mcp', name: 'github', detail: 'http', status: 'New' }),
]

function renderList(over: Partial<React.ComponentProps<typeof ItemTickList>> = {}) {
  const onToggle = vi.fn()
  render(<ItemTickList entries={ENTRIES} selected={new Set()} onToggle={onToggle} {...over} />)
  return { onToggle }
}

describe('ItemTickList', () => {
  it('groups a plugin under ONE tick with its type-labelled items, then loose Skills and Connectors', () => {
    renderList()
    expect(screen.getByRole('checkbox', { name: 'acme' })).toBeInTheDocument()
    expect(screen.getByText('acme (2)')).toBeInTheDocument()
    for (const name of ['Command ship', 'Skill lint', 'Skill pdf', 'Connector github']) expect(screen.getByRole('checkbox', { name })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Skills' })).getByText('pdf')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Connectors' })).getByText('github')).toBeInTheDocument()
    expect(screen.getByText('Update')).toBeInTheDocument()
  })

  it('the plugin tick toggles every tickable item of the plugin and skips the disabled one', async () => {
    const { onToggle } = renderList()
    await userEvent.click(screen.getByRole('checkbox', { name: 'acme' }))
    expect(onToggle).toHaveBeenCalledWith(['c'], true)
  })

  it('a disabled item cannot be ticked; a free one reports its key', async () => {
    const { onToggle } = renderList()
    expect(screen.getByRole('checkbox', { name: 'Skill lint' })).toBeDisabled()
    await userEvent.click(screen.getByRole('checkbox', { name: 'Skill pdf' }))
    expect(onToggle).toHaveBeenCalledWith(['free'], true)
  })

  it('shows ticks from `selected`, a half-ticked plugin as mixed, and disables everything while busy', () => {
    const { onToggle } = renderList({ selected: new Set(['c', 'free']), disabled: true })
    expect(screen.getByRole('checkbox', { name: 'Command ship' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Skill pdf' })).toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Connector github' })).not.toBeChecked()
    expect(screen.getByRole('checkbox', { name: 'Command ship' })).toBeDisabled()
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('a present item is an unchecked, disabled box with an "Already in your list" icon; a plain disabled one has none', () => {
    const { onToggle } = renderList({
      entries: [
        entry({ key: 'p', type: 'skill', name: 'here', disabled: true, present: true }),
        entry({ key: 'd', type: 'skill', name: 'locked', disabled: true }),
      ],
    })
    const here = screen.getByRole('checkbox', { name: 'Skill here' })
    expect(here).not.toBeChecked()
    expect(here).toBeDisabled()
    expect(screen.getAllByTitle('Already in your list')).toHaveLength(1)
    expect(screen.getByText('Already in your list')).toHaveClass('sr-only')
    expect(screen.getByRole('checkbox', { name: 'Skill locked' })).not.toBeChecked()
    expect(onToggle).not.toHaveBeenCalled()
  })

  it('a ticked box and a ticked or mixed group box are green; an unticked one is not', () => {
    renderList({ selected: new Set(['c', 'free']) })
    expect(screen.getByRole('checkbox', { name: 'Command ship' }).className).toMatch(/data-\[state=checked\]:bg-emerald/)
    expect(screen.getByRole('checkbox', { name: 'acme' }).className).toMatch(/data-\[state=checked\]:bg-emerald/)
    expect(screen.getByRole('checkbox', { name: 'Connector github' })).not.toBeChecked()
  })

  it('a group shows "All in your list" and an unchecked, disabled box only when every item is present', () => {
    const all = [
      entry({ key: 'a', type: 'skill', plugin: 'acme', name: 'one', disabled: true, present: true }),
      entry({ key: 'b', type: 'skill', plugin: 'acme', name: 'two', disabled: true, present: true }),
    ]
    const { unmount } = render(<ItemTickList entries={all} selected={new Set()} onToggle={vi.fn()} />)
    const group = screen.getByRole('checkbox', { name: 'acme' })
    expect(group).not.toBeChecked()
    expect(group).toBeDisabled()
    expect(screen.getByTitle('All in your list')).toBeInTheDocument()
    unmount()
    const mixed = [all[0], entry({ key: 'c', type: 'skill', plugin: 'acme', name: 'three' })]
    render(<ItemTickList entries={mixed} selected={new Set(['c'])} onToggle={vi.fn()} />)
    expect(screen.getByRole('checkbox', { name: 'acme' })).toBeChecked()
    expect(screen.queryByTitle('All in your list')).not.toBeInTheDocument()
  })

  it('lists invalid rows with their reason and no tick', () => {
    renderList({ entries: [], invalid: [{ name: 'notes.txt', reason: 'Only .md files' }] })
    const section = screen.getByRole('region', { name: 'Not added' })
    expect(within(section).getByText('notes.txt')).toBeInTheDocument()
    expect(within(section).getByText('Only .md files')).toBeInTheDocument()
    expect(within(section).queryByRole('checkbox')).not.toBeInTheDocument()
  })
})
