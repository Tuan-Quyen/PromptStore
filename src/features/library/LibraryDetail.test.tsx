import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { removeItems } from './api'
import { LibraryDetail } from './LibraryDetail'
import type { LibraryRow } from './model'

vi.mock('./api', () => ({ list: vi.fn(), removeItems: vi.fn(), syncLibrary: vi.fn() }))
const removeMock = vi.mocked(removeItems)
const flag = globalThis as { __BRIDGE_ENABLED__?: boolean }
afterEach(() => {
  flag.__BRIDGE_ENABLED__ = true
})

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

const rows: LibraryRow[] = [
  row({
    id: 'p',
    type: 'plugin',
    name: 'technical-team',
    plugin: 'technical-team',
    marketplace: 'mk',
    description: 'Team <b>plugin</b>',
    details: {
      origin: 'D:\\team-plugins\\technical-team',
      source: 'extra_dir',
      version: '1.3.0',
      lastUpdated: 'not a date',
      scopes: [{ scope: 'project', projectPath: 'D:\\code\\AI\\VideoAIMaker' }],
    },
  }),
  row({
    id: 'syn',
    type: 'plugin',
    name: 'capcut-editor',
    plugin: 'capcut-editor',
    marketplace: 'My-Uploads',
    details: { origin: '~/.claude/plugins/synced', source: 'synced', version: '0001' },
  }),
  row({ id: 'c', type: 'command', name: 'feature', plugin: 'technical-team', marketplace: 'mk', description: 'Run a feature', details: { origin: 'D:\\team-plugins\\technical-team' } }),
  row({ id: 'k', type: 'skill', name: 'review', plugin: 'technical-team', marketplace: 'mk', details: { origin: 'D:\\team-plugins\\technical-team' } }),
  row({ id: 'm', type: 'mcp', name: 'github', transport: 'http', details: { origin: 'C:\\Users\\a\\.claude.json', source: 'project', projects: ['D:/code/app'] } }),
  row({ id: 'gone', type: 'plugin', name: 'old', plugin: 'old', marketplace: 'mk', missing: true, details: { origin: 'C:\\old' } }),
  row({ id: 'gone-c', type: 'command', name: 'a', plugin: 'old', marketplace: 'mk' }),
  row({ id: 'gone-s', type: 'skill', name: 'b', plugin: 'old', marketplace: 'mk' }),
  row({ id: 'odd', type: 'skill', name: 'odd', details: { scopes: 'nope', origin: 5, projects: 7 } }),
]

function renderDetail(selectedId: string | null, over: Partial<React.ComponentProps<typeof LibraryDetail>> = {}) {
  const onSelect = vi.fn()
  const onClear = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <LibraryDetail selectedId={selectedId} rows={rows} onSelect={onSelect} onClear={onClear} {...over} />
    </QueryClientProvider>,
  )
  return { onSelect, onClear }
}

describe('LibraryDetail', () => {
  it('asks to select an item when none is selected', () => {
    renderDetail(null)
    expect(screen.getByText('Select an item to see its details.')).toBeInTheDocument()
  })

  it('a plugin shows marketplace, version, scope with its project path, origin and children (LIB-AC12, AC30)', async () => {
    const user = userEvent.setup()
    const { onSelect } = renderDetail('p')
    const detail = screen.getByRole('article')
    expect(within(detail).getByRole('heading', { name: 'technical-team' })).toBeInTheDocument()
    expect(within(detail).getByText('mk')).toBeInTheDocument()
    expect(within(detail).getByText('1.3.0')).toBeInTheDocument()
    expect(within(detail).getByText('Project: D:\\code\\AI\\VideoAIMaker')).toBeInTheDocument()
    expect(within(detail).getByText('Extra plugin folder')).toBeInTheDocument()
    expect(within(detail).getByText('D:\\team-plugins\\technical-team')).toBeInTheDocument()
    // An unparseable date is shown as stored, not "Invalid Date".
    expect(within(detail).getByText('not a date')).toBeInTheDocument()
    expect(within(detail).queryByText('Reference')).not.toBeInTheDocument()
    await user.click(within(detail).getByRole('button', { name: /\/technical-team:feature/ }))
    expect(onSelect).toHaveBeenCalledWith('c')
  })

  it('F2: a synced plugin shows its source as "Synced from claude.ai"', () => {
    renderDetail('syn')
    const detail = screen.getByRole('article')
    expect(within(detail).getByText('Synced from claude.ai')).toBeInTheDocument()
    expect(within(detail).getByText('~/.claude/plugins/synced')).toBeInTheDocument()
  })

  it('disk text is plain text, never HTML (LIB-E12)', () => {
    renderDetail('p')
    expect(screen.getByText('Team <b>plugin</b>')).toBeInTheDocument()
    expect(document.querySelector('article b')).toBeNull()
  })

  it('a command and a plugin skill show the inserted text as Reference and where they were read from', () => {
    renderDetail('c')
    expect(screen.getByText('/technical-team:feature')).toBeInTheDocument()
    expect(screen.getByText('D:\\team-plugins\\technical-team')).toBeInTheDocument()
    expect(screen.getByText('Plugin technical-team')).toBeInTheDocument()
  })

  it('a plugin skill reads "Use the skill from the plugin"', () => {
    renderDetail('k')
    expect(screen.getByText('Use the "review" skill from the "technical-team" plugin.')).toBeInTheDocument()
    expect(screen.getByText('No description')).toBeInTheDocument()
  })

  it('a connector shows transport, source, projects and the no-secrets note (LIB-AC3)', () => {
    renderDetail('m')
    const detail = screen.getByRole('article')
    expect(within(detail).getByText('http')).toBeInTheDocument()
    expect(within(detail).getByText('~/.claude.json')).toBeInTheDocument()
    expect(within(detail).getByText('Project: D:/code/app')).toBeInTheDocument()
    expect(within(detail).getByText('Use the "github" MCP server.')).toBeInTheDocument()
    expect(within(detail).getByText('Only the name and transport are read. URLs, commands and secrets are never stored.')).toBeInTheDocument()
  })

  it('malformed stored details render nothing instead of crashing', () => {
    renderDetail('odd')
    expect(screen.getByRole('heading', { name: 'odd' })).toBeInTheDocument()
    expect(screen.queryByText('Read from')).not.toBeInTheDocument()
  })

  it('offers Delete from Library only for a missing item (UISET-AC2)', () => {
    renderDetail('p')
    expect(screen.queryByRole('button', { name: 'Delete from Library' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove from Library' })).not.toBeInTheDocument()
  })

  it('a missing plugin shows the warning and a Delete that counts its children', async () => {
    const user = userEvent.setup()
    renderDetail('gone')
    expect(screen.getByRole('alert')).toHaveTextContent('Not found on last sync')
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('The plugin takes 2 commands, skills and connectors with it.')
  })

  it('the hosted build shows Delete too, with the hosted copy (ADR-0009)', async () => {
    flag.__BRIDGE_ENABLED__ = false
    const user = userEvent.setup()
    renderDetail('gone')
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    expect(await screen.findByRole('alertdialog')).toHaveTextContent('it comes back only after a Sync from the local app')
  })

  it('a finished delete clears the open item', async () => {
    const user = userEvent.setup()
    removeMock.mockResolvedValue({ deleted: ['gone', 'gone-c', 'gone-s'], failed: [] })
    const { onClear } = renderDetail('gone')
    await user.click(screen.getByRole('button', { name: 'Delete from Library' }))
    await user.click(within(await screen.findByRole('alertdialog')).getByRole('button', { name: 'Delete from Library' }))
    await waitFor(() => expect(onClear).toHaveBeenCalledTimes(1))
    expect(removeMock).toHaveBeenCalledWith(['gone', 'gone-c', 'gone-s'], { gone: ['gone-c', 'gone-s'] })
  })

  it('an id the Library does not hold is "Item not found" with a way out', async () => {
    const user = userEvent.setup()
    const { onClear } = renderDetail('nope')
    expect(screen.getByRole('heading', { name: 'Item not found' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Clear selection' }))
    expect(onClear).toHaveBeenCalledTimes(1)
  })

  it('waits quietly while the Library loads', () => {
    renderDetail('p', { rows: undefined })
    expect(screen.queryByRole('heading', { name: 'Item not found' })).not.toBeInTheDocument()
  })
})
