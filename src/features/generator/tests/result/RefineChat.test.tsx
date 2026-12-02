import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { Message } from '@shared/generator'
import { RefineChat, refineTurns, type RefineTurn } from '../../RefineChat'

type ChatProps = ComponentProps<typeof RefineChat>

const turn = (message: string): RefineTurn => ({ message, at: `t-${message}` })

function setup(over: Partial<ChatProps> = {}) {
  const onSend = vi.fn()
  const onCancel = vi.fn()
  const base: ChatProps = { turns: [], running: false, canceling: false, onSend, onCancel }
  const utils = render(<RefineChat {...base} {...over} />)
  const rerender = (next: Partial<ChatProps>) => utils.rerender(<RefineChat {...base} {...over} {...next} />)
  return { onSend, onCancel, rerender }
}
const box = () => screen.getByRole('textbox', { name: 'Refine message' }) as HTMLTextAreaElement

describe('RefineChat', () => {
  it('lists past turns in a polite log', () => {
    setup({ turns: [turn('shorter'), turn('formal')] })
    const log = screen.getByRole('log')
    expect(log).toHaveAttribute('aria-live', 'polite')
    expect(log).toHaveTextContent('shorter')
    expect(log).toHaveTextContent('Updated the prompt')
  })

  it('does not send an empty or blank message', async () => {
    const user = userEvent.setup()
    const { onSend } = setup()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.type(box(), '   ')
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(onSend).not.toHaveBeenCalled()
  })

  it('sends on Ctrl+Enter and has the placeholder', async () => {
    const user = userEvent.setup()
    const { onSend } = setup()
    expect(box()).toHaveAttribute('placeholder', 'Describe what to change, e.g. shorter')
    await user.type(box(), 'shorter')
    await user.keyboard('{Control>}{Enter}{/Control}')
    expect(onSend).toHaveBeenCalledWith('shorter')
  })

  it('refuses a message over 4000 characters', async () => {
    const user = userEvent.setup()
    setup()
    await user.click(box())
    await user.paste('x'.repeat(4001))
    expect(screen.getByText('Use 4,000 characters or fewer')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Send' })).toBeDisabled()
  })

  it('keeps the text after a failed turn and clears it when a new turn appears', async () => {
    const user = userEvent.setup()
    const { rerender } = setup()
    await user.type(box(), 'shorter')
    rerender({ running: true })
    expect(screen.getByRole('status')).toHaveTextContent('Applying your changes…')
    expect(box()).toHaveValue('shorter')
    rerender({ running: false, error: <div role="alert">failed</div> })
    expect(screen.getByRole('alert')).toHaveTextContent('failed')
    expect(box()).toHaveValue('shorter')
    rerender({ running: false, turns: [turn('shorter')] })
    expect(box()).toHaveValue('')
  })

  it('offers Cancel while running and disables it once canceling', async () => {
    const user = userEvent.setup()
    const { onCancel, rerender } = setup({ running: true })
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onCancel).toHaveBeenCalledOnce()
    rerender({ running: true, canceling: true })
    expect(screen.getByRole('button', { name: 'Canceling…' })).toBeDisabled()
  })
})

describe('refineTurns', () => {
  const msg = (role: Message['role'], step: Message['step'], payload: unknown, at: string): Message => ({
    role,
    step,
    payload: payload as Message['payload'],
    at,
  })

  it('pairs refine user and assistant messages and skips the rest', () => {
    const turns = refineTurns([
      msg('user', 'clarify', { answers: [] }, 't0'),
      msg('assistant', 'clarify', {}, 't1'),
      msg('user', 'generate', { answers: [] }, 't2'),
      msg('assistant', 'generate', { files: [{}] }, 't3'),
      msg('user', 'refine', { message: 'shorter', files: [] }, 't4'),
      msg('assistant', 'refine', { files: [{}, {}] }, 't5'),
      msg('user', 'refine', { message: 'pending', files: [] }, 't6'),
    ])
    expect(turns).toEqual([{ message: 'shorter', at: 't4' }])
  })
})
