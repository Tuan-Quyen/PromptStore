import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GeneratedFile } from '@shared/generator'
import type { LinkRef } from '@shared/library'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { SaveToStoreDialog } from '../../SaveToStoreDialog'
import { MCP, PLUGIN, PLUGIN_SKILL, SKILL, renderWithApp } from './harness'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakePromptsDb
let otherId: string

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
  db.categories.add('Writing')
  otherId = db.categories.add('Other', { is_system: true }).id
})

/** Hosts the dialog the way ResultView does: mounted while open. */
function Host({
  files,
  links,
  name = 'my-result',
  category,
}: {
  files: GeneratedFile[]
  links: LinkRef[]
  name?: string
  category?: string | null
}) {
  const [open, setOpen] = useState(true)
  return (
    <>
      <button onClick={() => setOpen(true)}>reopen</button>
      {open && <SaveToStoreDialog name={name} files={files} links={links} category={category} onClose={() => setOpen(false)} />}
    </>
  )
}

async function openDialog(text: string, links: LinkRef[] = [], name?: string) {
  const user = userEvent.setup()
  const utils = renderWithApp(<Host files={[f('prompt.md', text)]} links={links} name={name} />)
  const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
  await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save to store' })).toBeEnabled())
  // The "Other" default arrives with the list.
  await waitFor(() => expect(within(dialog).getByRole('combobox', { name: 'Category' })).toHaveTextContent('Other'))
  const saveButton = () => within(screen.getByRole('dialog')).getByRole('button', { name: /^Save to store$|^Saving…$/ })
  return { user, dialog, saveButton, ...utils }
}

const f = (path: string, content: string): GeneratedFile => ({ path, content })

describe('Use as template (STPL)', () => {
  const sentTemplate = () => db.sent[0]?.payload.is_template

  it('a prompt with {{variables}} saves with is_template true by default', async () => {
    const { user, dialog, saveButton } = await openDialog('Chào {{ten_chu_nha}}, giá {{gia|1000}}', [], 'tpl')
    expect(within(dialog).getByRole('switch', { name: 'Use as template' })).toBeChecked()
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(sentTemplate()).toBe(true)
  })

  it('Use as template switch off saves is_template false', async () => {
    const { user, dialog, saveButton } = await openDialog('Chào {{ten_chu_nha}}', [], 'tpl')
    await user.click(within(dialog).getByRole('switch', { name: 'Use as template' }))
    expect(within(dialog).getByRole('switch', { name: 'Use as template' })).not.toBeChecked()
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(sentTemplate()).toBe(false)
  })

  it('a prompt without variables defaults off, and the switch turns it on', async () => {
    const { user, dialog, saveButton } = await openDialog('Write a haiku', [], 'plain')
    const sw = within(dialog).getByRole('switch', { name: 'Use as template' })
    expect(sw).not.toBeChecked()
    await user.click(sw)
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(sentTemplate()).toBe(true)
  })
})

describe('the saved row (PROM-AC38, LIB-AC23)', () => {
  it('one row: title, content = the text, no kind or files, category Other, no refs without links', async () => {
    const { user, saveButton } = await openDialog('Write a haiku', [], 'haiku')
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0]).toEqual({
      op: 'create',
      payload: {
        title: 'haiku',
        description: '',
        category_id: otherId,
        is_template: false,
        content: 'Write a haiku',
        refs: [],
        tags: [],
      },
    })
  })

  it('stores a ref for each skill and MCP link and none for a plugin link', async () => {
    const { user, saveButton } = await openDialog('Use the Skill tool: github\nUse the MCP server: postgres', [SKILL, PLUGIN, MCP])
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([
      { type: 'skill', plugin: '', name: 'github' },
      { type: 'mcp', plugin: '', name: 'postgres' },
    ])
  })

  it('a plugin skill keeps its plugin in the ref', async () => {
    const { user, saveButton } = await openDialog('Use the Skill tool: technical-team:feature-dev', [PLUGIN_SKILL])
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.refs).toEqual([{ type: 'skill', plugin: 'technical-team', name: 'feature-dev' }])
  })

  it('a plugin link alone saves no ref (the call line stays in the text)', async () => {
    const { user, saveButton } = await openDialog('Use the plugin: technical-team', [PLUGIN])
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.content).toBe('Use the plugin: technical-team')
    expect(db.sent[0].payload.refs).toEqual([])
  })

  it('saves in the chosen category and trims the title', async () => {
    const { user, dialog, saveButton } = await openDialog('x')
    await user.click(within(dialog).getByRole('combobox', { name: 'Category' }))
    await user.click(await screen.findByRole('option', { name: 'Writing' }))
    const title = within(dialog).getByLabelText('Title')
    await user.clear(title)
    await user.type(title, '  Haiku  ')
    await user.click(saveButton())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload).toMatchObject({ title: 'Haiku', category_id: db.categories.categories.find((c) => c.name === 'Writing')!.id })
  })
})

describe('Saved as references (DICT-AC4)', () => {
  it('lists the skill and MCP links as saved and says a plugin link is not', async () => {
    const { dialog } = await openDialog('Use the Skill tool: github\nUse the MCP server: postgres', [SKILL, PLUGIN, MCP])
    const saved = within(dialog).getByRole('list', { name: 'Saved as references' })
    expect(within(dialog).getByText('Saved as references:')).toBeInTheDocument()
    expect(saved).toHaveTextContent('github')
    expect(saved).toHaveTextContent('postgres')
    expect(saved).not.toHaveTextContent('technical-team')
    expect(within(dialog).queryByText('Not used, not saved:')).not.toBeInTheDocument()
    expect(within(dialog).getByText('A plugin link stays in the prompt text and is not saved as a reference.')).toBeInTheDocument()
  })

  it('shows no group and no note without links', async () => {
    const { dialog } = await openDialog('plain text')
    expect(within(dialog).queryByText('Saved as references:')).not.toBeInTheDocument()
    expect(within(dialog).queryByText(/plugin link/)).not.toBeInTheDocument()
  })
})

describe('success', () => {
  it('closes, toasts "Saved to store" and its Open action goes to /prompts/:id', async () => {
    const { user, saveButton, router } = await openDialog('x')
    await user.click(saveButton())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('Saved to store', expect.objectContaining({ action: expect.objectContaining({ label: 'Open' }) }))
    const action = toastMock.success.mock.calls[0][1].action as { onClick: () => void }
    action.onClick()
    await waitFor(() => expect(router.state.location.pathname).toBe(`/prompts/${db.rows[0].id}`))
  })
})

describe('validation', () => {
  it('requires a title and saves nothing', async () => {
    const { user, dialog, saveButton } = await openDialog('x')
    await user.clear(within(dialog).getByLabelText('Title'))
    await user.click(saveButton())
    expect(within(dialog).getByText('Title is required')).toBeInTheDocument()
    expect(db.sent).toHaveLength(0)
  })

  it('refuses a title over 200 characters', async () => {
    const { user, dialog, saveButton } = await openDialog('x')
    const title = within(dialog).getByLabelText('Title')
    await user.clear(title)
    await user.click(title)
    await user.paste('t'.repeat(201))
    await user.click(saveButton())
    expect(within(dialog).getByText('Use 200 characters or fewer')).toBeInTheDocument()
    expect(db.sent).toHaveLength(0)
  })

  it('shows the checkFiles reason and saves nothing when the text is blank', async () => {
    const { user, dialog, saveButton } = await openDialog('   ')
    await user.click(saveButton())
    expect(within(dialog).getByRole('alert')).toHaveTextContent('main file is empty')
    expect(db.sent).toHaveLength(0)
  })
})

describe('saving state (PROM-E17)', () => {
  it('disables Save while saving, so a repeated click sends nothing more', async () => {
    const release = db.hold('create')
    const { user, saveButton } = await openDialog('x')
    await user.click(saveButton())
    await waitFor(() => expect(saveButton()).toBeDisabled())
    expect(saveButton()).toHaveTextContent('Saving…')
    await user.click(saveButton())
    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.sent).toHaveLength(1)
    expect(db.rows).toHaveLength(1)
  })

  it('creates a second row only on a second explicit Save', async () => {
    const { user, saveButton } = await openDialog('x')
    await user.click(saveButton())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.rows).toHaveLength(1)
    await user.click(screen.getByRole('button', { name: 'reopen' }))
    await screen.findByRole('dialog', { name: 'Save to store' })
    await waitFor(() => expect(saveButton()).toBeEnabled())
    await user.click(saveButton())
    await waitFor(() => expect(db.rows).toHaveLength(2))
    expect(db.rows[0].id).not.toBe(db.rows[1].id)
  })
})

describe('failure', () => {
  it('keeps the dialog open with an error toast and re-enables Save', async () => {
    db.fail('create')
    const { user, dialog, saveButton } = await openDialog('x')
    await user.click(saveButton())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(toastMock.success).not.toHaveBeenCalled()
    expect(screen.getByRole('dialog')).toBe(dialog)
    await waitFor(() => expect(saveButton()).toBeEnabled())
    expect(within(dialog).getByLabelText('Title')).toHaveValue('my-result')
    // Retry works.
    await user.click(saveButton())
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.rows).toHaveLength(1)
  })
})

describe('suggested category (GCAT)', () => {
  async function openWith(category: string | null) {
    const user = userEvent.setup()
    renderWithApp(<Host files={[f('prompt.md', 'x')]} links={[]} category={category} />)
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    const combo = within(dialog).getByRole('combobox', { name: 'Category' })
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Save to store' })).toBeEnabled())
    return { user, dialog, combo }
  }

  it('the suggested category is preselected and the user can change it', async () => {
    const { user, dialog, combo } = await openWith(' writing ')
    await waitFor(() => expect(combo).toHaveTextContent('Writing'))
    await user.click(within(dialog).getByRole('button', { name: 'Save to store' }))
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.category_id).not.toBe(otherId)
    expect(db.sent[0].payload.category_id).toBe(db.categories.categories.find((c) => c.name === 'Writing')?.id)
  })

  it('the user can pick another category over the suggestion', async () => {
    const { user, dialog, combo } = await openWith('Writing')
    await waitFor(() => expect(combo).toHaveTextContent('Writing'))
    await user.click(combo)
    await user.click(await screen.findByRole('option', { name: 'Other' }))
    await user.click(within(dialog).getByRole('button', { name: 'Save to store' }))
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.category_id).toBe(otherId)
  })

  it('a suggested name not in the user\'s categories falls back to Other', async () => {
    const { combo } = await openWith('Gardening')
    await waitFor(() => expect(combo).toHaveTextContent('Other'))
  })

  it('a null suggestion keeps Other', async () => {
    const { combo } = await openWith(null)
    await waitFor(() => expect(combo).toHaveTextContent('Other'))
  })
})
