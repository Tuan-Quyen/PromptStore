import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { addCategory, ID, renderApp, setupDb, sidebar } from '@/features/prompts/qaHarness'
import type { FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { toUserMessage } from '@/lib/errors'
import { protectedError } from './fakeCategoriesDb'
import * as categoriesApi from './api'

// QA integration, PROM-M2 categories: the real route table + shell + Providers over the table fake.
vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakePromptsDb

beforeEach(() => {
  db = setupDb()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
})

const link = async (name: string) => within(await screen.findByRole('navigation', { name: 'Main' })).findByRole('link', { name })
async function chipIn(title: string, chip: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title })
  const card = heading.closest('[data-slot="card"]') as HTMLElement
  await waitFor(() => expect(within(card).getByText(chip)).toBeInTheDocument())
}

async function menu(user: ReturnType<typeof userEvent.setup>, category: string, item: 'Rename' | 'Delete') {
  await user.click(await screen.findByRole('button', { name: `More actions for ${category}` }))
  await user.click(await screen.findByRole('menuitem', { name: item }))
}

describe('AC19 + AC4: seeding in the real shell', () => {
  it('a refused account never reaches the seed RPC or any table (AC4, AC19)', async () => {
    renderApp('/prompts', { email: 'intruder@example.test' })
    await screen.findByRole('heading', { name: 'Sign in to Prompt Store' })
    expect(screen.queryByRole('navigation', { name: 'Main' })).not.toBeInTheDocument()
    expect(fakeSupabase.rpc).not.toHaveBeenCalled()
    expect(fakeSupabase.from).not.toHaveBeenCalled()
  })

  it('first login: rpc once, then list; six defaults exactly once; a second session adds none (AC19)', async () => {
    const first = renderApp('/prompts')
    await link('Engineer')
    expect(db.categories.calls.slice(0, 2)).toEqual(['rpc', 'list'])
    expect(db.categories.calls.filter((c) => c === 'rpc')).toHaveLength(1)
    expect(db.categories.names().sort()).toEqual(['Engineer', 'Marketing', 'Other', 'Research', 'Video', 'Writing'])
    expect(db.categories.categories.filter((c) => c.is_system)).toHaveLength(1)
    first.router.dispose()
    document.body.innerHTML = ''
    renderApp('/prompts') // second login: a new QueryClient runs the RPC again; the DB contract adds nothing
    await link('Engineer')
    expect(db.categories.categories).toHaveLength(6)
  })

  it('a user who already has categories gets none added; A-Z, Other last (AC19, D21)', async () => {
    addCategory(db, 'Zeta', ID.writing)
    addCategory(db, 'alpha', ID.design)
    addCategory(db, 'Other', ID.other, true)
    renderApp('/prompts')
    await link('alpha')
    const names = within(sidebar())
      .getAllByRole('link')
      .map((a) => a.textContent)
      .filter((t) => ['alpha', 'Zeta', 'Other'].includes(t ?? ''))
    expect(names).toEqual(['alpha', 'Zeta', 'Other'])
    expect(db.categories.categories).toHaveLength(3)
  })
})

describe('AC20/AC21/E10: create and rename reach the picker, the chips and the DB trimmed', () => {
  it('create "  Design  ": DB gets "Design"; picker lists it; a duplicate by case and spaces is refused (AC20, E10)', async () => {
    addCategory(db, 'Other', ID.other, true)
    const user = userEvent.setup()
    renderApp('/prompts')
    await link('Other')
    await user.click(screen.getByRole('button', { name: 'Add category' }))
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), '  Design  ')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    await link('Design')
    expect(db.categories.names()).toContain('Design')
    expect(db.categories.names()).not.toContain('  Design  ')
    expect(db.categories.calls).toContain('insert:Design')

    await user.click(screen.getByRole('button', { name: 'Add category' }))
    const again = await screen.findByRole('dialog')
    await user.type(within(again).getByLabelText('Name'), '  dESIGN ')
    await user.click(within(again).getByRole('button', { name: 'Create' }))
    expect(await within(again).findByText('Category already exists')).toBeInTheDocument()
    expect(db.categories.names().filter((n) => n.toLowerCase() === 'design')).toHaveLength(1)
    await user.click(within(again).getByRole('button', { name: 'Cancel' }))

    await user.click((await screen.findAllByRole('link', { name: /^New prompt$/ }))[0])
    await user.click(await screen.findByRole('combobox', { name: 'Category' }))
    expect(await screen.findByRole('option', { name: 'Design' })).toBeInTheDocument()
  })

  it('rename to another category name that differs by case/whitespace is refused with no update (E10)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Writing', ID.writing)
    addCategory(db, 'Other', ID.other, true)
    const user = userEvent.setup()
    renderApp('/prompts')
    await link('Design')
    await menu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.clear(input)
    await user.type(input, ' WRITING ')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(await within(dialog).findByText('Category already exists')).toBeInTheDocument()
    expect(db.categories.calls.some((c) => c.startsWith('update:'))).toBe(false)
  })

  it('rename "Design" -> "UI": prompt chip and editor picker follow without reload; payload trimmed (AC21)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Other', ID.other, true)
    db.add({ id: ID.p1, title: 'Logo brief', category_id: ID.design })
    const user = userEvent.setup()
    renderApp('/prompts')
    await chipIn('Logo brief', 'Design')
    await menu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.clear(input)
    await user.type(input, '  UI  ')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(db.categories.calls).toContain(`update:${ID.design}:UI`))
    await chipIn('Logo brief', 'UI')
    // The card title no longer opens the editor (PQU-AC5): More > Edit does.
    await user.click(await screen.findByRole('button', { name: 'More actions for "Logo brief"' }))
    await user.click(await screen.findByRole('menuitem', { name: 'Edit' }))
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Category' })).toHaveTextContent('UI'))
  })
})

describe('AC22/AC22a/E20: delete moves prompts to Other, Other is untouchable', () => {
  it('delete "Design" with 3 prompts: dialog says 3, all land in Other, none lost, list shows the Other chip (AC22)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Other', ID.other, true)
    db.add({ id: ID.p1, title: 'One', category_id: ID.design })
    db.add({ id: ID.p2, title: 'Two', category_id: ID.design })
    db.add({ id: ID.p3, title: 'Three', category_id: ID.design })
    const user = userEvent.setup()
    renderApp('/prompts')
    await chipIn('One', 'Design')
    await menu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    expect(await within(dialog).findByText('3 prompts will move to Other.')).toBeInTheDocument()
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Category deleted. 3 prompts moved to Other.'))
    expect(db.categories.names()).toEqual(['Other'])
    expect(db.rows).toHaveLength(3)
    expect(db.rows.every((r) => r.category_id === ID.other)).toBe(true)
    await chipIn('One', 'Other')
    await chipIn('Three', 'Other')
    expect(screen.getByText('3 prompts')).toBeInTheDocument()
  })

  it('the deleted category was the active filter with a search: filter resets, search kept, prompt shows under All (E20)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Other', ID.other, true)
    db.add({ id: ID.p1, title: 'Logo brief', category_id: ID.design })
    const user = userEvent.setup()
    const { where } = renderApp(`/prompts?category=${ID.design}&q=logo`)
    expect(await screen.findByRole('heading', { level: 1, name: 'Design' })).toBeInTheDocument()
    await screen.findByRole('heading', { level: 2, name: 'Logo brief' })
    await menu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(where()).toBe('/prompts?q=logo'))
    expect(await screen.findByRole('heading', { level: 1, name: 'All prompts' })).toBeInTheDocument()
    await chipIn('Logo brief', 'Other')
    expect(screen.queryByText("This category doesn't exist")).not.toBeInTheDocument()
  })

  it('Other: link without a menu; API delete and rename are refused (P0001) and the row stays (AC22a, ADR-0005)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Other', ID.other, true)
    renderApp('/prompts')
    await link('Other')
    expect(screen.queryByRole('button', { name: 'More actions for Other' })).not.toBeInTheDocument()
    const deleteErr = await categoriesApi.remove(ID.other).catch((e: unknown) => e)
    const renameErr = await categoriesApi.rename(ID.other, 'Misc').catch((e: unknown) => e)
    expect(deleteErr).toMatchObject({ code: protectedError.code })
    expect(renameErr).toMatchObject({ code: protectedError.code })
    expect(toUserMessage(deleteErr)).toBe("Other can't be changed")
    expect(db.categories.names()).toContain('Other')
  })

  it('a delete that fails on the network keeps category and prompts; Delete again works (AC22)', async () => {
    addCategory(db, 'Design', ID.design)
    addCategory(db, 'Other', ID.other, true)
    db.add({ id: ID.p1, title: 'One', category_id: ID.design })
    db.categories.fail('delete')
    const user = userEvent.setup()
    renderApp('/prompts')
    await menu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(db.categories.names()).toContain('Design')
    expect(db.rows[0].category_id).toBe(ID.design)
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(db.categories.names()).not.toContain('Design'))
    expect(db.rows[0].category_id).toBe(ID.other)
  })
})
