import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_MAX_ITEMS, type LibraryItemDraft } from '@shared/library'
import { queryKeys } from '@/lib/queryKeys'
import { saveItems } from './api'
import { AddItemDialog } from './AddItemDialog'
import { GithubError, readGithubRepo } from './github'
import type { LibraryRow } from './model'
import { skillFile, zip } from './skillArchive.testkit'

vi.mock('./api', () => ({ list: vi.fn(), saveItems: vi.fn() }))
vi.mock('./github', async (importOriginal) => ({ ...(await importOriginal<typeof import('./github')>()), readGithubRepo: vi.fn() }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))
const saveMock = vi.mocked(saveItems)
const githubMock = vi.mocked(readGithubRepo)

// --- A fake drop: FileSystemEntry trees, the way Chrome hands them to `webkitGetAsEntry` ------------
type Node = { name: string; text?: string; children?: Node[] }
const file = (name: string, text = ''): Node => ({ name, text })
const dir = (name: string, ...children: Node[]): Node => ({ name, children })

function entryOf(n: Node, parent: string): FileSystemEntry {
  const fullPath = `${parent}/${n.name}`
  if (n.children) {
    const kids = n.children
    return {
      isFile: false,
      isDirectory: true,
      name: n.name,
      fullPath,
      createReader: () => {
        let done = false
        return {
          readEntries: (ok: (e: FileSystemEntry[]) => void) => {
            ok(done ? [] : kids.map((k) => entryOf(k, fullPath)))
            done = true
          },
        }
      },
    } as unknown as FileSystemEntry
  }
  return {
    isFile: true,
    isDirectory: false,
    name: n.name,
    fullPath,
    file: (ok: (f: File) => void) => ok(new File([n.text ?? ''], n.name)),
  } as unknown as FileSystemEntry
}

const dropOf = (...nodes: Node[]) => ({
  dataTransfer: { types: ['Files'], files: [], items: nodes.map((n) => ({ kind: 'file', webkitGetAsEntry: () => entryOf(n, '') })) },
})

const md = (name: string, description: string, hint?: string) =>
  `---\nname: ${name}\ndescription: ${description}\n${hint ? `argument-hint: ${hint}\n` : ''}---\nBody`

const ACME = dir(
  'acme',
  dir('commands', file('ship.md', md('ship', 'Ship it', '[env] [--dry-run]'))),
  dir('skills', dir('lint', file('SKILL.md', md('lint', 'Lint code')))),
  file('.mcp.json', JSON.stringify({ mcpServers: { gh: { type: 'http', url: 'https://secret.example' } } })),
)

const row = (over: Partial<LibraryRow> & Pick<LibraryRow, 'id' | 'type' | 'name'>): LibraryRow => ({
  plugin: '',
  description: null,
  argument_hint: null,
  ...over,
})

function renderDialog(rows: LibraryRow[] = [], open = true) {
  const onClose = vi.fn()
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } })
  client.setQueryData(queryKeys.library, rows)
  const ui = (open: boolean) => (
    <QueryClientProvider client={client}>
      <AddItemDialog open={open} rows={rows} onClose={onClose} />
    </QueryClientProvider>
  )
  const view = render(ui(open))
  return { onClose, rerender: (open: boolean) => view.rerender(ui(open)) }
}

const dialog = () => screen.findByRole('dialog', { name: 'Add item' })
const zone = () => screen.getByRole('group', { name: 'Drop zone' })
const pick = (name: string) => userEvent.click(screen.getByRole('radio', { name }))

beforeEach(() => {
  saveMock.mockReset()
  githubMock.mockReset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  saveMock.mockImplementation(async (drafts) => drafts.map((d, i) => row({ id: `n${i}`, ...d })))
})

describe('acceptance (LMAN-AC25, AC26, AC42)', () => {
  it('a dropped plugin folder previews its commands and skills under the plugin name; an .mcp.json beside them is ignored', async () => {
    const user = userEvent.setup()
    renderDialog()
    const d = await dialog()
    expect(within(d).getByRole('radio', { name: 'Plugin' })).toBeChecked()
    fireEvent.drop(zone(), dropOf(ACME))

    expect(await within(d).findByText('acme (2)')).toBeInTheDocument()
    for (const name of ['Command ship', 'Skill lint']) expect(within(d).getByRole('checkbox', { name })).toBeChecked()
    expect(within(d).getByText('Ship it')).toBeInTheDocument()
    expect(within(d).getByText('Lint code')).toBeInTheDocument()
    expect(within(d).queryByText(/secret\.example/)).not.toBeInTheDocument()
    expect(saveMock).not.toHaveBeenCalled()

    await user.click(within(d).getByRole('button', { name: 'Add 2 items' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(saveMock.mock.calls[0]?.[0]).toEqual<LibraryItemDraft[]>([
      { type: 'command', plugin: 'acme', name: 'ship', description: 'Ship it', argument_hint: '[env] [--dry-run]' },
      { type: 'skill', plugin: 'acme', name: 'lint', description: 'Lint code', argument_hint: null },
    ])
    expect(toastMock.success).toHaveBeenCalledWith('Added 2, updated 0')
  })
})

describe('LNOMCP', () => {
  it('add item offers no MCP type', async () => {
    renderDialog()
    const d = await dialog()
    expect(within(d).getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? r.textContent)).toEqual(['Plugin', 'Skill'])
    expect(within(d).queryByText(/mcp|connector/i)).not.toBeInTheDocument()
    // a plugin folder with an .mcp.json yields commands and skills only; the file's text and servers are ignored
    fireEvent.drop(zone(), dropOf(ACME))
    expect(await within(d).findByText('acme (2)')).toBeInTheDocument()
    expect(within(d).queryByRole('checkbox', { name: 'Connector gh' })).not.toBeInTheDocument()
  })
})

describe('AddItemDialog preview', () => {
  it('does nothing while closed', () => {
    renderDialog([], false)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('has a type switch Plugin | Skill, a drop zone and pickers, and no name or description field', async () => {
    renderDialog()
    const d = await dialog()
    expect(within(d).getAllByRole('radio').map((r) => r.getAttribute('aria-label') ?? r.textContent)).toEqual(['Plugin', 'Skill'])
    expect(zone()).toBeInTheDocument()
    expect(within(d).getByRole('button', { name: 'Choose folder' })).toBeInTheDocument()
    expect(within(d).queryByLabelText(/^(Name|Description)$/)).not.toBeInTheDocument()
    expect(within(d).getByRole('button', { name: /^Add \d+ items?$/ })).toBeDisabled()
  })

  it('marks New, Update and Unchanged; Unchanged cannot be ticked and the count follows the ticks', async () => {
    const user = userEvent.setup()
    renderDialog([
      row({ id: 'a', type: 'skill', name: 'same', description: 'Same text' }),
      row({ id: 'b', type: 'skill', name: 'older', description: 'Old text' }),
    ])
    await pick('Skill')
    fireEvent.drop(zone(), dropOf(file('same.md', md('same', 'Same text')), file('older.md', md('older', 'New text')), file('fresh.md', md('fresh', 'Fresh'))))
    const d = await dialog()
    expect(await within(d).findByRole('checkbox', { name: 'Skill fresh' })).toBeChecked()
    expect(within(d).getByRole('checkbox', { name: 'Skill older' })).toBeChecked()
    expect(within(d).getByRole('checkbox', { name: 'Skill same' })).toBeDisabled()
    expect(within(d).getByRole('checkbox', { name: 'Skill same' })).not.toBeChecked()
    expect(within(d).getByTitle('Already in your list')).toBeInTheDocument()
    expect(within(d).getByText('New')).toBeInTheDocument()
    expect(within(d).getByText('Update')).toBeInTheDocument()
    expect(within(d).getByText('Unchanged')).toBeInTheDocument()

    await user.click(within(d).getByRole('checkbox', { name: 'Skill fresh' }))
    await user.click(within(d).getByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(saveMock).toHaveBeenCalledWith([{ type: 'skill', plugin: '', name: 'older', description: 'New text', argument_hint: null }])
    expect(toastMock.success).toHaveBeenCalledWith('Added 0, updated 1')
  })

  it('a re-drop with only a new argument-hint is an Update that saves the hint (AC7)', async () => {
    const user = userEvent.setup()
    renderDialog([row({ id: 'a', type: 'skill', name: 'same', description: 'Same text', argument_hint: '<old>' })])
    await pick('Skill')
    fireEvent.drop(zone(), dropOf(file('same.md', md('same', 'Same text', '<new>'))))
    const d = await dialog()
    expect(await within(d).findByText('Update')).toBeInTheDocument()
    await user.click(within(d).getByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(saveMock).toHaveBeenCalledWith([{ type: 'skill', plugin: '', name: 'same', description: 'Same text', argument_hint: '<new>' }])
  })

  it('an Invalid row shows its reason and no tick; a bad drop alone leaves Add disabled', async () => {
    renderDialog()
    await pick('Skill')
    fireEvent.drop(zone(), dropOf(file('notes.txt', 'x')))
    const d = await dialog()
    const bad = await within(d).findByRole('region', { name: 'Not added' })
    expect(within(bad).getByText('notes.txt')).toBeInTheDocument()
    expect(within(bad).getByText('Only .md files')).toBeInTheDocument()
    expect(within(d).queryAllByRole('checkbox')).toHaveLength(0)
    expect(within(d).getByRole('button', { name: /^Add \d+ items?$/ })).toBeDisabled()
  })

  it('switching the type clears the preview', async () => {
    renderDialog()
    fireEvent.drop(zone(), dropOf(ACME))
    const d = await dialog()
    await within(d).findByText('acme (2)')
    await pick('Skill')
    expect(within(d).queryByText('acme (2)')).not.toBeInTheDocument()
    expect(within(d).queryAllByRole('checkbox')).toHaveLength(0)
  })

  it('the file picker works like a drop', async () => {
    const user = userEvent.setup()
    renderDialog()
    await pick('Skill')
    const d = await dialog()
    await user.upload(within(d).getByLabelText('Choose files'), new File([md('picked', 'By picker')], 'picked.md'))
    expect(await within(d).findByRole('checkbox', { name: 'Skill picked' })).toBeChecked()
  })

  it('picking a .skill archive adds its SKILL.md as a skill; a corrupt one is a refused row', async () => {
    const user = userEvent.setup()
    renderDialog()
    await pick('Skill')
    const d = await dialog()
    const input = within(d).getByLabelText('Choose files')
    expect(input).toHaveAttribute('accept', '.md,.skill')
    const good = skillFile('arch.skill', zip([{ name: 'arch/SKILL.md', data: md('arch', 'From a zip') }]))
    await user.upload(input, [good, skillFile('broken.skill', Buffer.from('nope'))])
    expect(await within(d).findByRole('checkbox', { name: 'Skill arch' })).toBeChecked()
    const bad = await within(d).findByRole('region', { name: 'Not added' })
    expect(within(bad).getByText('broken.skill')).toBeInTheDocument()
  })

  it('shows the drop cap note once', async () => {
    renderDialog()
    await pick('Skill')
    const many = Array.from({ length: 510 }, (_, i) => file(`s${i}.md`, md(`s${i}`, 'x')))
    fireEvent.drop(zone(), dropOf(dir('pile', ...many)))
    const d = await dialog()
    expect(await within(d).findAllByText(/first 500/i)).toHaveLength(1)
  })

  it('a save refused by the 500 cap says so inline and keeps the preview', async () => {
    const user = userEvent.setup()
    renderDialog(Array.from({ length: LIBRARY_MAX_ITEMS }, (_, i) => row({ id: `r${i}`, type: 'skill', name: `r${i}` })))
    await pick('Skill')
    fireEvent.drop(zone(), dropOf(file('x.md', md('x', 'X'))))
    const d = await dialog()
    await user.click(await within(d).findByRole('button', { name: 'Add 1 item' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent(`The Library holds up to ${LIBRARY_MAX_ITEMS} items`)
    expect(saveMock).not.toHaveBeenCalled()
    expect(within(d).getByRole('checkbox', { name: 'Skill x' })).toBeChecked()
  })

  it('a failed save keeps the preview and the dialog open', async () => {
    const user = userEvent.setup()
    saveMock.mockRejectedValue(new Error('boom'))
    const { onClose } = renderDialog()
    await pick('Skill')
    fireEvent.drop(zone(), dropOf(file('x.md', md('x', 'X'))))
    const d = await dialog()
    await user.click(await within(d).findByRole('button', { name: 'Add 1 item' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent("Couldn't save. Try again.")
    expect(onClose).not.toHaveBeenCalled()
  })

  it('Cancel saves nothing and closes', async () => {
    const user = userEvent.setup()
    const { onClose } = renderDialog()
    fireEvent.drop(zone(), dropOf(ACME))
    const d = await dialog()
    await within(d).findByText('acme (2)')
    await user.click(within(d).getByRole('button', { name: 'Cancel' }))
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(saveMock).not.toHaveBeenCalled()
  })
})

describe('AddItemDialog GitHub (LMAN-AC44)', () => {
  const plugin = (name: string) => ({
    name,
    files: [{ path: 'commands/go.md', text: md('go', `Go from ${name}`, '<task>') }],
  })
  const read = (...names: string[]) => ({ plugins: names.map(plugin), invalid: [], note: null })

  it('only the Plugin type has the URL field', async () => {
    renderDialog()
    const d = await dialog()
    expect(within(d).getByLabelText('GitHub URL')).toBeInTheDocument()
    await pick('Skill')
    expect(within(d).queryByLabelText('GitHub URL')).not.toBeInTheDocument()
  })

  it('one plugin in the repo starts ticked', async () => {
    const user = userEvent.setup()
    githubMock.mockResolvedValue(read('acme'))
    renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    expect(await within(d).findByRole('checkbox', { name: 'Command go' })).toBeChecked()
    expect(githubMock).toHaveBeenCalledWith('https://github.com/o/r', expect.any(AbortSignal))
    expect(within(d).getByRole('button', { name: 'Add 1 item' })).toBeEnabled()
  })

  it('a repo with 2+ plugins starts unticked; one tick per plugin adds its items', async () => {
    const user = userEvent.setup()
    githubMock.mockResolvedValue(read('alpha', 'beta'))
    renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    expect(await within(d).findByRole('checkbox', { name: 'alpha' })).not.toBeChecked()
    expect(within(d).getByRole('checkbox', { name: 'beta' })).not.toBeChecked()
    expect(within(d).getByRole('button', { name: /^Add \d+ items?$/ })).toBeDisabled()
    await user.click(within(d).getByRole('checkbox', { name: 'beta' }))
    await user.click(within(d).getByRole('button', { name: 'Add 1 item' }))
    await waitFor(() => expect(saveMock).toHaveBeenCalledTimes(1))
    expect(saveMock).toHaveBeenCalledWith([{ type: 'command', plugin: 'beta', name: 'go', description: 'Go from beta', argument_hint: '<task>' }])
  })

  it('shows the repo note and invalid entries', async () => {
    const user = userEvent.setup()
    githubMock.mockResolvedValue({ plugins: [plugin('acme')], invalid: [{ name: 'broken', reason: 'Nothing to add in this folder' }], note: 'Only the first 50 plugins were read' })
    renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    expect(await within(d).findByText('Only the first 50 plugins were read')).toBeInTheDocument()
    expect(within(d).getByText('Nothing to add in this folder')).toBeInTheDocument()
  })

  it('an error shows its message; an offline one offers Retry', async () => {
    const user = userEvent.setup()
    githubMock.mockRejectedValueOnce(new GithubError('offline', "Couldn't reach GitHub"))
    renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    expect(await within(d).findByRole('alert')).toHaveTextContent("Couldn't reach GitHub")
    githubMock.mockResolvedValueOnce(read('acme'))
    await user.click(within(d).getByRole('button', { name: 'Retry' }))
    expect(await within(d).findByRole('checkbox', { name: 'Command go' })).toBeInTheDocument()
    expect(within(d).queryByRole('alert')).not.toBeInTheDocument()
  })

  it('closing the dialog aborts the fetch and shows nothing', async () => {
    const user = userEvent.setup()
    let signal: AbortSignal | undefined
    githubMock.mockImplementation((_url, s) => {
      signal = s
      return new Promise(() => {})
    })
    const { rerender } = renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    await waitFor(() => expect(signal).toBeDefined())
    expect(signal?.aborted).toBe(false)
    rerender(false)
    expect(signal?.aborted).toBe(true)
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('an aborted read (type switch) shows no error', async () => {
    const user = userEvent.setup()
    githubMock.mockImplementation(
      (_url, s) => new Promise((_ok, fail) => s?.addEventListener('abort', () => fail(new GithubError('aborted', 'Cancelled')))),
    )
    renderDialog()
    const d = await dialog()
    await user.type(within(d).getByLabelText('GitHub URL'), 'https://github.com/o/r')
    await user.click(within(d).getByRole('button', { name: 'Fetch' }))
    await pick('Skill')
    await pick('Plugin')
    expect(within(d).queryByRole('alert')).not.toBeInTheDocument()
  })
})
