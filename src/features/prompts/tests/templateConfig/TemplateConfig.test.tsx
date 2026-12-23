import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb, type PromptRow } from '../../fakePromptsDb'
import { PromptEditorPage } from '../../PromptEditorPage'

// Template config split (PTE-T5): variables 40% | Content 60%, quick-add, Default, Hint and Example.
// Patched data at the `supabase.from` boundary (the table fake); layout widths are measured in the browser, jsdom has none.

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
const toastMock = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }))
vi.mock('sonner', () => ({ toast: toastMock, Toaster: () => null }))

const ID = '3f2c1d4e-5a6b-4c7d-8e9f-0a1b2c3d4e5f'

let db: FakePromptsDb

function renderEditor(entries: string[] = ['/prompts/new']) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const page = (
    <div id="main-content">
      <PromptEditorPage />
    </div>
  )
  const router = createMemoryRouter(
    [
      { path: '/prompts', element: <h1>Prompt list</h1> },
      { path: '/prompts/new', element: page },
      { path: '/prompts/:id', element: page },
    ],
    { initialEntries: entries },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router }
}

function addTemplate(overrides: Partial<PromptRow> = {}) {
  return db.add({ id: ID, title: 'Greeting', content: 'Hi {{name}}, from {{city|Hue}}', is_template: true, ...overrides })
}

/** Opens a saved template (or `/prompts/new` when `row` is false) and waits for the form. */
async function open(overrides: Partial<PromptRow> = {}) {
  addTemplate(overrides)
  const view = renderEditor([`/prompts/${ID}`])
  await screen.findByLabelText('Title')
  return view
}

/** A new prompt with template on and `content` typed in at once. */
async function openNew(content: string) {
  const user = userEvent.setup()
  renderEditor()
  await screen.findByLabelText('Title')
  fireEvent.change(field('Title'), { target: { value: 'T' } })
  fireEvent.change(field('Content'), { target: { value: content } })
  await user.click(screen.getByRole('switch', { name: 'Use as template' }))
  return user
}

const field = (name: string) => screen.getByLabelText(name) as HTMLInputElement | HTMLTextAreaElement
const area = () => field('Content') as HTMLTextAreaElement
const save = () => screen.getByRole('button', { name: /^Save prompt$|^Saving…$/ })
const panel = () => screen.getByRole('region', { name: /^Variables/ })
const names = () => within(screen.getByRole('list', { name: 'Template variables' })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
const row = (name: string) => screen.getByRole('heading', { level: 3, name }).closest('li') as HTMLElement
const addButton = () => screen.getByRole('button', { name: 'Add variable' })
const nameInput = () => screen.getByLabelText('Variable name') as HTMLInputElement

beforeEach(() => {
  fakeSupabase.reset()
  toastMock.error.mockReset()
  toastMock.success.mockReset()
  db = createFakePromptsDb()
  db.install()
})
afterEach(() => {
  vi.restoreAllMocks()
})

describe('variable list and split (PTE-AC1-AC6, E15)', () => {
  it('lists the variables in first-appearance order beside Content and the Library references (AC1)', async () => {
    await open()
    expect(names()).toEqual(['name', 'city'])
    expect(panel()).toHaveTextContent('2')
    expect(area()).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Library references' })).toBeInTheDocument()
    // The split is declared 40% | 60% (AC2); real widths are measured in the browser.
    const split = panel().parentElement as HTMLElement
    expect(split.className).toContain('@2xl/editor:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')
    expect(split.contains(area())).toBe(true)
    expect(split.contains(screen.getByRole('heading', { name: 'Library references' }))).toBe(true)
    expect(split.contains(screen.getByRole('region', { name: 'Preview' }))).toBe(false)
  })

  it('a variable typed into Content appears as a row without saving; other rows keep their values (AC3)', async () => {
    await open({ variables: { name: { hint: 'Guest name', example: '' } } })
    expect(field('Hint for name')).toHaveValue('Guest name')
    fireEvent.change(area(), { target: { value: 'Hi {{name}}, from {{city|Hue}} {{tone}}' } })
    await waitFor(() => expect(names()).toEqual(['name', 'city', 'tone']))
    expect(field('Hint for name')).toHaveValue('Guest name')
    expect(field('Default for city')).toHaveValue('Hue')
    expect(db.sent).toEqual([])
  })

  it('deleting every occurrence of a name removes its row (AC4)', async () => {
    await open({ content: '{{city|Hue}} and {{city}}' })
    expect(names()).toEqual(['city'])
    fireEvent.change(area(), { target: { value: 'nothing here' } })
    await waitFor(() => expect(screen.queryByRole('list', { name: 'Template variables' })).not.toBeInTheDocument())
  })

  it('template off: no list, Content full width, references shown, braces stay text (AC5)', async () => {
    await open({ is_template: false })
    expect(screen.queryByRole('region', { name: /^Variables/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Add variable' })).not.toBeInTheDocument()
    expect(area()).toHaveValue('Hi {{name}}, from {{city|Hue}}')
    expect(screen.getByRole('heading', { name: 'Library references' })).toBeInTheDocument()
    expect((area().closest('[data-editor-config]') as HTMLElement).className).toContain('grid-cols-1')
    expect((area().closest('[data-editor-config]') as HTMLElement).className).not.toContain('2fr')
  })

  it('editor has no viewport-fixed height or nested scroll areas', async () => {
    await open()
    const body = document.querySelector('[data-editor-body]') as HTMLElement
    const config = document.querySelector('[data-editor-config]') as HTMLElement
    // jsdom has no layout: assert on the classes that make the layout.
    expect(body.className).toMatch(/\bmd:overflow-y-auto\b/)
    expect(body.className).not.toMatch(/(^|\s)overflow-y-auto/)
    const html = body.outerHTML
    expect(html).not.toMatch(/h-\[calc\(100(svh|vh|dvh)/)
    expect(html).not.toContain('@5xl:h-0')
    const scrollers = [...body.querySelectorAll<HTMLElement>('*')].filter((el) => /(^|\s)(\S+:)*overflow-(y-|x-)?(auto|scroll|hidden)(\s|$)/.test(el.getAttribute('class') ?? ''))
    expect(scrollers.map((el) => el.className)).toEqual([])
    // Config frame: one column by default, 2fr/3fr from the editor column's @2xl.
    expect(config.className).toContain('grid-cols-1')
    expect(config.className).toContain('@2xl/editor:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]')
    expect(config.className).not.toContain('grid-cols-[40%_60%]')
    expect(area().className).toContain('field-sizing-content')
    expect(field('Description').className).toContain('field-sizing-content')
  })

  it('no valid variable: the empty state with the way to add one (AC6, E3)', async () => {
    await open({ content: 'plain {{1bad}} {{a b}} {{name {{}}' })
    expect(panel()).toHaveTextContent('No variables yet. Type {{name}} in the content or use Add variable.')
    expect(screen.queryByRole('list', { name: 'Template variables' })).not.toBeInTheDocument()
    expect(addButton()).toBeInTheDocument()
  })

  it('toggling the template keeps the same Content element, text and focus-ability (E15)', async () => {
    const user = userEvent.setup()
    await open({ variables: { city: { hint: 'Guest city', example: '' } } })
    const before = area()
    await user.click(before)
    await user.click(screen.getByRole('switch', { name: 'Use as template' }))
    expect(screen.queryByRole('region', { name: /^Variables/ })).not.toBeInTheDocument()
    expect(area()).toBe(before)
    expect(before.isConnected).toBe(true)
    expect(area()).toHaveValue('Hi {{name}}, from {{city|Hue}}')
    await user.click(screen.getByRole('switch', { name: 'Use as template' }))
    expect(area()).toBe(before)
    // Metadata and defaults survived the round trip.
    expect(field('Hint for city')).toHaveValue('Guest city')
    expect(field('Default for city')).toHaveValue('Hue')
  })
})

describe('quick-add (PTE-AC7-AC11, E4)', () => {
  it('inserts {{name}} at the caret, returns focus after the braces, adds the row and makes the form dirty (AC7)', async () => {
    const user = userEvent.setup()
    await open({ content: 'Hi  there' })
    await user.click(area())
    area().setSelectionRange(3, 3)
    await user.click(addButton())
    expect(nameInput()).toHaveFocus()
    await user.type(nameInput(), 'name{Enter}')

    await waitFor(() => expect(area()).toHaveValue('Hi {{name}} there'))
    await waitFor(() => expect(area()).toHaveFocus())
    expect(area().selectionStart).toBe('Hi {{name}}'.length)
    expect(area().selectionEnd).toBe('Hi {{name}}'.length)
    await waitFor(() => expect(names()).toEqual(['name']))
    expect(screen.queryByLabelText('Variable name')).not.toBeInTheDocument()
    // Enter added the variable without submitting the form.
    expect(db.sent).toEqual([])
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument()
  })

  it('the Add button adds too, and a name with spaces around it is trimmed', async () => {
    const user = userEvent.setup()
    await open({ content: 'x' })
    await user.click(addButton())
    await user.type(nameInput(), '  topic ')
    await user.click(screen.getByRole('button', { name: 'Add' }))
    await waitFor(() => expect(area()).toHaveValue('x{{topic}}'))
  })

  it('Content never focused: appended at the end (AC8)', async () => {
    const user = userEvent.setup()
    await open({ content: 'Hello' })
    await user.click(addButton())
    await user.type(nameInput(), 'topic{Enter}')
    await waitFor(() => expect(area()).toHaveValue('Hello{{topic}}'))
    await waitFor(() => expect(area()).toHaveFocus())
  })

  it('the selected text is replaced (AC9)', async () => {
    const user = userEvent.setup()
    await open({ content: 'a foo b' })
    await user.click(area())
    area().setSelectionRange(2, 5)
    await user.click(addButton())
    await user.type(nameInput(), 'bar{Enter}')
    await waitFor(() => expect(area()).toHaveValue('a {{bar}} b'))
  })

  describe('quick-add after editing Content or a Default inserts at the current caret and loses no text', () => {
    /** Focuses Content with the selection `[start, end)`. */
    async function select(user: ReturnType<typeof userEvent.setup>, start: number, end = start) {
      await user.click(area())
      area().setSelectionRange(start, end)
    }
    /** Names the variable in the open field and presses Add. */
    async function add(user: ReturnType<typeof userEvent.setup>) {
      await user.type(nameInput(), 'x')
      await user.click(screen.getByRole('button', { name: 'Add' }))
    }

    it('Content edited while the field is open', async () => {
      const user = userEvent.setup()
      await open({ content: 'one two' })
      await select(user, 0)
      await user.click(addButton())
      await select(user, 3)
      await user.keyboard(' and')
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('one and{{x}} two'))
    })

    it('text selected at opening, then retyped, is not replaced', async () => {
      const user = userEvent.setup()
      await open({ content: 'a foo b' })
      await select(user, 2, 5)
      await user.click(addButton())
      await user.click(area())
      area().setSelectionRange(2, 5)
      await user.keyboard('hello')
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('a hello{{x}} b'))
    })

    it('Content first focused after the field opened', async () => {
      const user = userEvent.setup()
      await open({ content: 'Hello world' })
      await user.click(addButton())
      await select(user, 5)
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('Hello{{x}} world'))
    })

    it('a Default edited while the field is open', async () => {
      const user = userEvent.setup()
      await open({ content: '{{a}} mid tail' })
      await select(user, 9)
      await user.click(addButton())
      await user.click(field('Default for a'))
      await user.keyboard('long')
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('{{a|long}} mid{{x}} tail'))
    })

    it('a Default edited before the field opens', async () => {
      const user = userEvent.setup()
      await open({ content: '{{a}} mid tail' })
      await select(user, 9)
      await user.click(field('Default for a'))
      await user.keyboard('long')
      await user.click(addButton())
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('{{a|long}} mid{{x}} tail'))
    })

    it('a caret inside a rewritten placeholder moves just after it', async () => {
      const user = userEvent.setup()
      await open({ content: '{{a}} tail' })
      await select(user, 2)
      await user.click(field('Default for a'))
      await user.keyboard('v')
      await user.click(addButton())
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('{{a|v}}{{x}} tail'))
    })

    it('a Default edited with Content never focused still appends at the end', async () => {
      const user = userEvent.setup()
      await open({ content: '{{a}} tail' })
      await user.click(field('Default for a'))
      await user.keyboard('v')
      await user.click(addButton())
      await add(user)
      await waitFor(() => expect(area()).toHaveValue('{{a|v}} tail{{x}}'))
    })
  })

  it.each(['1bad', 'a b', '', '   '])('refuses %j with a message and keeps focus in the input (AC10)', async (bad) => {
    const user = userEvent.setup()
    await open({ content: 'keep' })
    await user.click(addButton())
    if (bad) await user.type(nameInput(), bad)
    await user.keyboard('{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Use letters, digits and _, not starting with a digit')
    expect(nameInput()).toHaveFocus()
    expect(nameInput()).toHaveAttribute('aria-invalid', 'true')
    expect(area()).toHaveValue('keep')
    // Typing again clears the message.
    await user.type(nameInput(), 'x')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })

  it('an existing name inserts one more occurrence; the list keeps one row (AC11)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{name}} ' })
    await user.click(area())
    area().setSelectionRange(9, 9)
    await user.click(addButton())
    await user.type(nameInput(), 'name{Enter}')
    await waitFor(() => expect(area()).toHaveValue('{{name}} {{name}}'))
    expect(names()).toEqual(['name'])
  })

  it('Esc cancels: nothing inserted, focus back on Add variable, no other effect', async () => {
    const user = userEvent.setup()
    await open({ content: 'keep' })
    await user.click(addButton())
    await user.type(nameInput(), 'draft')
    await user.keyboard('{Escape}')
    expect(screen.queryByLabelText('Variable name')).not.toBeInTheDocument()
    expect(addButton()).toHaveFocus()
    expect(area()).toHaveValue('keep')
    expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument()
    // Reopening starts empty.
    await user.click(addButton())
    expect(nameInput()).toHaveValue('')
  })

  it('the X button cancels like Esc', async () => {
    const user = userEvent.setup()
    await open({ content: 'keep' })
    await user.click(addButton())
    await user.click(screen.getByRole('button', { name: 'Cancel adding a variable' }))
    expect(screen.queryByLabelText('Variable name')).not.toBeInTheDocument()
    expect(addButton()).toHaveFocus()
  })

  it('a result past 100,000 characters inserts nothing and says why (E4)', async () => {
    const user = userEvent.setup()
    const body = 'a'.repeat(99_995)
    await open({ content: body })
    await user.click(addButton())
    await user.type(nameInput(), 'topic{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('Content would exceed 100,000 characters')
    expect(nameInput()).toHaveFocus()
    expect(area()).toHaveValue(body)
  })

  it('saves the inserted variable with the text', async () => {
    const user = userEvent.setup()
    await open({ content: 'Hi ' })
    await user.click(addButton())
    await user.type(nameInput(), 'name{Enter}')
    await waitFor(() => expect(area()).toHaveValue('Hi {{name}}'))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.content).toBe('Hi {{name}}')
  })
})

describe('Default (PTE-AC12-AC15, E5, E6)', () => {
  it('rewrites every occurrence; clearing turns each back into {{city}} (AC12)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}} and {{city}}' })
    await user.type(field('Default for city'), 'Hue')
    expect(area()).toHaveValue('{{city|Hue}} and {{city|Hue}}')
    expect(field('Default for city')).toHaveValue('Hue')
    await user.clear(field('Default for city'))
    expect(area()).toHaveValue('{{city}} and {{city}}')
  })

  it('typing is not reverted while many variables are listed (AC12, E16)', async () => {
    const user = userEvent.setup()
    const content = Array.from({ length: 30 }, (_, i) => `{{v${i}}}`).join(' ')
    await open({ content })
    await user.type(field('Default for v7'), 'Da Nang')
    expect(field('Default for v7')).toHaveValue('Da Nang')
    expect(area().value).toContain('{{v7|Da Nang}}')
    expect(area().value).toContain('{{v8}}')
  }, 20_000)

  it('shows the first occurrence default and rewrites both on edit (AC13)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city|Hue}} and {{city|Hanoi}}' })
    expect(field('Default for city')).toHaveValue('Hue')
    await user.clear(field('Default for city'))
    await user.type(field('Default for city'), 'Da Nang')
    expect(area()).toHaveValue('{{city|Da Nang}} and {{city|Da Nang}}')
  })

  it('refuses } with a message and leaves Content unchanged; the message clears on blur (AC14)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city|a}}' })
    await user.type(field('Default for city'), '}')
    expect(field('Default for city')).toHaveValue('a')
    expect(area()).toHaveValue('{{city|a}}')
    expect(screen.getByText('A default cannot contain } or a line break')).toBeInTheDocument()
    expect(field('Default for city')).toHaveAttribute('aria-invalid', 'true')
    await user.tab()
    expect(screen.queryByText('A default cannot contain } or a line break')).not.toBeInTheDocument()
  })

  it('a line break never reaches Content (AC14)', async () => {
    await open({ content: '{{city|a}}' })
    fireEvent.change(field('Default for city'), { target: { value: 'a\nb' } })
    expect(area().value).not.toMatch(/[\r\n]/)
  })

  it('rewrites a spaced occurrence as {{city|Hue}} (AC15)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{ city }}' })
    await user.type(field('Default for city'), 'Hue')
    expect(area()).toHaveValue('{{city|Hue}}')
  })

  it('an explicit empty default shows empty; a default with | is shown whole and can be set (E5, E6)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{a|}} {{b|x|y}} {{c}}' })
    expect(field('Default for a')).toHaveValue('')
    expect(field('Default for b')).toHaveValue('x|y')
    await user.type(field('Default for c'), 'p|q')
    expect(area()).toHaveValue('{{a|}} {{b|x|y}} {{c|p|q}}')
  })

  it('a default edit makes the form dirty and is saved in Content', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    await user.type(field('Default for city'), 'Hue')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.content).toBe('{{city|Hue}}')
  })
})

describe('Hint and Example (PTE-AC17, AC18, AC24, E1, E2, E7, E8, E10)', () => {
  it('saves them under the variable name and shows them again on reload (AC17, AC18)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    await user.type(field('Hint for city'), 'City the guest lives in')
    await user.type(field('Example for city'), 'Da Nang')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.variables).toEqual({ city: { hint: 'City the guest lives in', example: 'Da Nang' } })
    expect(db.row(ID)?.variables).toEqual({ city: { hint: 'City the guest lives in', example: 'Da Nang' } })
  })

  it('stored values come back into the row (AC18)', async () => {
    await open({ content: '{{city}}', variables: { city: { hint: 'City the guest lives in', example: 'Da Nang' } } })
    expect(field('Hint for city')).toHaveValue('City the guest lives in')
    expect(field('Example for city')).toHaveValue('Da Nang')
  })

  it('shows a counter from 160 characters and refuses more than 200 on Save, focusing the field (AC17, E10)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    fireEvent.change(field('Hint for city'), { target: { value: 'h'.repeat(159) } })
    expect(within(row('city')).queryByText(/\/ 200/)).not.toBeInTheDocument()
    fireEvent.change(field('Hint for city'), { target: { value: 'h'.repeat(160) } })
    expect(within(row('city')).getByText('160 / 200')).toBeInTheDocument()
    fireEvent.change(field('Example for city'), { target: { value: 'e'.repeat(201) } })
    await user.click(save())
    expect(await within(row('city')).findByText('Use 200 characters or fewer')).toBeInTheDocument()
    expect(db.sent).toEqual([])
    await waitFor(() => expect(field('Example for city')).toHaveFocus())
    expect(field('Example for city')).toHaveAttribute('aria-invalid', 'true')
    // Fixing it lets Save through.
    fireEvent.change(field('Example for city'), { target: { value: 'e'.repeat(200) } })
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
  })

  it('old rows with variables = {} show empty fields and save {} untouched (AC24)', async () => {
    const user = userEvent.setup()
    await open({ variables: {} })
    expect(field('Hint for city')).toHaveValue('')
    expect(field('Example for city')).toHaveValue('')
    await user.type(field('Title'), '!')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.variables).toEqual({})
  })

  it('typing a hint then clearing it is not an edit', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    await user.type(field('Hint for city'), 'x')
    await user.clear(field('Hint for city'))
    await user.click(screen.getByRole('link', { name: 'Back' }))
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Prompt list' })).toBeInTheDocument())
  })

  it('a Hint edit alone asks before leaving, and Ctrl+S saves it (E7)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    await user.type(field('Hint for city'), 'Where from')
    await user.click(screen.getByRole('link', { name: 'Back' }))
    expect(await screen.findByText('Discard unsaved changes?')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Keep editing' }))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 's', ctrlKey: true, bubbles: true, cancelable: true }))
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.row(ID)?.variables).toEqual({ city: { hint: 'Where from', example: '' } })
  })

  it('a failed save keeps content, default, Hint and Example in the form (E8)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}' })
    await user.type(field('Default for city'), 'Hue')
    await user.type(field('Hint for city'), 'Where')
    await user.type(field('Example for city'), 'Hanoi')
    db.fail('save', { code: 'XX000', message: 'boom', details: '', hint: '' })
    await user.click(save())
    await waitFor(() => expect(toastMock.error).toHaveBeenCalled())
    expect(area()).toHaveValue('{{city|Hue}}')
    expect(field('Default for city')).toHaveValue('Hue')
    expect(field('Hint for city')).toHaveValue('Where')
    expect(field('Example for city')).toHaveValue('Hanoi')
  })

  it('metadata of a name that leaves Content is hidden, returns with the name, and is dropped on Save (E1, E2)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{name}} {{city}}' })
    await user.type(field('Hint for name'), 'Guest')
    fireEvent.change(area(), { target: { value: '{{nam}} {{city}}' } })
    await waitFor(() => expect(names()).toEqual(['nam', 'city']))
    expect(screen.queryByDisplayValue('Guest')).not.toBeInTheDocument()
    fireEvent.change(area(), { target: { value: '{{name}} {{city}}' } })
    await waitFor(() => expect(field('Hint for name')).toHaveValue('Guest'))

    fireEvent.change(area(), { target: { value: '{{city}}' } })
    await waitFor(() => expect(names()).toEqual(['city']))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.variables).toEqual({})
  })

  it('an over-long hint of a hidden name never blocks Save (E1)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{name}} {{city}}' })
    fireEvent.change(field('Hint for name'), { target: { value: 'h'.repeat(250) } })
    fireEvent.change(area(), { target: { value: '{{city}}' } })
    await waitFor(() => expect(names()).toEqual(['city']))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.variables).toEqual({})
  })

  it('with the template off, stored metadata is kept on Save while its names are in Content (E15)', async () => {
    const user = userEvent.setup()
    await open({ content: '{{city}}', variables: { city: { hint: 'Where', example: '' } } })
    await user.click(screen.getByRole('switch', { name: 'Use as template' }))
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.is_template).toBe(false)
    expect(db.sent[0].payload.variables).toEqual({ city: { hint: 'Where', example: '' } })
  })

  it('names like __proto__ are plain variables with their own metadata', async () => {
    const user = userEvent.setup()
    await open({ content: '{{__proto__}} {{constructor}}' })
    await user.type(field('Hint for __proto__'), 'p')
    await user.type(field('Hint for constructor'), 'c')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    const stored = db.sent[0].payload.variables as Record<string, unknown>
    expect(Object.keys(stored).sort()).toEqual(['__proto__', 'constructor'])
  })
})

describe('keyboard and a11y (FL2, design Focus)', () => {
  it('each row input has a unique name starting with its visible label', async () => {
    await open({ content: '{{a}} {{b}}' })
    for (const label of ['Default', 'Hint', 'Example']) {
      expect(field(`${label} for a`)).not.toBe(field(`${label} for b`))
    }
    expect(within(row('a')).getByText('Default')).toBeInTheDocument()
  })

  it('the panel comes before Content in reading order', async () => {
    await open()
    expect(panel().compareDocumentPosition(area()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('a new unsaved prompt works the same: toggle on, add, default', async () => {
    const user = await openNew('Hello ')
    expect(panel()).toHaveTextContent('No variables yet.')
    await user.click(addButton())
    await user.type(nameInput(), 'who{Enter}')
    await waitFor(() => expect(area()).toHaveValue('Hello {{who}}'))
    await user.type(field('Default for who'), 'you')
    expect(area()).toHaveValue('Hello {{who|you}}')
    await user.click(save())
    await waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload.content).toBe('Hello {{who|you}}')
  })

  it('no Builder entry and no old chips (AC27)', async () => {
    await open()
    expect(screen.queryByRole('link', { name: /Open in Builder/ })).not.toBeInTheDocument()
    expect(screen.queryByText(/Save first/)).not.toBeInTheDocument()
  })
})
