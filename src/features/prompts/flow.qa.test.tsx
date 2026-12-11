import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { toIlike } from '@/lib/searchPattern'
import type { FakePromptsDb } from './fakePromptsDb'
import { addCategory, ID, renderApp, setupDb } from './qaHarness'

// QA integration, PROM-M2 prompts: the real route table + shell + Providers over the table fake.
// Failing tests here are known findings (F1, F3, F5); see .team/reports/prompt-store-m2/qa.md.
vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakePromptsDb

beforeEach(() => {
  db = setupDb()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  addCategory(db, 'Design', ID.design)
  addCategory(db, 'Other', ID.other, true)
})

const UUID_PATH = /^\/prompts\/[0-9a-f-]{36}$/
const title = () => screen.findByLabelText('Title', {}, { timeout: 5000 })
const save = () => screen.getByRole('button', { name: 'Save prompt' })

async function fillNew(user: ReturnType<typeof userEvent.setup>, text = 'Fresh', body = 'Body') {
  await user.type(await title(), text)
  await user.type(screen.getByLabelText('Content'), body)
}

describe('F1: Back after saving a new prompt (PROM-D3)', () => {
  it('direct visit to /prompts/new, save, Back: lands on the list', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/prompts/new')
    await fillNew(user)
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    await user.click(await screen.findByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
  })

  it('control: direct visit to an existing prompt, Back goes to the list', async () => {
    db.add({ id: ID.p1, title: 'Logo brief' })
    const user = userEvent.setup()
    const { where } = renderApp(`/prompts/${ID.p1}`)
    await title()
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe('/prompts'))
  })

  it('control: from the list, New prompt in a category, save, Back: list of that category shows it with its chip (D20, D3)', async () => {
    const user = userEvent.setup()
    const { where } = renderApp(`/prompts?category=${ID.design}`)
    await user.click((await screen.findAllByRole('link', { name: /^New prompt$/ }))[0])
    await fillNew(user, 'Logo', 'Draw a logo')
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(db.sent[0].payload.category_id).toBe(ID.design)
    await user.click(await screen.findByRole('link', { name: 'Back' }))
    await waitFor(() => expect(where()).toBe(`/prompts?category=${ID.design}`))
    const heading = await screen.findByRole('heading', { level: 2, name: 'Logo' })
    expect(within(heading.closest('[data-slot="card"]') as HTMLElement).getByText('Design')).toBeInTheDocument()
  })
})

describe('F3: category deleted while its prompt is open in the editor', () => {
  it('Save after the delete does not send the deleted category id', async () => {
    db.add({ id: ID.p1, title: 'Logo brief', category_id: ID.design })
    const user = userEvent.setup()
    renderApp(`/prompts/${ID.p1}`)
    await title()
    await user.click(await screen.findByRole('button', { name: 'More actions for Design' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Delete' }))
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(db.categories.names()).toEqual(['Other']))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.category_id).not.toBe(ID.design)
  })
})

describe('F5: create does not seed the detail cache', () => {
  it('after Save on a new prompt the form stays on screen while the saved row loads', async () => {
    const user = userEvent.setup()
    const { where } = renderApp('/prompts/new')
    await fillNew(user)
    const release = db.hold('get')
    await user.click(save())
    await waitFor(() => expect(where()).toMatch(UUID_PATH))
    expect(screen.queryByText('Loading prompt…')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Title')).toHaveValue('Fresh')
    release()
  })
})

describe('guards and write paths through the real shell', () => {
  it('unsaved edits + a sidebar category link: asks first; Keep editing stays, Discard follows the link (FL3)', async () => {
    db.add({ id: ID.p1, title: 'Logo brief', category_id: ID.design })
    const user = userEvent.setup()
    const { where } = renderApp(`/prompts/${ID.p1}`)
    await user.type(await title(), ' v2')
    const nav = screen.getByRole('navigation', { name: 'Main' })
    await user.click(await within(nav).findByRole('link', { name: 'Design' }))
    const dialog = await screen.findByRole('alertdialog')
    expect(within(dialog).getByText('Discard unsaved changes?')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Keep editing' }))
    expect(where()).toBe(`/prompts/${ID.p1}`)
    expect(screen.getByLabelText('Title')).toHaveValue('Logo brief v2')
    await user.click(within(nav).getByRole('link', { name: 'Design' }))
    await user.click(await screen.findByRole('button', { name: 'Discard' }))
    await waitFor(() => expect(where()).toBe(`/prompts?category=${ID.design}`))
    expect(db.sent).toHaveLength(0)
  })

  it('saving a starred prompt keeps the star and its place in the list (AC16, E8)', async () => {
    db.add({ id: ID.p1, title: 'Old starred', is_favorite: true, updated_at: '2026-01-01T00:00:00+00:00' })
    db.add({ id: ID.p2, title: 'Newest', updated_at: '2026-12-01T00:00:00+00:00' })
    const user = userEvent.setup()
    renderApp(`/prompts/${ID.p1}`)
    await user.type(await title(), ' edited')
    await user.click(save())
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Prompt saved'))
    expect(Object.keys(db.sent[0].payload)).not.toContain('is_favorite')
    expect(db.row(ID.p1)?.is_favorite).toBe(true)
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await screen.findByRole('heading', { level: 2, name: 'Old starred edited' })
    const order = screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent)
    expect(order).toEqual(['Old starred edited', 'Newest'])
  })

  it('search text with LIKE metacharacters, comma and quotes is one escaped pattern through the shell (E9)', async () => {
    db.add({ id: ID.p1, title: 'Sale 50%_off, "now"', content: 'x' })
    db.add({ id: ID.p2, title: 'Sale 500 off', content: 'y' })
    const user = userEvent.setup()
    renderApp('/prompts')
    await screen.findByRole('heading', { level: 2, name: 'Sale 500 off' })
    await user.type(screen.getByRole('textbox', { name: 'Search prompts' }), '50%_off, "now"')
    await waitFor(() => expect(db.patterns.at(-1)).toBe('%50\\%\\_off, "now"%'))
    await waitFor(() => expect(screen.queryByRole('heading', { level: 2, name: 'Sale 500 off' })).not.toBeInTheDocument())
    expect(screen.getByRole('heading', { level: 2, name: 'Sale 50%_off, "now"' })).toBeInTheDocument()
    expect(toastMock.error).not.toHaveBeenCalled()
  })
})

describe('F4: PostgREST reads * in ilike as %', () => {
  it('a typed asterisk is not sent as a raw * in the pattern', () => {
    expect(toIlike('a*b')).not.toContain('*')
  })
})
