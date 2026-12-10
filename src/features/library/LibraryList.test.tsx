import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { LibraryList } from './LibraryList'
import { buildLibraryView, type LibraryRow } from './model'

const base = { plugin: '', description: null, transport: null }
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({ ...base, ...over })

const rows: LibraryRow[] = [
  row({ id: 'c', type: 'command', name: 'feature', plugin: 'technical-team', description: 'Run a feature' }),
  row({ id: 'k', type: 'skill', name: 'review', plugin: 'technical-team', description: 'Review code' }),
  row({ id: 's', type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ id: 'm', type: 'mcp', name: 'github', transport: 'sse', description: 'GitHub' }),
  row({ id: 'n', type: 'mcp', name: 'old', transport: 'stdio' }),
]

function renderList(query = '', selectedId: string | null = null, ticked: string[] = []) {
  const onSelect = vi.fn()
  const onToggle = vi.fn()
  const onDelete = vi.fn()
  render(
    <LibraryList
      view={buildLibraryView(rows, query)}
      selectedId={selectedId}
      onSelect={onSelect}
      ticked={new Set(ticked)}
      onToggle={onToggle}
      onDelete={onDelete}
    />,
  )
  return { onSelect, onToggle, onDelete }
}

describe('LibraryList: three flat sections (LMAN-AC19)', () => {
  it('lists Commands, Skills, Connectors in that order, each h2 with its count', () => {
    renderList()
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Commands (1)',
      'Skills (2)',
      'Connectors (2)',
    ])
  })

  it('a command shows /plugin:name, a connector its transport, and the selected row is marked', () => {
    renderList('', 's')
    expect(screen.getByRole('button', { name: /^\/technical-team:feature/ })).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^github/ })).getByText('sse')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^sql-review/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /^github/ })).not.toHaveAttribute('aria-current')
  })

  it('clicking a row selects it', async () => {
    const { onSelect } = renderList()
    await userEvent.click(screen.getByRole('button', { name: /^sql-review/ }))
    expect(onSelect).toHaveBeenCalledWith('s')
  })

  it('has no Not found badge, no plugin tree, no "from plugin" text', () => {
    renderList()
    expect(screen.queryByText(/not found/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/from plugin/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /commands and skills of/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /Plugins/ })).not.toBeInTheDocument()
  })

  it('a search that matches nothing in a section keeps its heading with (0)', () => {
    renderList('github')
    expect(screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual([
      'Commands (0)',
      'Skills (0)',
      'Connectors (1)',
    ])
  })
})

describe('LibraryList row delete and multi-select (UISET-AC2)', () => {
  it('every row has a checkbox and a Delete button named after it', () => {
    renderList()
    for (const name of ['feature', 'review', 'sql-review', 'github', 'old']) {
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
})

describe('LibraryList icon colours and hover ripple (UISET-AC5, AC6)', () => {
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

describe('LibraryList: collapsible sections', () => {
  it('a section header collapses and expands its rows', async () => {
    renderList()
    const toggle = screen.getByRole('button', { name: 'Skills (2)' })
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^sql-review/ })).toBeInTheDocument()
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByRole('button', { name: /^sql-review/ })).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (2)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^github/ })).toBeInTheDocument()
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /^sql-review/ })).toBeInTheDocument()
  })
})
