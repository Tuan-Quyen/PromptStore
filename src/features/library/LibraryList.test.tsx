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

function renderList(query = '', selectedId: string | null = null) {
  const onSelect = vi.fn()
  const view = buildLibraryView(rows, query)
  render(<LibraryList view={view} filtered={query !== ''} selectedId={selectedId} onSelect={onSelect} />)
  return { onSelect }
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
    expect(screen.getByRole('button', { name: /sql-review/ })).toHaveAttribute('aria-current', 'true')
    expect(screen.getByRole('button', { name: /^github/ })).not.toHaveAttribute('aria-current')
    await user.click(screen.getByRole('button', { name: 'Show commands and skills of technical-team' }))
    await user.click(within(screen.getByRole('list', { name: 'Items of technical-team' })).getByRole('button', { name: /feature/ }))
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
    expect(within(screen.getByRole('button', { name: /github/ })).getByText('sse')).toBeInTheDocument()
    expect(within(screen.getByRole('button', { name: /^old/ })).getByText('Not found on last sync')).toBeInTheDocument()
  })

  it('a search expands plugins and shows only the matching children', () => {
    renderList('feature')
    const nested = screen.getByRole('list', { name: 'Items of technical-team' })
    expect(within(nested).getAllByRole('button')).toHaveLength(1)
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
