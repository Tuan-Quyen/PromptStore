import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { ScanResponse } from '@shared/library'
import { BridgeError, scanLibrary } from '@/lib/bridge'
import { queryKeys } from '@/lib/queryKeys'
import { importItems } from './api'
import { ImportDialog } from './ImportDialog'
import type { LibraryRow } from './model'

vi.mock('@/lib/bridge', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/bridge')>()), scanLibrary: vi.fn() }))
vi.mock('./api', () => ({ list: vi.fn(), importItems: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))
const scanMock = vi.mocked(scanLibrary)
const importMock = vi.mocked(importItems)

type Scanned = ScanResponse['items'][number]
const item = (over: Partial<Scanned> & Pick<Scanned, 'type' | 'name'>): Scanned => ({
  plugin: '',
  description: null,
  argument_hint: null,
  origins: [{ scope: 'user', path: null, missing: false }],
  disabled: false,
  ...over,
})

const scan = (items: Scanned[], extra: Partial<ScanResponse> = {}): ScanResponse => ({
  items,
  skipped: [],
  truncated: false,
  ...extra,
})

const feature = item({ type: 'command', plugin: 'technical-team', name: 'feature', description: 'Build a feature' })
const review = item({ type: 'command', plugin: 'technical-team', name: 'review', description: 'Review a diff' })
const reviewSkill = item({ type: 'skill', plugin: 'technical-team', name: 'review' })
const pdf = item({ type: 'skill', name: 'pdf', description: 'Read PDFs', argument_hint: '<file>' })
const github = item({ type: 'skill', name: 'github', description: 'Git helper' })
const FULL = scan([feature, review, reviewSkill, pdf, github])

// A saved row has no origin or disabled flag (they are scan-only).
const saved = (s: Scanned, id: string): LibraryRow => ({
  id,
  type: s.type,
  plugin: s.plugin,
  name: s.name,
  description: s.description,
  argument_hint: s.argument_hint,
})

function renderDialog(rows: LibraryRow[] = [], open = true) {
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  // The page's loaded list: `useImportItems` checks the 500 cap against it.
  client.setQueryData(queryKeys.library, rows)
  const ui = (open: boolean, current = rows) => (
    <QueryClientProvider client={client}>
      <ImportDialog open={open} rows={current} onClose={onClose} />
    </QueryClientProvider>
  )
  const view = render(ui(open))
  return { onClose, rerender: (open: boolean, current?: LibraryRow[]) => view.rerender(ui(open, current)) }
}

const dialog = () => screen.findByRole('dialog', { name: 'Import from Claude' })
const tickBox = (name: string) => screen.getByRole('checkbox', { name })

beforeEach(() => {
  scanMock.mockReset()
  importMock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

describe('ImportDialog (LMAN-AC8, E6)', () => {
  it('does nothing while closed: no bridge call', () => {
    renderDialog([], false)
    expect(scanMock).not.toHaveBeenCalled()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('reads the user scope on open and shows "Reading ~/.claude…" with a Cancel that aborts and saves nothing', async () => {
    let signal: AbortSignal | undefined
    scanMock.mockImplementation((s) => {
      signal = s
      return new Promise(() => {})
    })
    const { onClose, rerender } = renderDialog()
    const d = await dialog()
    expect(within(d).getByText('Reading ~/.claude…')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    // The page closes the dialog on onClose; unmounting it aborts the scan.
    rerender(false)
    expect(signal?.aborted).toBe(true)
    expect(importMock).not.toHaveBeenCalled()
  })

  it('lists the items by name and description in Commands and Skills, plugin groups inside, none ticked, nothing saved', async () => {
    scanMock.mockResolvedValue(FULL)
    renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    // one group per plugin, then the items without a plugin under their type heading
    expect(within(d).getByText('Skills')).toBeInTheDocument()
    expect(within(d).queryByText('Commands')).not.toBeInTheDocument()
    expect(within(d).getByText('Build a feature')).toBeInTheDocument()
    expect(within(d).getByLabelText('Search items')).toBeInTheDocument()
    // plugin header per section; plugin-less items stand alone
    expect(within(d).getAllByRole('checkbox', { name: 'technical-team' })).toHaveLength(1)
    expect(within(d).getByText('technical-team (3)')).toBeInTheDocument()
    const names = within(d).getAllByRole('checkbox').map((b) => b.getAttribute('aria-label'))
    expect(new Set(names).size).toBe(names.length)
    for (const box of within(d).getAllByRole('checkbox')) expect(box).not.toBeChecked()
    expect(within(d).getByRole('button', { name: 'Import' })).toBeDisabled()
    expect(importMock).not.toHaveBeenCalled()
  })

  it('search narrows by name, description and plugin', async () => {
    scanMock.mockResolvedValue(FULL)
    renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.type(within(d).getByLabelText('Search items'), 'pdf')
    expect(within(d).getByText('Read PDFs')).toBeInTheDocument()
    expect(within(d).queryByText('Build a feature')).not.toBeInTheDocument()
    await userEvent.clear(within(d).getByLabelText('Search items'))
    await userEvent.type(within(d).getByLabelText('Search items'), 'zzz')
    expect(within(d).getByText('No items match')).toBeInTheDocument()
  })

  it('shows a short note for skipped sources and a truncated scan', async () => {
    scanMock.mockResolvedValue(scan([pdf], { skipped: [{ source: 'claude_settings', reason: 'unreadable' }], truncated: true }))
    renderDialog()
    const d = await dialog()
    expect(await within(d).findByText(/Some sources couldn't be read \(~\/\.claude\/settings\.json\)/)).toBeInTheDocument()
    expect(within(d).getByText(/Only the first 500 items are shown/)).toBeInTheDocument()
  })
})

describe('LNOMCP', () => {
  it('import lists no MCP section', async () => {
    scanMock.mockResolvedValue(scan([feature, pdf]))
    importMock.mockResolvedValue([])
    renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    expect(within(d).queryByText(/connector|mcp|claude\.ai/i)).not.toBeInTheDocument()
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    // a draft carries the schema's keys only: no transport
    expect(Object.keys(importMock.mock.calls[0][0][0]).sort()).toEqual(['argument_hint', 'description', 'name', 'plugin', 'type'])
  })
})

describe('ImportDialog import (LMAN-AC9, AC10, AC11, E3)', () => {
  it('imports exactly the ticked items, once, and reports n from the returned rows (AC9)', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockResolvedValue([saved(pdf, 'a'), saved(github, 'b')])
    const { onClose } = renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.click(tickBox('Skill github'))
    expect(within(d).getByText('2 selected')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1))
    expect(importMock).toHaveBeenCalledTimes(1)
    expect(importMock).toHaveBeenCalledWith([
      { type: 'skill', plugin: '', name: 'pdf', description: 'Read PDFs', argument_hint: '<file>' },
      { type: 'skill', plugin: '', name: 'github', description: 'Git helper', argument_hint: null },
    ])
    expect(toastMock.success).toHaveBeenCalledWith('Imported 2 items')
  })

  it('ONE tick per plugin selects its commands and skills; each can be unticked (AC10)', async () => {
    const extra = item({ type: 'skill', plugin: 'technical-team', name: 'tt-extra' })
    scanMock.mockResolvedValue(scan([feature, review, reviewSkill, extra, pdf]))
    importMock.mockResolvedValue([saved(feature, 'a')])
    renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    const header = within(d).getByRole('checkbox', { name: 'technical-team' })
    await userEvent.click(header)
    for (const name of ['Command feature', 'Command review', 'Skill review', 'Skill tt-extra']) expect(tickBox(name)).toBeChecked()
    expect(tickBox('Skill pdf')).not.toBeChecked()
    expect(within(d).getByText('4 selected')).toBeInTheDocument()
    await userEvent.click(tickBox('Skill review'))
    await userEvent.click(tickBox('Command review'))
    await userEvent.click(tickBox('Skill tt-extra'))
    expect(header).toHaveAttribute('aria-checked', 'mixed')
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    expect(importMock).toHaveBeenCalledWith([
      { type: 'command', plugin: 'technical-team', name: 'feature', description: 'Build a feature', argument_hint: null },
    ])
  })

  it('search keeps ticks of hidden items, and a header ticks only what is shown', async () => {
    scanMock.mockResolvedValue(FULL)
    renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.type(within(d).getByLabelText('Search items'), 'diff')
    await userEvent.click(within(d).getByRole('checkbox', { name: 'technical-team' }))
    expect(within(d).getByText('2 selected')).toBeInTheDocument()
  })

  it('an item already in the list says "Already in your list", cannot be ticked and is never sent (AC11)', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockResolvedValue([saved(github, 'b')])
    renderDialog([saved(pdf, 'p')])
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    expect(within(d).getByText('Already in your list')).toBeInTheDocument()
    expect(tickBox('Skill pdf')).toBeDisabled()
    await userEvent.click(tickBox('Skill github'))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    expect(importMock.mock.calls[0][0].map((d) => d.name)).toEqual(['github'])
  })

  it('an item already in the list shows an unchecked, disabled box with an icon, is not counted as selected and is never re-sent', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockResolvedValue([saved(github, 'b')])
    renderDialog([saved(pdf, 'p')])
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    expect(tickBox('Skill pdf')).not.toBeChecked()
    expect(tickBox('Skill pdf')).toBeDisabled()
    expect(within(d).getByTitle('Already in your list')).toBeInTheDocument()
    expect(within(d).getByText('0 selected')).toBeInTheDocument()
    await userEvent.click(tickBox('Skill github'))
    expect(within(d).getByText('1 selected')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    expect(importMock.mock.calls[0][0].map((x) => x.name)).toEqual(['github'])
  })

  it('a ticked item that becomes present while the dialog is open is neither counted nor sent', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockResolvedValue([saved(github, 'b')])
    const { rerender } = renderDialog([])
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.click(tickBox('Skill github'))
    expect(within(d).getByText('2 selected')).toBeInTheDocument()
    rerender(true, [saved(pdf, 'p')])
    expect(within(d).getByText('1 selected')).toBeInTheDocument()
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    expect(importMock.mock.calls[0][0].map((x) => x.name)).toEqual(['github'])
  })

  it('a plugin whose items are all already in the list shows an unchecked, disabled group box with an "All in your list" icon', async () => {
    scanMock.mockResolvedValue(FULL)
    renderDialog([saved(feature, 'f'), saved(review, 'r'), saved(reviewSkill, 's')])
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    expect(tickBox('technical-team')).not.toBeChecked()
    expect(tickBox('technical-team')).toBeDisabled()
    expect(within(d).getByTitle('All in your list')).toBeInTheDocument()
  })

  it('a plugin header skips the items already in the list', async () => {
    scanMock.mockResolvedValue(FULL)
    renderDialog([saved(feature, 'f')])
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    const commandsHeader = within(d).getByRole('checkbox', { name: 'technical-team' })
    await userEvent.click(commandsHeader)
    expect(commandsHeader).toBeChecked()
    expect(within(d).getByText('2 selected')).toBeInTheDocument()
  })

  it('a race that inserted fewer rows than ticked reports the returned count, no error (E3)', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockResolvedValue([saved(github, 'b')])
    const { onClose } = renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.click(tickBox('Skill github'))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(onClose).toHaveBeenCalled())
    expect(toastMock.success).toHaveBeenCalledWith('Imported 1 item')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('a failed import keeps the dialog and the ticks open and says so', async () => {
    scanMock.mockResolvedValue(FULL)
    importMock.mockRejectedValue(new Error('boom'))
    const { onClose } = renderDialog()
    const d = await dialog()
    await within(d).findByText('Read PDFs')
    await userEvent.click(tickBox('Skill pdf'))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent("Couldn't import. Try again.")
    expect(onClose).not.toHaveBeenCalled()
    expect(tickBox('Skill pdf')).toBeChecked()
  })
})

describe('ImportDialog origins (LCOL-AC11-AC19, AC22)', () => {
  const local = (path: string, missing = false) => ({ scope: 'local' as const, path, missing })
  const proj = (path: string) => ({ scope: 'project' as const, path, missing: false })
  const user = { scope: 'user' as const, path: null, missing: false }
  const ctx = item({ type: 'skill', name: 'context7', origins: [user, proj('~/work/app')] })
  const linear = item({ type: 'skill', name: 'linear', origins: [proj('~/work/lin')] })
  const gone = item({ type: 'skill', name: 'ghost', origins: [local('~/old/proj', true)] })
  const off = item({ type: 'command', plugin: 'acme', name: 'go', description: 'Go', origins: [local('~/work/app')], disabled: true })
  const offSkill = item({ type: 'skill', plugin: 'acme', name: 'plan', origins: [local('~/work/app')], disabled: true })

  it('shows origin labels, and a disabled mark, and imports without origin', async () => {
    scanMock.mockResolvedValue(scan([ctx, linear, gone, off, offSkill]))
    importMock.mockResolvedValue([])
    renderDialog()
    const d = await dialog()
    await within(d).findByText('context7')
    // one row, all origins; full path in the tooltip
    expect(within(d).getByText('User, Project: app')).toHaveAttribute('title', 'User, Project: ~/work/app')
    expect(within(d).getByText('Local: proj (folder not found)')).toHaveAttribute('title', 'Local: ~/old/proj (folder not found)')
    // plugin header: origin once, "disabled", items still tickable
    expect(within(d).getByText('disabled')).toBeInTheDocument()
    expect(within(d).getAllByText('Local: app')).toHaveLength(1)
    expect(tickBox('Command go')).toBeEnabled()
    // nothing pre-ticked, and no claude.ai label or note
    expect(within(d).queryByText(/claude\.ai/)).not.toBeInTheDocument()
    for (const box of within(d).getAllByRole('checkbox')) expect(box).not.toBeChecked()
    // search matches the origin label
    await userEvent.type(within(d).getByLabelText('Search items'), 'lin')
    expect(within(d).getByText('linear')).toBeInTheDocument()
    expect(within(d).queryByText('context7')).not.toBeInTheDocument()
    await userEvent.clear(within(d).getByLabelText('Search items'))
    // import: drafts carry neither origins nor disabled
    await userEvent.click(tickBox('Skill linear'))
    await userEvent.click(tickBox('Skill context7'))
    await userEvent.click(tickBox('acme'))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    await waitFor(() => expect(importMock).toHaveBeenCalled())
    const drafts = importMock.mock.calls[0][0]
    expect(drafts).toHaveLength(4)
    for (const draft of drafts) expect(Object.keys(draft).sort()).toEqual(['argument_hint', 'description', 'name', 'plugin', 'type'])
  })
})

describe('ImportDialog cap (LMAN-AC17)', () => {
  it('refuses as a whole before sending when the ticked items do not fit', async () => {
    const existing = Array.from({ length: 490 }, (_, i) => saved(item({ type: 'skill', name: `have-${i}` }), `id-${i}`))
    scanMock.mockResolvedValue(scan(Array.from({ length: 12 }, (_, i) => item({ type: 'skill', name: `new-${i}` }))))
    const { onClose } = renderDialog(existing)
    const d = await dialog()
    await within(d).findByText('new-0')
    for (let i = 0; i < 12; i++) await userEvent.click(tickBox(`Skill new-${i}`))
    await userEvent.click(within(d).getByRole('button', { name: 'Import' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent('Only 10 more items fit')
    expect(importMock).not.toHaveBeenCalled()
    expect(onClose).not.toHaveBeenCalled()
    expect(tickBox('Skill new-0')).toBeChecked()
  })
})

describe('ImportDialog states (LMAN-AC13, AC16)', () => {
  it('nothing in the Claude setup: says so and Import stays disabled (AC13)', async () => {
    scanMock.mockResolvedValue(scan([]))
    renderDialog()
    const d = await dialog()
    expect(await within(d).findByText('Nothing found in your Claude setup')).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Import' })).toBeDisabled()
  })

  it('bridge unreachable: message with Retry and Cancel; Retry reads again (AC16)', async () => {
    scanMock.mockRejectedValueOnce(new BridgeError('unreachable', 0, 'Failed to fetch'))
    scanMock.mockResolvedValueOnce(FULL)
    const { onClose } = renderDialog()
    const d = await dialog()
    expect(await within(d).findByText('Bridge unreachable')).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Cancel' })).toBeInTheDocument()
    expect(importMock).not.toHaveBeenCalled()
    await userEvent.click(within(d).getByRole('button', { name: 'Retry' }))
    expect(await within(d).findByText('Read PDFs')).toBeInTheDocument()
    expect(scanMock).toHaveBeenCalledTimes(2)
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Cancel after a failure closes the dialog', async () => {
    scanMock.mockRejectedValue(new BridgeError('unauthorized', 401, 'Unauthorized'))
    const { onClose } = renderDialog()
    const d = await dialog()
    await within(d).findByText('Bridge unreachable')
    await userEvent.click(within(d).getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('a missing ~/.claude folder has its own message', async () => {
    scanMock.mockRejectedValue(new BridgeError('claude_dir_not_found', 404, 'nope'))
    renderDialog()
    const d = await dialog()
    expect(await within(d).findByText('Claude folder not found on this machine')).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Retry' })).toBeInTheDocument()
  })
})
