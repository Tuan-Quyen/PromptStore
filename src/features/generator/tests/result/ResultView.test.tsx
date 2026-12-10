import { screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GenerationResult } from '@shared/generator'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { ResultView, type ResultViewProps } from '../../ResultView'
import { FEATURE, GITHUB, makeResult, renderWithApp } from './harness'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }))

function props(over: Partial<ResultViewProps> = {}): ResultViewProps {
  return {
    result: makeResult(),
    libraryItems: [],
    refining: false,
    canceling: false,
    turns: [],
    onRefine: vi.fn(),
    onCancelRefine: vi.fn(),
    onNewIdea: vi.fn(),
    ...over,
  }
}

const editor = () => screen.getByRole('textbox', { name: 'Prompt' }) as HTMLTextAreaElement
const panel = () => screen.getByRole('region', { name: 'Library items' })
const rowOf = (text: RegExp) => within(panel()).getByText(text).closest('li') as HTMLElement

let db: FakePromptsDb
beforeEach(() => {
  fakeSupabase.reset()
  db = createFakePromptsDb()
  db.install()
  db.categories.add('Other', { is_system: true })
})
afterEach(() => vi.restoreAllMocks())

describe('result view, one prompt body (LIB-AC25)', () => {
  it('shows one editor and its preview, with no file tree, kind badge or export', () => {
    renderWithApp(<ResultView {...props({ toolbarExtra: <button>Extra</button> })} />)
    expect(screen.getByRole('heading', { level: 1, name: 'my-result' })).toBeInTheDocument()
    expect(editor()).toHaveValue('# Prompt\n\nDo the thing.')
    expect(within(screen.getByRole('region', { name: 'Preview' })).getByRole('heading', { name: 'Prompt' })).toBeInTheDocument()
    expect(screen.getAllByRole('textbox', { name: 'Prompt' })).toHaveLength(1)
    expect(screen.queryByRole('tree')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /export|\.zip/i })).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Extra' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Save to store' })).toBeEnabled()
  })

  it('previews the edited text', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props({ result: makeResult('Reference A') })} />)
    await user.type(editor(), '!')
    expect(within(screen.getByRole('region', { name: 'Preview' })).getByText('Reference A!')).toBeInTheDocument()
  })

  it('New idea calls onNewIdea', async () => {
    const user = userEvent.setup()
    const p = props()
    renderWithApp(<ResultView {...p} />)
    await user.click(screen.getByRole('button', { name: 'New idea' }))
    expect(p.onNewIdea).toHaveBeenCalledOnce()
  })

  it('resets local edits when a new result arrives', async () => {
    const user = userEvent.setup()
    function Host() {
      const [result, setResult] = useState<GenerationResult>(makeResult())
      return (
        <>
          <button onClick={() => setResult(makeResult('Refined'))}>swap</button>
          <ResultView {...props({ result })} />
        </>
      )
    }
    renderWithApp(<Host />)
    await user.type(editor(), ' edited')
    await user.click(screen.getByRole('button', { name: 'swap' }))
    expect(editor()).toHaveValue('Refined')
  })
})

describe('Library items the prompt uses (GLIB)', () => {
  it('result lists only the Library items the prompt uses, or says none was used', () => {
    const result = makeResult('Run /technical-team:feature to build it.')
    renderWithApp(<ResultView {...props({ result, libraryItems: [FEATURE, GITHUB] })} />)
    const items = within(panel()).getAllByRole('listitem')
    expect(items).toHaveLength(1)
    expect(items[0]).toHaveTextContent('/technical-team:feature')
    expect(within(panel()).queryByText(/github/)).not.toBeInTheDocument()
    expect(within(panel()).queryByText('Not used')).not.toBeInTheDocument()
  })

  it('says "No Library item used" when the prompt uses none, also with a Library of items', () => {
    renderWithApp(<ResultView {...props({ libraryItems: [FEATURE, GITHUB] })} />)
    expect(within(panel()).getByText('No Library item used')).toBeInTheDocument()
    expect(within(panel()).queryAllByRole('listitem')).toHaveLength(0)
  })

  it('says so with an empty Library', () => {
    renderWithApp(<ResultView {...props()} />)
    expect(within(panel()).getByText('No Library item used')).toBeInTheDocument()
  })

  it('recomputes from the edited text', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props({ result: makeResult('Run /technical-team:feature'), libraryItems: [FEATURE, GITHUB] })} />)
    await user.type(editor(), '{Enter}Use the "github" skill.')
    expect(within(panel()).getAllByRole('listitem')).toHaveLength(2)
    await user.clear(editor())
    await user.type(editor(), 'nothing here')
    expect(within(panel()).getByText('No Library item used')).toBeInTheDocument()
  })

  it('applies the boundary rule: a longer name does not use the shorter reference', () => {
    const item = { ...FEATURE, plugin: 'p' }
    renderWithApp(<ResultView {...props({ result: makeResult('Run /p:feature-dev now'), libraryItems: [item] })} />)
    expect(within(panel()).getByText('No Library item used')).toBeInTheDocument()
  })

  it('keeps the panel while a refine turn runs', () => {
    renderWithApp(
      <ResultView {...props({ result: makeResult('Run /technical-team:feature'), libraryItems: [FEATURE], refining: true })} />,
    )
    expect(rowOf(/\/technical-team:feature/)).toBeInTheDocument()
  })
})

describe('refine (PROM-AC37, AC40)', () => {
  it('sends the message with the current edited text as the one file', async () => {
    const user = userEvent.setup()
    const p = props()
    renderWithApp(<ResultView {...p} />)
    await user.type(editor(), ' more')
    await user.type(screen.getByRole('textbox', { name: 'Refine message' }), 'shorter')
    await user.click(screen.getByRole('button', { name: 'Send' }))
    expect(p.onRefine).toHaveBeenCalledWith('shorter', [{ path: 'prompt.md', content: '# Prompt\n\nDo the thing. more' }])
  })

  it('locks the editor and Save while refining; Cancel calls onCancelRefine', async () => {
    const user = userEvent.setup()
    const p = props({ refining: true })
    renderWithApp(<ResultView {...p} />)
    expect(editor()).toHaveAttribute('readonly')
    expect(screen.getByRole('button', { name: 'Save to store' })).toBeDisabled()
    expect(screen.getByRole('status')).toHaveTextContent('Applying your changes…')
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(p.onCancelRefine).toHaveBeenCalledOnce()
  })

  it('shows the error slot in the chat panel', () => {
    renderWithApp(<ResultView {...props({ refineError: <div role="alert">Claude returned an error.</div> })} />)
    expect(within(screen.getByRole('region', { name: 'Refine' })).getByRole('alert')).toHaveTextContent('Claude returned an error.')
  })
})

describe('save entry', () => {
  it('saves the edited text under the result name, with the refs of the used items', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props({ result: makeResult('Run /technical-team:feature'), libraryItems: [FEATURE, GITHUB] })} />)
    await user.type(editor(), ' edit')
    await user.click(screen.getByRole('button', { name: 'Save to store' }))
    const dialog = await screen.findByRole('dialog', { name: 'Save to store' })
    expect(within(dialog).getByLabelText('Title')).toHaveValue('my-result')
    const save = within(dialog).getByRole('button', { name: 'Save to store' })
    await vi.waitFor(() => expect(save).toBeEnabled())
    await user.click(save)
    await vi.waitFor(() => expect(db.sent).toHaveLength(1))
    expect(db.sent[0].payload).toEqual({
      title: 'my-result',
      description: '',
      category_id: expect.any(String),
      is_template: false,
      content: 'Run /technical-team:feature edit',
      refs: [{ type: 'command', plugin: 'technical-team', name: 'feature' }],
      tags: [],
    })
  })
})
