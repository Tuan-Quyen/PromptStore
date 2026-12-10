import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from './fakePromptsDb'
import { TagInput, type TagInputHandle } from './TagInput'
import { TAG_DUPLICATE, TAG_MAX_LENGTH, TAG_TOO_LONG, TAGS_LIMIT } from './tags'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))

let db: FakePromptsDb
const seen = { tags: [] as string[], pending: false }
const handle: { current: TagInputHandle | null } = { current: null }

beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
  seen.tags = []
})

function Host({ initial = [] }: { initial?: string[] }) {
  const [tags, setTags] = useState(initial)
  return (
    <form onSubmit={(e) => e.preventDefault()}>
      <label htmlFor="t">Tags</label>
      <TagInput
        id="t"
        handleRef={handle}
        onPendingChange={(p) => {
          seen.pending = p
        }} value={tags} onChange={(next) => {
          seen.tags = next
          setTags(next)
        }} />
    </form>
  )
}

function setup(initial: string[] = []) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  seen.tags = initial
  const user = userEvent.setup()
  const utils = render(
    <QueryClientProvider client={queryClient}>
      <Host initial={initial} />
    </QueryClientProvider>,
  )
  return { user, ...utils }
}

const input = () => screen.getByRole('combobox', { name: 'Tags' })
const chips = () => screen.queryAllByRole('button', { name: /^Remove tag / }).map((b) => b.getAttribute('aria-label')?.replace('Remove tag ', ''))

describe('TagInput adds and removes (UIMF-AC1)', () => {
  it('Enter adds the typed text as a normalized chip and clears the input', async () => {
    const { user } = setup()
    await user.type(input(), '  Front   END {Enter}')
    expect(seen.tags).toEqual(['front end'])
    expect(input()).toHaveValue('')
    expect(chips()).toEqual(['front end'])
  })

  it('Enter in the field does not submit the form', async () => {
    const submit = vi.fn((e: Event) => e.preventDefault())
    const { user, container } = setup()
    container.querySelector('form')?.addEventListener('submit', submit)
    await user.type(input(), 'debug{Enter}{Enter}')
    expect(submit).not.toHaveBeenCalled()
  })

  it('a comma adds the text before it', async () => {
    const { user } = setup()
    await user.type(input(), 'debug,front')
    expect(seen.tags).toEqual(['debug'])
    expect(input()).toHaveValue('front')
  })

  it('pasting "a, b, c" adds three chips', async () => {
    const { user } = setup()
    await user.click(input())
    await user.paste('a, b, c')
    expect(seen.tags).toEqual(['a', 'b', 'c'])
    expect(input()).toHaveValue('')
  })

  it('Backspace on an empty input removes the last chip; on text it only edits the text', async () => {
    const { user } = setup(['one', 'two'])
    await user.type(input(), 'x{Backspace}')
    expect(seen.tags).toEqual(['one', 'two'])
    await user.keyboard('{Backspace}')
    expect(seen.tags).toEqual(['one'])
  })

  it('the × named "Remove tag debug" removes that chip', async () => {
    const { user } = setup(['debug', 'test'])
    await user.click(screen.getByRole('button', { name: 'Remove tag debug' }))
    expect(seen.tags).toEqual(['test'])
  })
})

describe('TagInput suggestions', () => {
  function seed() {
    db.add({ id: 'a', tags: ['debug', 'frontend'] })
    db.add({ id: 'b', tags: ['debug'] })
    db.add({ id: 'c', tags: ['test'] })
  }

  it('lists matching tags with their counts and a click adds one', async () => {
    seed()
    const { user } = setup()
    await user.type(input(), 'deb')
    const option = await screen.findByRole('option', { name: /debug/ })
    expect(option).toHaveTextContent('debug')
    expect(option).toHaveTextContent('2')
    await user.click(option)
    expect(seen.tags).toEqual(['debug'])
    expect(input()).toHaveValue('')
  })

  it("suggestions offer the task and domain vocabulary next to the user's own tags", async () => {
    seed()
    const { user } = setup()
    await user.type(input(), 'de')
    await screen.findByRole('option', { name: /debug/ })
    const labels = screen.getAllByRole('option').map((o) => o.querySelector('span')?.textContent)
    // Own tags first (with a count), then the tasks, then the domains; a name already listed is not repeated.
    expect(labels).toEqual(['debug', 'design', 'deploy', 'devops', 'Create "de"'])
    expect(screen.getByRole('option', { name: /debug/ })).toHaveTextContent('2')
    expect(screen.getByRole('option', { name: /design/ })).not.toHaveTextContent(/\d/)
    await user.click(screen.getByRole('option', { name: /devops/ }))
    expect(seen.tags).toEqual(['devops'])
  })

  it('arrow keys move the highlight and Enter picks it; aria follows', async () => {
    seed()
    const { user } = setup()
    await user.type(input(), 'e')
    await screen.findByRole('option', { name: /debug/ })
    expect(input()).toHaveAttribute('aria-expanded', 'true')
    const list = screen.getByRole('listbox')
    expect(input()).toHaveAttribute('aria-controls', list.id)
    await user.keyboard('{ArrowDown}')
    const first = within(list).getAllByRole('option')[0]
    expect(input()).toHaveAttribute('aria-activedescendant', first.id)
    expect(first).toHaveAttribute('aria-selected', 'true')
    await user.keyboard('{ArrowDown}{ArrowUp}{Enter}')
    expect(seen.tags).toHaveLength(1)
  })

  it('F3: the highlighted option is scrolled into view on arrow keys', async () => {
    seed()
    const { user } = setup()
    const scroll = vi.spyOn(Element.prototype, 'scrollIntoView').mockImplementation(() => {})
    await user.type(input(), 'e')
    await screen.findByRole('option', { name: /debug/ })
    scroll.mockClear()
    await user.keyboard('{ArrowDown}')
    const options = within(screen.getByRole('listbox')).getAllByRole('option')
    expect(scroll).toHaveBeenCalledWith({ block: 'nearest' })
    expect(scroll.mock.contexts.at(-1)).toBe(options[0])
    scroll.mockRestore()
  })

  it('offers Create "xyz" (normalized) only when there is no exact match, and Enter on it adds the text', async () => {
    seed()
    const { user } = setup()
    await user.type(input(), 'Debug')
    await screen.findByRole('option', { name: /debug/ })
    expect(screen.queryByRole('option', { name: /Create/ })).not.toBeInTheDocument()
    await user.clear(input())
    await user.type(input(), ' New  Tag ')
    expect(await screen.findByRole('option', { name: 'Create "new tag"' })).toBeInTheDocument()
    expect(screen.getByText('No matching tags. Press Enter to add it.')).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')
    expect(seen.tags).toEqual(['new tag'])
  })

  it('does not suggest a tag that is already added', async () => {
    seed()
    const { user } = setup(['debug'])
    await user.type(input(), 'deb')
    await waitFor(() => expect(screen.queryByText('Loading tags…')).not.toBeInTheDocument())
    expect(screen.queryByRole('option', { name: /^debug/ })).not.toBeInTheDocument()
  })

  it('Esc closes the list first, then clears the text', async () => {
    seed()
    const { user } = setup()
    await user.type(input(), 'deb')
    await screen.findByRole('listbox')
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument()
    expect(input()).toHaveValue('deb')
    expect(input()).toHaveAttribute('aria-expanded', 'false')
    await user.keyboard('{Escape}')
    expect(input()).toHaveValue('')
  })

  it('says so when the suggestions cannot load, and typing still works', async () => {
    db.fail('list')
    const { user } = setup()
    await user.type(input(), 'ab')
    expect(await screen.findByText("Couldn't load tags. You can still type one.")).toBeInTheDocument()
    await user.keyboard('{Enter}')
    expect(seen.tags).toEqual(['ab'])
  })
})

describe('TagInput limits and messages', () => {
  it('a tag over 32 characters gets the message, keeps the text and adds no chip', async () => {
    const { user } = setup()
    await user.click(input())
    await user.paste('a'.repeat(TAG_MAX_LENGTH + 1))
    await user.keyboard('{Enter}')
    expect(await screen.findByText(TAG_TOO_LONG)).toBeInTheDocument()
    expect(seen.tags).toEqual([])
    expect(input()).toHaveValue('a'.repeat(TAG_MAX_LENGTH + 1))
    expect(input()).toHaveAttribute('aria-invalid', 'true')
  })

  it('a duplicate gets its message', async () => {
    const { user } = setup(['debug'])
    await user.type(input(), 'DEBUG{Enter}')
    expect(await screen.findByText(TAG_DUPLICATE('debug'))).toBeInTheDocument()
    expect(seen.tags).toEqual(['debug'])
  })

  it('the 11th tag is refused with the limit message and the input stays usable', async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `t${i}`)
    const { user } = setup(ten)
    expect(input()).toBeEnabled()
    expect(screen.getByText(TAGS_LIMIT)).toBeInTheDocument()
    await user.type(input(), 'extra{Enter}')
    expect(seen.tags).toEqual(ten)
    expect(input()).toHaveFocus()
  })

  it('the message clears when the text changes', async () => {
    const { user } = setup(['debug'])
    await user.type(input(), 'debug{Enter}')
    await screen.findByText(TAG_DUPLICATE('debug'))
    await user.type(input(), 'x')
    expect(screen.queryByText(TAG_DUPLICATE('debug'))).not.toBeInTheDocument()
  })

  it('the counter shows from 8 of 10', () => {
    setup(Array.from({ length: 7 }, (_, i) => `t${i}`))
    expect(screen.queryByText('7/10')).not.toBeInTheDocument()
  })

  it('the counter shows 8/10 at eight tags', () => {
    setup(Array.from({ length: 8 }, (_, i) => `t${i}`))
    expect(screen.getByText('8/10')).toBeInTheDocument()
  })

  it('shows the placeholder and hint', () => {
    setup()
    expect(input()).toHaveAttribute('placeholder', 'Add a tag')
    expect(screen.getByText('Up to 10 words like debug or front-end. Use them to filter the list.')).toBeInTheDocument()
  })
})

describe('TagInput pending text (FL1a)', () => {
  it('leaving the field commits the text like Enter', async () => {
    const { user } = setup()
    await user.type(input(), 'Debug')
    expect(seen.pending).toBe(true)
    await user.tab()
    expect(seen.tags).toEqual(['debug'])
    expect(input()).toHaveValue('')
    expect(seen.pending).toBe(false)
  })

  it('leaving with a duplicate drops the text and says so', async () => {
    const { user } = setup(['debug'])
    await user.type(input(), 'debug')
    await user.tab()
    expect(input()).toHaveValue('')
    expect(seen.tags).toEqual(['debug'])
    expect(screen.getByText(TAG_DUPLICATE('debug'))).toBeInTheDocument()
  })

  it('leaving with an invalid tag keeps the text and shows the error', async () => {
    const { user } = setup()
    await user.click(input())
    await user.paste('a'.repeat(TAG_MAX_LENGTH + 1))
    await user.tab()
    expect(input()).toHaveValue('a'.repeat(TAG_MAX_LENGTH + 1))
    expect(screen.getByText(TAG_TOO_LONG)).toBeInTheDocument()
  })

  it('flush() commits pending text for a submit: ok for valid and duplicate, not ok for invalid (and focuses the field)', async () => {
    const { user } = setup(['debug'])
    await user.type(input(), 'new')
    let result = { ok: false, tags: [] as string[] }
    act(() => {
      act(() => {
      result = handle.current!.flush()
    })
    })
    expect(result).toEqual({ ok: true, tags: ['debug', 'new'] })
    await user.type(input(), 'debug')
    act(() => {
      result = handle.current!.flush()
    })
    expect(result).toEqual({ ok: true, tags: ['debug', 'new'] })
    await user.click(input())
    await user.paste('a'.repeat(TAG_MAX_LENGTH + 1))
    act(() => {
      result = handle.current!.flush()
    })
    expect(result.ok).toBe(false)
    expect(input()).toHaveFocus()
    expect(screen.getByText(TAG_TOO_LONG)).toBeInTheDocument()
  })

  it('flush() with no text is ok and changes nothing', () => {
    setup(['debug'])
    let result = { ok: false, tags: [] as string[] }
    act(() => {
      result = handle.current!.flush()
    })
    expect(result).toEqual({ ok: true, tags: ['debug'] })
  })
})
