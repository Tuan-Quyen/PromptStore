import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { LibraryDetail } from './LibraryDetail'
import type { LibraryRow } from './model'

const base = { plugin: '', description: null, transport: null }
const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({ ...base, ...over })

const rows: LibraryRow[] = [
  row({ id: 'c', type: 'command', name: 'feature', plugin: 'technical-team', description: 'Run <b>a</b> feature' }),
  row({ id: 'k', type: 'skill', name: 'review', plugin: 'technical-team' }),
  row({ id: 's', type: 'skill', name: 'sql-review', description: 'Review SQL' }),
  row({ id: 'm', type: 'mcp', name: 'github', transport: 'http', description: 'GitHub' }),
]

function renderDetail(selectedId: string | null, over: Partial<React.ComponentProps<typeof LibraryDetail>> = {}) {
  const onClear = vi.fn()
  render(<LibraryDetail selectedId={selectedId} rows={rows} onClear={onClear} {...over} />)
  return { onClear }
}

describe('LibraryDetail (LMAN-AC24)', () => {
  it('asks to select an item when none is selected', () => {
    renderDetail(null)
    expect(screen.getByText('Select an item to see its details.')).toBeInTheDocument()
  })

  it('a command shows name, type, plugin, description and Reference text, and nothing else', () => {
    renderDetail('c')
    const detail = screen.getByRole('article')
    expect(within(detail).getByRole('heading', { name: 'feature' })).toBeInTheDocument()
    expect(within(detail).getByText('Command')).toBeInTheDocument()
    expect(within(detail).getByText('Plugin')).toBeInTheDocument()
    expect(within(detail).getByText('technical-team')).toBeInTheDocument()
    expect(within(detail).getByText('Reference')).toBeInTheDocument()
    expect(within(detail).getByText('/technical-team:feature')).toBeInTheDocument()
    for (const gone of ['Source', 'Read from', 'Last updated', 'Scopes', 'Projects', 'Marketplace', 'Version']) {
      expect(within(detail).queryByText(gone)).not.toBeInTheDocument()
    }
  })

  it('a row without a plugin has no Plugin field', () => {
    renderDetail('s')
    const detail = screen.getByRole('article')
    expect(within(detail).queryByText('Plugin')).not.toBeInTheDocument()
    expect(within(detail).getByText('Use the "sql-review" skill.')).toBeInTheDocument()
  })

  it('description is plain text, never HTML', () => {
    renderDetail('c')
    expect(screen.getByText('Run <b>a</b> feature')).toBeInTheDocument()
    expect(document.querySelector('article b')).toBeNull()
  })

  it('a plugin skill reads "Use the skill from the plugin" and shows No description', () => {
    renderDetail('k')
    expect(screen.getByText('Use the "review" skill from the "technical-team" plugin.')).toBeInTheDocument()
    expect(screen.getByText('No description')).toBeInTheDocument()
  })

  it('a connector shows transport, its reference and the no-secrets note', () => {
    renderDetail('m')
    const detail = screen.getByRole('article')
    expect(within(detail).getByText('http')).toBeInTheDocument()
    expect(within(detail).getByText('Use the "github" MCP server.')).toBeInTheDocument()
    expect(within(detail).getByText('Prompts use the name only. URLs, commands and secrets are never stored.')).toBeInTheDocument()
  })

  it('has no Not found alert and no Delete button', () => {
    renderDetail('m')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText(/not found on last sync/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /delete|remove/i })).not.toBeInTheDocument()
  })
})

describe('LibraryDetail states', () => {
  it('has no Edit button: an item changes by dropping it again (Add item)', () => {
    renderDetail('s')
    expect(screen.queryByRole('button', { name: 'Edit' })).not.toBeInTheDocument()
  })

  it('an id the Library does not hold is "Item not found" with a way out', async () => {
    const { onClear } = renderDetail('nope')
    expect(screen.getByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('waits quietly while the Library loads', () => {
    renderDetail('s', { rows: undefined })
    expect(screen.queryByRole('heading', { name: 'Item not found' })).not.toBeInTheDocument()
  })
})
