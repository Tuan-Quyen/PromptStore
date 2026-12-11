import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { StrictMode } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { SidebarProvider } from '@/components/ui/sidebar'
import { NETWORK_MESSAGE } from '@/lib/errors'
import { CategorySidebar } from './CategorySidebar'
import {
  createFakeCategoriesDb,
  networkError,
  protectedError,
  type FakeCategoriesDb,
} from './fakeCategoriesDb'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

let db: FakeCategoriesDb

function renderSidebar(url = '/prompts', { strict = false }: { strict?: boolean } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      {
        path: '*',
        element: (
          <SidebarProvider>
            <nav aria-label="Main">
              <CategorySidebar />
            </nav>
            <div id="main-content">
              <h1 tabIndex={-1}>Page</h1>
            </div>
          </SidebarProvider>
        ),
      },
    ],
    { initialEntries: [url] },
  )
  const ui = (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  )
  render(strict ? <StrictMode>{ui}</StrictMode> : ui)
  const where = () => `${router.state.location.pathname}${router.state.location.search}`
  return { queryClient, router, where }
}

/** The six defaults seeded by the RPC, plus whatever the test adds. */
async function ready(name = 'Engineer') {
  return screen.findByRole('link', { name })
}

const names = () => screen.getAllByRole('link').map((a) => a.textContent)
const addButton = () => screen.getByRole('button', { name: 'Add category' })

async function openMenu(user: ReturnType<typeof userEvent.setup>, category: string, item: 'Rename' | 'Delete') {
  await user.click(screen.getByRole('button', { name: `More actions for ${category}` }))
  await user.click(await screen.findByRole('menuitem', { name: item }))
}

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakeCategoriesDb()
  db.install()
})

describe('states (PROM-AC19, AC48, D16)', () => {
  it('seeds once, then lists A-Z with Other last (PROM-AC19, D21)', async () => {
    renderSidebar()
    await ready()
    expect(names()).toEqual(['Engineer', 'Marketing', 'Research', 'Video', 'Writing', 'Other'])
    expect(db.calls).toEqual(['rpc', 'list'])
  })

  it('StrictMode double mount still calls the RPC once (PROM-AC19)', async () => {
    renderSidebar('/prompts', { strict: true })
    await ready()
    expect(db.calls.filter((c) => c === 'rpc')).toHaveLength(1)
  })

  it('a user who already has categories gets none added', async () => {
    db.add('Mine')
    db.add('Other', { is_system: true })
    renderSidebar()
    await ready('Mine')
    expect(db.names()).toEqual(['Mine', 'Other'])
  })

  it('shows 6 skeleton rows while seeding, and requests no list yet', async () => {
    const release = db.hold('rpc')
    renderSidebar()
    const loading = await screen.findByLabelText('Loading categories')
    expect(loading).toHaveAttribute('aria-busy', 'true')
    expect(loading.querySelectorAll('[data-sidebar="menu-skeleton"]')).toHaveLength(6)
    expect(addButton()).toBeDisabled()
    expect(db.calls).toEqual(['rpc'])
    release()
    await ready()
  })

  it('seed failure: Alert + Retry, no list call, "+" disabled, no empty state (D16)', async () => {
    db.fail('rpc')
    const user = userEvent.setup()
    renderSidebar()
    expect(await screen.findByText("Couldn't set up categories")).toBeInTheDocument()
    expect(db.calls).toEqual(['rpc'])
    expect(addButton()).toBeDisabled()
    expect(screen.queryByText('No categories')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await ready()
    expect(db.calls).toEqual(['rpc', 'rpc', 'list'])
    expect(addButton()).toBeEnabled()
  })

  it('list failure: Alert + Retry, "+" stays usable once seeded', async () => {
    db.fail('list')
    const user = userEvent.setup()
    renderSidebar()
    expect(await screen.findByText("Couldn't load categories")).toBeInTheDocument()
    expect(addButton()).toBeEnabled()
    await user.click(screen.getByRole('button', { name: 'Retry' }))
    await ready()
    expect(db.calls.filter((c) => c === 'rpc')).toHaveLength(1)
  })

  it('an empty list after a good seed says "No categories"', async () => {
    // The real RPC always leaves 6 rows; stub it as a no-op to reach the empty list.
    fakeSupabase.rpc.mockResolvedValue({ error: null })
    renderSidebar()
    expect(await screen.findByText('No categories')).toBeInTheDocument()
  })
})

describe('links and current item (PROM-AC18 filter)', () => {
  it('links each category to the list filtered by its id', async () => {
    renderSidebar()
    const link = await ready('Video')
    const id = db.categories.find((c) => c.name === 'Video')!.id
    expect(link).toHaveAttribute('href', `/prompts?category=${id}`)
  })

  it('marks only the active category with aria-current', async () => {
    const id = (db.add('Design'), db.categories[0].id)
    renderSidebar(`/prompts?category=${id}&q=x`)
    await ready('Design')
    const current = screen.getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page')
    expect(current.map((a) => a.textContent)).toEqual(['Design'])
  })

  it('view=favorites beats category: no category is current', async () => {
    const id = (db.add('Design'), db.categories[0].id)
    renderSidebar(`/prompts?view=favorites&category=${id}`)
    await ready('Design')
    expect(screen.getAllByRole('link').some((a) => a.hasAttribute('aria-current'))).toBe(false)
  })
})

describe('create (PROM-AC20, E10)', () => {
  it('trims the name, inserts it, lists it in place, toasts, closes and returns focus', async () => {
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog', { name: 'New category' })
    await user.type(within(dialog).getByLabelText('Name'), '  Design  ')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.calls).toContain('insert:Design')
    expect(db.names()).toContain('Design')
    expect(toastMock.success).toHaveBeenCalledWith('Category created')
    expect(names()).toEqual(['Design', 'Engineer', 'Marketing', 'Research', 'Video', 'Writing', 'Other'])
    await waitFor(() => expect(addButton()).toHaveFocus())
  })

  it('rejects blank and 41 characters without a request, accepts exactly 40', async () => {
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    const create = within(dialog).getByRole('button', { name: 'Create' })

    await user.type(input, '   ')
    await user.click(create)
    expect(await within(dialog).findByText('Name is required')).toBeInTheDocument()
    expect(db.calls.some((c) => c.startsWith('insert'))).toBe(false)

    await user.clear(input)
    await user.type(input, 'a'.repeat(41))
    await user.click(create)
    expect(await within(dialog).findByText('Use 40 characters or fewer')).toBeInTheDocument()
    expect(db.calls.some((c) => c.startsWith('insert'))).toBe(false)

    await user.clear(input)
    await user.type(input, 'a'.repeat(40))
    await user.click(create)
    await waitFor(() => expect(db.calls).toContain(`insert:${'a'.repeat(40)}`))
  })

  it.each(['engineer', '  ENGINEER  ', 'other'])('duplicate %j -> inline message, no request, dialog and input kept', async (name) => {
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.type(input, name)
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(await within(dialog).findByText('Category already exists')).toBeInTheDocument()
    expect(input).toHaveValue(name)
    expect(db.calls.some((c) => c.startsWith('insert'))).toBe(false)
  })

  it('a duplicate the list did not know about (unique violation 23505) maps to the same message', async () => {
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    db.add('Design') // created elsewhere after the sidebar loaded
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'design')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    expect(await within(dialog).findByText('Category already exists')).toBeInTheDocument()
    expect(db.calls).toContain('insert:design')
    expect(toastMock.error).not.toHaveBeenCalled()
  })

  it('a failed insert toasts the mapped error, keeps the dialog and the typed name, and can be retried', async () => {
    db.fail('insert', networkError)
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Design')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(NETWORK_MESSAGE))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(within(dialog).getByLabelText('Name')).toHaveValue('Design')

    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.names()).toContain('Design')
  })

  it('shows the busy label and blocks a second submit while the request runs', async () => {
    const release = db.hold('insert')
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    const dialog = await screen.findByRole('dialog')
    await user.type(within(dialog).getByLabelText('Name'), 'Design')
    await user.click(within(dialog).getByRole('button', { name: 'Create' }))
    const busy = await within(dialog).findByRole('button', { name: 'Creating…' })
    expect(busy).toBeDisabled()
    expect(busy).toHaveAttribute('aria-busy', 'true')
    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.calls.filter((c) => c.startsWith('insert'))).toHaveLength(1)
  })

  it('Escape and Cancel close without a request', async () => {
    const user = userEvent.setup()
    renderSidebar()
    await ready()
    await user.click(addButton())
    await screen.findByRole('dialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(addButton())
    await user.click(await screen.findByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.calls.some((c) => c.startsWith('insert'))).toBe(false)
  })
})

describe('rename (PROM-AC21, E10, D21)', () => {
  it('prefills the name, saves the trimmed one, updates the sidebar and refreshes prompts', async () => {
    const design = db.add('Design')
    db.add('Other', { is_system: true })
    const user = userEvent.setup()
    const { queryClient } = renderSidebar()
    await ready('Design')
    queryClient.setQueryData(['prompts', 'list'], [])

    await openMenu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog', { name: 'Rename category' })
    const input = within(dialog).getByLabelText('Name')
    expect(input).toHaveValue('Design')
    await user.clear(input)
    await user.type(input, '  UI  ')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.calls).toContain(`update:${design.id}:UI`)
    expect(toastMock.success).toHaveBeenCalledWith('Category renamed')
    expect(await screen.findByRole('link', { name: 'UI' })).toBeInTheDocument()
    expect(screen.queryByRole('link', { name: 'Design' })).not.toBeInTheDocument()
    expect(queryClient.getQueryState(['prompts', 'list'])?.isInvalidated).toBe(true)
    await waitFor(() => expect(screen.getByRole('button', { name: 'More actions for UI' })).toHaveFocus())
  })

  it('rejects empty and 41 characters without a request', async () => {
    db.add('Design')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.clear(input)
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(await within(dialog).findByText('Name is required')).toBeInTheDocument()
    await user.type(input, 'b'.repeat(41))
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(await within(dialog).findByText('Use 40 characters or fewer')).toBeInTheDocument()
    expect(db.calls.some((c) => c.startsWith('update'))).toBe(false)
  })

  it('rename to another category differing by case/whitespace is a duplicate (E10)', async () => {
    db.add('Design')
    db.add('Writing')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.clear(input)
    await user.type(input, ' writing ')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    expect(await within(dialog).findByText('Category already exists')).toBeInTheDocument()
    expect(db.calls.some((c) => c.startsWith('update'))).toBe(false)
  })

  it('the same trimmed name closes with no request; a case-only change saves (D21)', async () => {
    const design = db.add('Design')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')

    await openMenu(user, 'Design', 'Rename')
    let dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.type(input, '  ') // trailing spaces: same trimmed name
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(db.calls.some((c) => c.startsWith('update'))).toBe(false)
    expect(toastMock.success).not.toHaveBeenCalled()

    await openMenu(user, 'Design', 'Rename')
    dialog = await screen.findByRole('dialog')
    const second = within(dialog).getByLabelText('Name')
    await user.clear(second)
    await user.type(second, 'DESIGN')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(db.calls).toContain(`update:${design.id}:DESIGN`))
    expect(await screen.findByRole('link', { name: 'DESIGN' })).toBeInTheDocument()
  })

  it('a failed update toasts the mapped error and keeps the dialog open', async () => {
    db.add('Design')
    db.fail('update', networkError)
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Rename')
    const dialog = await screen.findByRole('dialog')
    const input = within(dialog).getByLabelText('Name')
    await user.clear(input)
    await user.type(input, 'UI')
    await user.click(within(dialog).getByRole('button', { name: 'Rename' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(NETWORK_MESSAGE))
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(input).toHaveValue('UI')
  })
})

describe('Other is protected in the UI (PROM-AC22a, D8)', () => {
  it('has a link but no actions menu; every other category has one', async () => {
    renderSidebar()
    await ready()
    expect(screen.getByRole('link', { name: 'Other' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'More actions for Other' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: /^More actions for / })).toHaveLength(5)
  })

  it('the system row is found by is_system, so a renamed system row has no menu either', async () => {
    db.add('Alpha')
    db.add('Misc', { is_system: true })
    renderSidebar()
    await ready('Alpha')
    expect(screen.queryByRole('button', { name: 'More actions for Misc' })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'More actions for Alpha' })).toBeInTheDocument()
  })

  it('a refused delete (P0001) maps to "Other can\'t be changed" and the dialog stays open', async () => {
    db.add('Design')
    db.add('Other', { is_system: true })
    db.fail('delete', protectedError)
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Other can't be changed"))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
  })
})

describe('delete (PROM-AC22, E20, D19)', () => {
  it('states the count, waits for it, moves the prompts to Other and loses none', async () => {
    const design = db.add('Design')
    const other = db.add('Other', { is_system: true })
    db.addPrompts(design.id, 3)
    const release = db.hold('count')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')

    await openMenu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog', { name: 'Delete category "Design"?' })
    expect(within(dialog).getByText('Counting prompts…')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeDisabled()
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus()
    release()
    expect(await within(dialog).findByText('3 prompts will move to Other.')).toBeInTheDocument()

    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(toastMock.success).toHaveBeenCalledWith('Category deleted. 3 prompts moved to Other.')
    expect(screen.queryByRole('link', { name: 'Design' })).not.toBeInTheDocument()
    expect(db.names()).toEqual(['Other'])
    expect(db.prompts).toHaveLength(3)
    expect(db.prompts.every((p) => p.category_id === other.id)).toBe(true)
    await waitFor(() => expect(screen.getByRole('heading', { level: 1 })).toHaveFocus())
  })

  it('singular and empty wording', async () => {
    const one = db.add('One')
    db.add('Empty')
    db.addPrompts(one.id, 1)
    const user = userEvent.setup()
    renderSidebar()
    await ready('One')

    await openMenu(user, 'One', 'Delete')
    expect(await screen.findByText('1 prompt will move to Other.')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())

    await openMenu(user, 'Empty', 'Delete')
    expect(await screen.findByText('No prompts are in this category.')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(toastMock.success).toHaveBeenCalledWith('Category deleted.'))
  })

  it('Cancel and Escape change nothing', async () => {
    db.add('Design')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Delete')
    await screen.findByRole('alertdialog')
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument())
    expect(db.calls.some((c) => c.startsWith('delete'))).toBe(false)
    expect(screen.getByRole('link', { name: 'Design' })).toBeInTheDocument()
  })

  it('count failure: message + Retry, Delete stays disabled until counted', async () => {
    const design = db.add('Design')
    db.addPrompts(design.id, 2)
    db.fail('count')
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    expect(await within(dialog).findByText("Couldn't count prompts in this category.")).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeDisabled()

    await user.click(within(dialog).getByRole('button', { name: 'Retry' }))
    expect(await within(dialog).findByText('2 prompts will move to Other.')).toBeInTheDocument()
    expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled()
  })

  it('a failed delete toasts the error, keeps the dialog and the category', async () => {
    db.add('Design')
    db.fail('delete', networkError)
    const user = userEvent.setup()
    renderSidebar()
    await ready('Design')
    await openMenu(user, 'Design', 'Delete')
    const dialog = await screen.findByRole('alertdialog')
    await waitFor(() => expect(within(dialog).getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(within(dialog).getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith(NETWORK_MESSAGE))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Design', hidden: true })).toBeInTheDocument()
    expect(db.names()).toContain('Design')
  })

  it('deleting the active filter resets the list to All, keeping other params (PROM-E20)', async () => {
    const design = db.add('Design')
    const user = userEvent.setup()
    const { where, queryClient } = renderSidebar(`/prompts?category=${design.id}&q=seo`)
    await ready('Design')
    queryClient.setQueryData(['prompts', 'list'], [])

    await openMenu(user, 'Design', 'Delete')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(where()).toBe('/prompts?q=seo'))
    expect(queryClient.getQueryState(['prompts', 'list'])?.isInvalidated).toBe(true)
  })

  it('deleting another category leaves the active filter alone', async () => {
    const keep = db.add('Keep')
    db.add('Drop')
    const user = userEvent.setup()
    const { where } = renderSidebar(`/prompts?category=${keep.id}`)
    await ready('Drop')
    await openMenu(user, 'Drop', 'Delete')
    await waitFor(() => expect(screen.getByRole('button', { name: 'Delete category' })).toBeEnabled())
    await user.click(screen.getByRole('button', { name: 'Delete category' }))
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Drop' })).not.toBeInTheDocument())
    expect(where()).toBe(`/prompts?category=${keep.id}`)
  })
})

describe('category row icons play on hover (VIVID-T2)', () => {
  it('the folder and the ellipsis carry icon-play-hover', async () => {
    db.add('Mine')
    renderSidebar()
    const link = await ready('Mine')
    expect(link.querySelector('svg')).toHaveClass('icon-play-hover')
    expect(screen.getByRole('button', { name: 'More actions for Mine' }).querySelector('svg')).toHaveClass('icon-play-hover')
  })
})
