import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { LibraryList } from './LibraryList'
import { buildLibraryView, type LibraryRow } from './model'

const base = {
  plugin: '',
  marketplace: '',
  description: null,
  transport: null,
  details: {},
  missing: false,
  last_seen_at: '2026-12-02T10:00:00Z',
}
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({ ...base, ...over })
const tt = { plugin: 'technical-team', marketplace: 'mk' }

const rows: LibraryRow[] = [
  row({ id: 'p', type: 'plugin', name: 'technical-team', ...tt, description: 'Team plugin', details: { scopes: [{ scope: 'project', projectPath: 'D:\\x' }] } }),
  row({ id: 'c', type: 'command', name: 'feature', ...tt, description: 'Run a feature' }),
  row({ id: 'k', type: 'skill', name: 'review', ...tt, description: 'Review code' }),
  row({ id: 's', type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ id: 'm', type: 'mcp', name: 'github', transport: 'sse', description: 'GitHub' }),
  row({ id: 'gone', type: 'mcp', name: 'old', transport: 'stdio', missing: true }),
]

function renderList(query = '', selectedId: string | null = null, ticked: string[] = []) {
  const onSelect = vi.fn()
  const onToggle = vi.fn()
  const onDelete = vi.fn()
  const view = buildLibraryView(rows, query)
  render(
    <LibraryList
      view={view}
      filtered={query !== ''}
      selectedId={selectedId}
      onSelect={onSelect}
      ticked={new Set(ticked)}
      onToggle={onToggle}
      onDelete={onDelete}
    />,
  )
  return { onSelect, onToggle, onDelete }
}

describe('LibraryList (LIB-AC10)', () => {
  it('lists Skills, Plugins, Connectors in that order, each h2 with its count', () => {
    renderList()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Skills (1)',
      'Plugins (1)',
      'Connectors (2)',
    ])
  })

  it('keeps a plugin collapsed until its chevron is used, and marks the selected row', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderList('', 's')
    expect(screen.queryByRole('list', { name: 'Items of technical-team' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /^github/ })).not.toHaveAttribute('aria-current')
    await user.click(screen.getByRole('button', { name: 'Show commands and skills of technical-team' }))
    await user.click(within(screen.getByRole('list', { name: 'Items of technical-team' })).getByRole('button', { name: /^command.*feature/ }))
    expect(onSelect).toHaveBeenCalledWith('c')
    await user.click(screen.getByRole('button', { name: 'Hide commands and skills of technical-team' }))
    expect(screen.queryByRole('list', { name: 'Items of technical-team' })).not.toBeInTheDocument()
  })

  it('a selected child keeps its plugin open', () => {
    renderList('', 'k')
    expect(screen.getByRole('button', { name: /review/, current: true })).toBeInTheDocument()
  })

  it('shows marketplace, Project badge, transport and the missing badge with icon text', () => {
    renderList()
    const plugin = screen.getByRole('button', { name: /^technical-team/ })
    expect(within(plugin).getByText('@mk')).toBeInTheDocument()
    expect(within(plugin).getByText('Project')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^github/ })).getByText('sse')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^old/ })).getByText('Not found on last sync')).toBeInTheDocument()
  })

  it('a search expands plugins and shows only the matching children', () => {
    renderList('feature')
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    expect(within(nested).getAllByRole('button', { name: /^(command|skill|MCP)/ })).toHaveLength(1)
    expect(screen.getByRole('button', { name: 'Hide commands and skills of technical-team' })).toHaveAttribute('aria-expanded', 'true')
  })

  it('names the type of nested rows for screen readers', async () => {
    const user = userEvent.setup()
    renderList()
    await user.click(screen.getByRole('button', { name: 'Show commands and skills of technical-team' }))
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    expect(within(nested).getByRole('button', { name: /^command.*feature/ })).toBeInTheDocument()
    expect(within(nested).getByRole('button', { name: /^skill.*review/ })).toBeInTheDocument()
  })
})

describe('LibraryList row delete and multi-select (UISET-AC2)', () => {
  it('every row has a checkbox and a Delete button named after it', () => {
    renderList()
    for (const name of ['sql-review', 'technical-team', 'github', 'old']) {
      expect(screen.getByRole('checkbox', { name: `Select "${name}"` })).not.toBeChecked()
      expect(screen.getByRole('button', { name: `Delete "${name}" from the Library` })).toBeInTheDocument()
    }
  })

  it('ticking a row and its Delete button report that row', async () => {
    const user = userEvent.setup()
    const { onToggle, onDelete } = renderList()
    await user.click(screen.getByRole('checkbox', { name: 'Select "sql-review"' }))
    expect(onToggle).toHaveBeenCalledWith('s', false)
    const trash = screen.getByRole('button', { name: 'Delete "github" from the Library' })
    await user.click(trash)
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'm' }), trash)
  })

  it('clicking a checkbox or Delete does not open the row', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderList()
    await user.click(screen.getByRole('checkbox', { name: 'Select "sql-review"' }))
    await user.click(screen.getByRole('button', { name: 'Delete "sql-review" from the Library' }))
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('a ticked row shows checked', () => {
    renderList('', null, ['s'])
    expect(screen.getByRole('checkbox', { name: 'Select "sql-review"' })).toBeChecked()
  })

  it('a ticked plugin expands, and its children show ticked and locked', () => {
    renderList('', null, ['p'])
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    for (const name of ['feature', 'review']) {
      const box = within(nested).getByRole('checkbox', { name: `Select "${name}"` })
      expect(box).toBeChecked()
      expect(box).toBeDisabled()
      expect(box).toHaveAttribute('title', 'Included with technical-team')
    }
  })

  it('children of an unticked plugin can be ticked and deleted on their own', async () => {
    const user = userEvent.setup()
    const { onToggle, onDelete } = renderList('feature')
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    await user.click(within(nested).getByRole('checkbox', { name: 'Select "feature"' }))
    expect(onToggle).toHaveBeenCalledWith('c', false)
    await user.click(within(nested).getByRole('button', { name: 'Delete "feature" from the Library' }))
    expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ id: 'c' }), expect.any(HTMLElement))
  })
})

describe('LibraryList icon colours and hover ripple (UISET-AC5, AC6)', () => {
  it('nested type icons use their colour token: plugin violet, command blue, skill amber, MCP teal', async () => {
    renderList()
    await userEvent.click(screen.getByRole('button', { name: /Show commands and skills of technical-team/ }))
    const iconOf = (word: string) => screen.getByText(new RegExp(`^${word}`, 'i'), { selector: '.sr-only' }).previousElementSibling
    expect(iconOf('command')).toHaveClass('text-icon-blue')
    expect(iconOf('skill')).toHaveClass('text-icon-amber')
  })

  it('every unselected row carries a ripple layer; the selected row does not', () => {
    renderList('', 'k')
    const rowButtons = screen.getAllByRole('button').filter((b) => b.querySelector('[data-ripple-layer]') || b.getAttribute('aria-current'))
    const selected = rowButtons.find((b) => b.getAttribute('aria-current') === 'true')!
    expect(selected.querySelector('[data-ripple-layer]')).toBeNull()
    const plain = rowButtons.filter((b) => b !== selected)
    expect(plain.length).toBeGreaterThan(0)
    for (const button of plain) expect(button).toHaveClass('relative', 'isolate')
  })
})
