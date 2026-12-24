import { fireEvent, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dictionary } from '@shared/dictionary'
import type { GenerationResult } from '@shared/generator'
import { loadDictionary } from '@/features/dictionary/api'
import { fakeSupabase } from '@/features/auth/fakeSupabase'
import { createFakePromptsDb, type FakePromptsDb } from '@/features/prompts/fakePromptsDb'
import { ResultView, type ResultViewProps } from '../../ResultView'
import { MCP, PLUGIN, PLUGIN_SKILL, SKILL, makeResult, renderWithApp } from './harness'

vi.mock('@/lib/supabase', async () => ({ supabase: (await import('@/features/auth/fakeSupabase')).fakeSupabase }))
// The meanings come from the cached dictionary, patched at its read boundary.
vi.mock('@/features/dictionary/api', () => ({ loadDictionary: vi.fn() }))
const loadMock = vi.mocked(loadDictionary)
const kw = (keyword: string) => ({ keyword, meaning: `Nghĩa của ${keyword}`, note: `Ghi chú của ${keyword}` })
const DICT: Dictionary = {
  domains: [
    { slug: 'core-technical', name: 'Core technical', group: 'Technical', core: [], sections: [{ name: 'Data', keywords: [kw('Index')] }] },
    { slug: 'databases', name: 'Databases', group: 'Technical', core: [], sections: [{ name: 'Engines', keywords: [kw('PostgreSQL')] }] },
  ],
}
vi.mock('sonner', () => ({ toast: { error: vi.fn(), success: vi.fn() }, Toaster: () => null }))

function props(over: Partial<ResultViewProps> = {}): ResultViewProps {
  return {
    result: makeResult(),
    links: [],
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

let db: FakePromptsDb
beforeEach(() => {
  fakeSupabase.reset()
  loadMock.mockReset()
  loadMock.mockResolvedValue(DICT)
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

describe('no Keywords used section (DICT-AC13)', () => {
  it('shows no chips, meanings, Remove from prompt or unavailable note, even when keywords are handed over', async () => {
    renderWithApp(<ResultView {...({ ...props(), keywords: [{ domain: 'Databases', keyword: 'PostgreSQL' }], keywordsUnavailable: true } as ResultViewProps)} />)
    expect(screen.queryByRole('region', { name: 'Keywords used' })).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Keywords used' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'PostgreSQL' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Remove from prompt' })).not.toBeInTheDocument()
    expect(screen.queryByText(/Keywords couldn't be added/)).not.toBeInTheDocument()
    expect(screen.queryByText('No keywords in this prompt.')).not.toBeInTheDocument()
    expect(loadMock).not.toHaveBeenCalled()
  })
})

describe('Installed tools used (DICT-AC4)', () => {
  const content = 'Use the Skill tool: github\nUse the plugin: technical-team\nUse the MCP server: postgres\n\n# Prompt\n\nDo the thing.'
  const section = () => screen.getByRole('region', { name: 'Installed tools used' })

  it('lists one row per call line that is in the text: the line in mono and Remove', () => {
    renderWithApp(<ResultView {...props({ result: makeResult(content), links: [SKILL, PLUGIN, MCP, PLUGIN_SKILL] })} />)
    expect(within(section()).getByRole('heading', { level: 2, name: 'Installed tools used' })).toBeInTheDocument()
    const rows = within(section()).getAllByRole('listitem')
    expect(rows.map((r) => r.querySelector('code')?.textContent)).toEqual(['Use the Skill tool: github', 'Use the plugin: technical-team', 'Use the MCP server: postgres'])
    expect(within(section()).getByRole('button', { name: 'Remove github' })).toBeInTheDocument()
  })

  it('nothing matched: the whole section is hidden', () => {
    renderWithApp(<ResultView {...props()} />)
    expect(screen.queryByRole('region', { name: 'Installed tools used' })).not.toBeInTheDocument()
  })

  it('Remove deletes that line from the text at once, with no refine call, and the row leaves', async () => {
    const user = userEvent.setup()
    const p = props({ result: makeResult(content), links: [SKILL, PLUGIN, MCP] })
    renderWithApp(<ResultView {...p} />)
    await user.click(within(section()).getByRole('button', { name: 'Remove technical-team' }))
    expect(editor()).toHaveValue('Use the Skill tool: github\nUse the MCP server: postgres\n\n# Prompt\n\nDo the thing.')
    expect(within(section()).getAllByRole('listitem')).toHaveLength(2)
    expect(p.onRefine).not.toHaveBeenCalled()
  })

  it('a line deleted by hand leaves the list; the last Remove drops the blank line and the section', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props({ result: makeResult('Use the Skill tool: github\n\nBody'), links: [SKILL] })} />)
    await user.click(within(section()).getByRole('button', { name: 'Remove github' }))
    expect(editor()).toHaveValue('Body')
    expect(screen.queryByRole('region', { name: 'Installed tools used' })).not.toBeInTheDocument()
  })

  it('Remove is disabled while a refine runs', () => {
    renderWithApp(<ResultView {...props({ result: makeResult(content), links: [SKILL], refining: true })} />)
    expect(within(section()).getByRole('button', { name: 'Remove github' })).toBeDisabled()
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
  it('saves the edited text under the result name, with the refs of the skill and MCP links and none for a plugin', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props({ result: makeResult('Use the Skill tool: github\nUse the MCP server: postgres\n\nBody'), links: [SKILL, PLUGIN, MCP] })} />)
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
      content: 'Use the Skill tool: github\nUse the MCP server: postgres\n\nBody edit',
      refs: [
        { type: 'skill', plugin: '', name: 'github' },
        { type: 'mcp', plugin: '', name: 'postgres' },
      ],
      tags: [],
    })
  })
})

describe('focus after Save to store closes (DESIGN.md:137)', () => {
  it('Esc, Cancel and a successful save return focus to Save to store', async () => {
    const user = userEvent.setup()
    renderWithApp(<ResultView {...props()} />)
    const opener = screen.getByRole('button', { name: 'Save to store' })
    const open = async () => {
      opener.focus()
      await user.keyboard('{Enter}')
      return screen.findByRole('dialog', { name: 'Save to store' })
    }
    const closed = async () => {
      await vi.waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      await vi.waitFor(() => expect(opener).toHaveFocus())
    }

    await open()
    await user.keyboard('{Escape}')
    await closed()

    await user.click(within(await open()).getByRole('button', { name: 'Cancel' }))
    await closed()

    await user.click(within(await open()).getByRole('button', { name: 'Close' }))
    await closed()

    const save = within(await open()).getByRole('button', { name: 'Save to store' })
    await vi.waitFor(() => expect(save).toBeEnabled())
    await user.click(save)
    await vi.waitFor(() => expect(db.sent).toHaveLength(1))
    await closed()
  })
})

describe('result view, length limit (I27)', () => {
  const MESSAGE = 'The prompt is too long. The limit is 100,000 characters. Delete some text to save it or ask for changes.'
  const setEditor = (length: number) => fireEvent.change(editor(), { target: { value: 'a'.repeat(length) } })

  it('over 100,000 characters disables Save and Send and names the limit; exactly 100,000 does not', async () => {
    const user = userEvent.setup()
    const onRefine = vi.fn()
    renderWithApp(<ResultView {...props({ onRefine })} />)
    const message = screen.getByRole('textbox', { name: 'Refine message' })
    await user.type(message, 'shorter')

    setEditor(100_001)
    expect(screen.getByRole('button', { name: 'Save to store' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(message, '{Control>}{Enter}{/Control}')
    expect(onRefine).not.toHaveBeenCalled()
    expect(screen.getByText(MESSAGE)).toBeInTheDocument()
    expect(editor()).toHaveAttribute('aria-invalid', 'true')
    expect(editor()).toHaveAccessibleDescription(MESSAGE)

    setEditor(100_000)
    expect(screen.queryByText(MESSAGE)).not.toBeInTheDocument()
    expect(editor()).toHaveAttribute('aria-invalid', 'false')
    expect(editor()).not.toHaveAttribute('aria-describedby')
    expect(screen.getByRole('button', { name: 'Save to store' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Send' })).toBeEnabled()
    await user.type(message, '{Control>}{Enter}{/Control}')
    expect(onRefine).toHaveBeenCalledTimes(1)
  }, 20_000)
})
