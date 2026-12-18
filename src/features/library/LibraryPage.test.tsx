import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { LibraryScan } from '@shared/library'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { emptyScan } from './fakeScan'
import { LibraryPage } from './LibraryPage'

// Patched at the bridge boundary only (`scanLibrary`). Supabase must never be asked (LLOCAL-AC4). Hooks, model and UI are real.
vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
const supabase = vi.hoisted(() => ({ from: vi.fn(), rpc: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase }))

const scanMock = vi.mocked(scanLibrary)

const SCAN: LibraryScan = {
  ...emptyScan(),
  skills: [
    { name: 'pdf', description: 'Read PDFs' },
    { name: 'sql-review', description: null },
  ],
  plugins: [
    {
      name: 'technical-team',
      marketplace: 'market',
      description: 'A team of agents',
      disabled: false,
      commands: [{ name: 'feature', description: 'Run a feature', argument_hint: '[idea]' }],
      skills: [{ name: 'review', description: 'Review code' }],
      mcpServers: [{ name: 'playwright' }],
    },
    { name: 'old-tools', marketplace: 'market', description: null, disabled: true, commands: [], skills: [{ name: 'legacy', description: null }], mcpServers: [] },
  ],
  mcpServers: [{ name: 'github' }],
  claudeAiConnectors: [{ name: 'claude.ai Google Drive' }],
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{`${pathname}${search}`}</output>
}

function renderPage(url = '/library') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <main id="main-content">
          <LibraryPage />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

const where = () => screen.getByTestId('where').textContent
const heading = (name: string | RegExp) => screen.findByRole('heading', { level: 2, name })
const pane = () => screen.getByTestId('library-detail-pane')

beforeEach(() => {
  scanMock.mockReset()
  supabase.from.mockReset()
  supabase.rpc.mockReset()
  scanMock.mockResolvedValue(SCAN)
})

describe('acceptance (LLOCAL-AC4)', () => {
  it('lists the bridge scan grouped as Skill, Plugin, MCP with Scan again; no Supabase call', async () => {
    const user = userEvent.setup()
    renderPage()
    expect(await heading('Skills (2)')).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Plugins (2)' })).toBeInTheDocument()
    // The user MCP and the plugin's one are both MCP servers.
    expect(screen.getByRole('heading', { level: 2, name: 'MCP servers (2)' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'claude.ai, seen before (1)' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /pdf/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /github/ })).toBeInTheDocument()
    expect(screen.getByText('claude.ai Google Drive')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Add item|Import|Delete/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument()

    scanMock.mockResolvedValue({ ...SCAN, skills: [...SCAN.skills, { name: 'new-skill', description: null }] })
    await user.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(await heading('Skills (3)')).toBeInTheDocument()
    expect(scanMock).toHaveBeenCalledTimes(2)
    expect(await screen.findByText('Scanned again. 8 items found.')).toBeInTheDocument()
    expect(supabase.from).not.toHaveBeenCalled()
    expect(supabase.rpc).not.toHaveBeenCalled()
  })
})

describe('the mirror list (ST3, ST4)', () => {
  it('shows a skeleton and "Scanning…" during the first scan', async () => {
    scanMock.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(await screen.findByLabelText('Loading the Library')).toHaveAttribute('aria-busy', 'true')
    expect(screen.getByText('Scanning Claude on this machine…')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scanning…' })).toBeDisabled()
  })

  it('a plugin is collapsed; its disclosure shows its commands and skills; the connector is not selectable', async () => {
    const user = userEvent.setup()
    renderPage()
    await heading('Plugins (2)')
    expect(screen.queryByRole('button', { name: /\/technical-team:feature/ })).not.toBeInTheDocument()
    const toggle = screen.getByRole('button', { name: 'Show technical-team items' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    expect(screen.getByText('1 command · 1 skill')).toBeInTheDocument()
    await user.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('button', { name: /\/technical-team:feature/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^skill\s*review/ })).toBeInTheDocument()
    expect(screen.getByText('Turned off')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Google Drive/ })).not.toBeInTheDocument()
  })

  it('search matches names and descriptions, expands a plugin with a hit inside and shows only the matching children', async () => {
    const user = userEvent.setup()
    renderPage()
    await heading('Plugins (2)')
    await user.type(screen.getByRole('searchbox', { name: 'Search the Library' }), 'review')
    expect(screen.getByRole('button', { name: /sql-review/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /pdf/ })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: /^skill\s*review/ })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /\/technical-team:feature/ })).not.toBeInTheDocument()
    expect(screen.getByText('2 of 7 items match')).toBeInTheDocument()
    await user.clear(screen.getByRole('searchbox', { name: 'Search the Library' }))
    await user.type(screen.getByRole('searchbox', { name: 'Search the Library' }), 'zzz')
    expect(await screen.findByRole('heading', { name: 'No items match "zzz"' })).toBeInTheDocument()
  })

  it('type chips count the whole scan and keep one type', async () => {
    const user = userEvent.setup()
    renderPage()
    await heading('Plugins (2)')
    expect(screen.getByRole('radio', { name: /^Skills\s*2$/ })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: /^Plugins\s*2$/ })).toBeInTheDocument()
    await user.click(screen.getByRole('radio', { name: /^MCP servers/ }))
    expect(screen.getByRole('heading', { level: 2, name: 'MCP servers (2)' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Skills/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Plugins/ })).not.toBeInTheDocument()
  })
})

describe('the detail pane', () => {
  it('nothing selected asks to select an item', async () => {
    renderPage()
    await heading('Skills (2)')
    expect(within(pane()).getByText('Select an item to see the line a prompt uses.')).toBeInTheDocument()
  })

  it('a skill shows its line to copy and puts its key in ?item=', async () => {
    const user = userEvent.setup()
    renderPage()
    await heading('Skills (2)')
    await user.click(screen.getByRole('button', { name: /pdf/ }))
    expect(where()).toBe('/library?item=skill%7C%7Cpdf')
    expect(within(pane()).getByRole('heading', { level: 2, name: 'pdf' })).toBeInTheDocument()
    expect(within(pane()).getByText('Skill · in your skills')).toBeInTheDocument()
    expect(within(pane()).getByText('Line a prompt uses')).toBeInTheDocument()
    expect(within(pane()).getByText('Use the "pdf" skill.')).toBeInTheDocument()
    expect(within(pane()).getByRole('button', { name: 'Copy "pdf"' })).toBeInTheDocument()
  })

  it('a plugin command shows its line and argument hint; the plugin field links to the plugin', async () => {
    const user = userEvent.setup()
    renderPage('/library?item=command%7Ctechnical-team%7Cfeature')
    expect(await within(pane()).findByRole('heading', { level: 2, name: 'feature' })).toBeInTheDocument()
    expect(within(pane()).getByText('Command · from plugin technical-team')).toBeInTheDocument()
    expect(within(pane()).getByText('/technical-team:feature')).toBeInTheDocument()
    expect(within(pane()).getByText('[idea]')).toBeInTheDocument()
    await user.click(within(pane()).getByRole('button', { name: 'technical-team' }))
    expect(where()).toBe('/library?item=plugin%7C%7Ctechnical-team')
  })

  it('a plugin has no line of its own and says so; a turned-off plugin says that', async () => {
    renderPage('/library?item=plugin%7C%7Cold-tools')
    expect(await within(pane()).findByRole('heading', { level: 2, name: 'old-tools' })).toBeInTheDocument()
    expect(within(pane()).getByText('Turned off in your Claude settings')).toBeInTheDocument()
    expect(within(pane()).getByText('A plugin has no line of its own. Use one of its commands or skills.')).toBeInTheDocument()
    expect(within(pane()).queryByText('Line a prompt uses')).not.toBeInTheDocument()
    expect(within(pane()).getByRole('button', { name: 'legacy' })).toBeInTheDocument()
  })

  it('an MCP server shows its name only and the line', async () => {
    renderPage('/library?item=mcp%7C%7Cgithub')
    expect(await within(pane()).findByRole('heading', { level: 2, name: 'github' })).toBeInTheDocument()
    expect(within(pane()).getByText('MCP server')).toBeInTheDocument()
    expect(within(pane()).getByText("PromptStore reads only the name. The server's command, address and keys are never read.")).toBeInTheDocument()
    expect(within(pane()).getByText('Use the "github" MCP server.')).toBeInTheDocument()
  })

  it('an item that is not in the scan says so and can be cleared; an old uuid just asks to select', async () => {
    const user = userEvent.setup()
    renderPage('/library?item=skill%7C%7Cgone')
    expect(await within(pane()).findByText('No longer installed')).toBeInTheDocument()
    expect(within(pane()).getByText("This item wasn't found in the last scan.")).toBeInTheDocument()
    await user.click(within(pane()).getByRole('button', { name: 'Clear selection' }))
    expect(where()).toBe('/library')
  })

  it('an old uuid in ?item= is a plain "Select an item" state', async () => {
    renderPage('/library?item=3f2b6a1e-0000-4000-8000-000000000001')
    await heading('Skills (2)')
    expect(within(pane()).getByText('Select an item to see the line a prompt uses.')).toBeInTheDocument()
  })
})

describe('states (ST1, ST5-ST9)', () => {
  it('ST1 nothing installed', async () => {
    scanMock.mockResolvedValue(emptyScan())
    renderPage()
    expect(await screen.findByRole('heading', { name: 'Nothing installed for your user' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Scan again' })).toBeEnabled()
  })

  it('ST5 and ST6 partly unreadable and truncated: one warning with a line per source, the list stays', async () => {
    scanMock.mockResolvedValue({
      ...SCAN,
      skipped: [
        { source: 'installed_plugins', reason: 'unreadable' },
        { source: 'claude_json', reason: 'too_large' },
      ],
      truncated: true,
    })
    renderPage()
    expect(await screen.findByText('Some of your Claude setup couldn\'t be read')).toBeInTheDocument()
    expect(screen.getByText('Installed plugins: couldn\'t be read. Items from it may be missing below.')).toBeInTheDocument()
    expect(screen.getByText('MCP servers: file too large. Items from it may be missing below.')).toBeInTheDocument()
    expect(screen.getByText(/Not everything is listed/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /pdf/ })).toBeInTheDocument()
  })

  it.each([
    ['not_configured', 'Bridge not connected'],
    ['unreachable', "Can't reach the bridge"],
    ['internal_error', "Couldn't scan Claude"],
  ])('ST7 %s: a destructive alert with Scan again', async (code, title) => {
    scanMock.mockRejectedValue(new BridgeError(code, 500, 'x'))
    renderPage()
    // 'unreachable' is retried once after a second (as the health check is).
    expect(await screen.findByText(title, {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { level: 2, name: /^Skills/ })).not.toBeInTheDocument()
  })

  it('ST7 a failed rescan keeps the last list under the alert', async () => {
    const user = userEvent.setup()
    renderPage()
    await heading('Skills (2)')
    scanMock.mockRejectedValue(new BridgeError('unreachable', 0, 'x'))
    await user.click(screen.getByRole('button', { name: 'Scan again' }))
    expect(await screen.findByText("Can't reach the bridge", {}, { timeout: 3000 })).toBeInTheDocument()
    expect(screen.getByRole('heading', { level: 2, name: 'Skills (2)' })).toBeInTheDocument()
  })

  it('ST8 no Claude folder', async () => {
    scanMock.mockRejectedValue(new BridgeError('claude_dir_not_found', 404, 'x'))
    renderPage()
    expect(await screen.findByRole('heading', { name: "Claude Code isn't set up for your user" })).toBeInTheDocument()
  })

  it.each([
    ['unauthorized', 'The bridge rejected the token. Reconnect it in Settings.'],
    ['forbidden', "The bridge doesn't accept this page's address."],
  ])('ST9 %s: the bridge reason, no list', async (code, reason) => {
    scanMock.mockRejectedValue(new BridgeError(code, 401, 'x'))
    renderPage()
    expect(await screen.findByText(reason)).toBeInTheDocument()
    await waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: /^Skills/ })).not.toBeInTheDocument())
  })
})
