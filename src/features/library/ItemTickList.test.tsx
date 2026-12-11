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
  entry({ key: 'm', type: 'skill', name: 'github', detail: 'Git helper', status: 'New' }),
]

function renderList(over: Partial<React.ComponentProps<typeof ItemTickList>> = {}) {
  const onToggle = vi.fn()
  render(<ItemTickList entries={ENTRIES} selected={new Set()} onToggle={onToggle} {...over} />)
  return { onToggle }
}

describe('ItemTickList', () => {
  it('groups a plugin under ONE tick with its type-labelled items, then loose Skills', () => {
    renderList()
    expect(screen.getByRole('checkbox', { name: 'acme' })).toBeInTheDocument()
    expect(screen.getByText('acme (2)')).toBeInTheDocument()
    for (const name of ['Command ship', 'Skill lint', 'Skill pdf', 'Skill github']) expect(screen.getByRole('checkbox', { name })).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Skills' })).getByText('pdf')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Skills' })).getByText('github')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Connectors' })).not.toBeInTheDocument()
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
    expect(screen.getByRole('checkbox', { name: 'Skill github' })).not.toBeChecked()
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

  it('a ticked box and a ticked or mixed group box are green by icon colour only; an unticked one is not', () => {
    renderList({ selected: new Set(['c', 'free']) })
    for (const name of ['Command ship', 'acme']) {
      const cls = screen.getByRole('checkbox', { name }).className
      expect(cls).toMatch(/data-\[state=checked\]:text-emerald-700/)
      expect(cls).toMatch(/data-\[state=indeterminate\]:text-emerald-700/)
      expect(cls).not.toMatch(/bg-emerald|border-emerald|text-white/)
    }
    expect(screen.getByRole('checkbox', { name: 'Skill github' })).not.toBeChecked()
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

describe('ItemTickList: collapsible groups', () => {
  it('a plugin group and a type section collapse and expand; the group tick does not toggle collapse', async () => {
    const { onToggle } = renderList()
    const group = screen.getByRole('button', { name: 'acme (2)' })
    expect(group).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(screen.getByRole('checkbox', { name: 'acme' }))
    expect(onToggle).toHaveBeenCalledWith(['c'], true)
    expect(group).toHaveAttribute('aria-expanded', 'true')
    await userEvent.click(group)
    expect(group).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('checkbox', { name: 'Command ship' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'acme' })).toBeInTheDocument()
    await userEvent.click(group)
    expect(screen.getByRole('checkbox', { name: 'Command ship' })).toBeInTheDocument()

    const skills = screen.getByRole('button', { name: 'Skills' })
    await userEvent.click(skills)
    expect(screen.queryByRole('checkbox', { name: 'Skill pdf' })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox', { name: 'Skill github' })).not.toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Command ship' })).toBeInTheDocument()
  })
  it('shows origin and marks on loose rows, and once on a plugin header', () => {
    const entries = [
      entry({ key: 'a', type: 'command', plugin: 'acme', name: 'ship', origin: 'Local: app', originTitle: 'Local: ~/w/app', marks: ['disabled'] }),
      entry({ key: 'b', type: 'skill', plugin: 'acme', name: 'lint', origin: 'Local: app', originTitle: 'Local: ~/w/app', marks: ['disabled'] }),
      entry({ key: 'c', type: 'skill', name: 'linear', origin: 'Project: app', marks: ['disabled'] }),
      entry({ key: 'd', type: 'skill', name: 'gh', origin: 'User' }),
    ]
    renderList({ entries })
    expect(screen.getAllByText('Local: app')).toHaveLength(1)
    expect(screen.getByText('Local: app')).toHaveAttribute('title', 'Local: ~/w/app')
    expect(screen.getAllByText('disabled')).toHaveLength(2) // the group header and the loose row
    expect(screen.getByText('Project: app')).toBeInTheDocument()
    expect(screen.getByRole('checkbox', { name: 'Command ship' })).toBeEnabled()
  })

  it('summarises a long origin list: title intact, first two labels then "+N more", dedupes, full list in the tooltip', () => {
    const names = Array.from({ length: 15 }, (_, i) => `proj${i}`)
    const entries = [
      ...names.map((n, i) =>
        entry({ key: `k${i}`, type: 'skill', plugin: 'demo-studio', name: `s${i}`, origin: `Local: ${n}, Local: ${n}`, originTitle: `Local: ~/w/${n}` }),
      ),
      entry({ key: 'dup', type: 'skill', plugin: 'demo-studio', name: 'dup', origin: 'Local: proj0', originTitle: 'Local: ~/x/proj0' }),
      entry({ key: 'l', type: 'skill', name: 'loose', origin: 'User, Local: a, Local: b, Local: c', originTitle: 'User; ~/a; ~/b; ~/c' }),
    ]
    renderList({ entries })
    const title = screen.getByText('demo-studio (16)')
    expect(title).toHaveClass('whitespace-nowrap', 'shrink-0')
    const summary = screen.getByText('Local: proj0, Local: proj1 +13 more')
    expect(summary).toHaveClass('truncate')
    const tip = summary.getAttribute('title') ?? ''
    for (const n of names) expect(tip).toContain(`~/w/${n}`)
    expect(screen.getByText('User, Local: a +2 more')).toHaveAttribute('title', 'User; ~/a; ~/b; ~/c')
  })

  it('does not mark a plugin header disabled unless every item of it is', () => {
    const entries = [
      entry({ key: 'a', type: 'command', plugin: 'acme', name: 'ship', marks: ['disabled'] }),
      entry({ key: 'b', type: 'skill', plugin: 'acme', name: 'lint' }),
    ]
    renderList({ entries })
    expect(screen.queryByText('disabled')).not.toBeInTheDocument()
  })
})

describe('ItemTickList icons play on hover (VIVID-T2)', () => {
  it('the collapse chevrons and the "in your list" check carry icon-play-hover', () => {
    renderList({
      entries: [
        entry({ key: 'p', type: 'skill', plugin: 'acme', name: 'here', disabled: true, present: true }),
        entry({ key: 'q', type: 'skill', name: 'loose' }),
      ],
    })
    const chevrons = document.querySelectorAll('button[aria-expanded] svg.lucide')
    expect(chevrons.length).toBeGreaterThan(0)
    for (const svg of chevrons) expect(svg).toHaveClass('icon-play-hover')
    expect(screen.getByTitle('Already in your list').querySelector('svg')).toHaveClass('icon-play-hover')
  })
})
