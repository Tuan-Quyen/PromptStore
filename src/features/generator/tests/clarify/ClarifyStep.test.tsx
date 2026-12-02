import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ClarifyResponse } from '@shared/generator'
import { ClarifyStep, type ClarifyStepProps } from '../../ClarifyStep'

const response: ClarifyResponse = {
  summary: 'A reviewer for pull requests.',
  assumptions: ['Reviews TypeScript only', 'Runs on request'],
  questions: [
    {
      id: 'q1',
      text: 'How strict should it be?',
      options: [
        { id: 'lenient', label: 'Lenient' },
        { id: 'strict', label: 'Strict' },
      ],
      recommendedOptionId: 'strict',
    },
    {
      id: 'q2',
      text: 'Which tone?',
      options: [
        { id: 'formal', label: 'Formal' },
        { id: 'casual', label: 'Casual' },
        { id: 'terse', label: 'Terse' },
      ],
      recommendedOptionId: 'casual',
    },
  ],
}

function renderStep(props: Partial<ClarifyStepProps> = {}) {
  const onContinue = vi.fn()
  const onGenerateNow = vi.fn()
  const all: ClarifyStepProps = { round: 1, response, busy: false, onContinue, onGenerateNow, ...props }
  const view = render(<ClarifyStep {...all} />)
  const rerender = (next: Partial<ClarifyStepProps>) => view.rerender(<ClarifyStep {...all} {...next} />)
  return { onContinue, onGenerateNow, rerender }
}

const question = (name: string) => screen.getByRole('group', { name })
const chip = (group: HTMLElement, name: string) => within(group).getByRole('radio', { name: new RegExp(name) })

describe('ClarifyStep (PROM-AC31)', () => {
  it('shows round, summary, assumptions and every question with the recommended chip preselected', () => {
    renderStep({ round: 2 })
    expect(screen.getByText('Round 2 of 3')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Summary' })).toBeInTheDocument()
    expect(screen.getByText('A reviewer for pull requests.')).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Assumptions' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Reviews TypeScript only',
      'Runs on request',
    ])
    const q1 = question('How strict should it be?')
    const q2 = question('Which tone?')
    expect(chip(q1, 'Strict')).toBeChecked()
    expect(chip(q1, 'Lenient')).not.toBeChecked()
    expect(chip(q2, 'Casual')).toBeChecked()
    expect(within(q1).getByText('Recommended')).toBeInTheDocument()
    expect(within(q2).getAllByText('Recommended')).toHaveLength(1)
    expect(screen.getAllByLabelText('Your own answer (optional)')).toHaveLength(2)
  })

  it('omits Assumptions when there are none and renders no questions (E12)', () => {
    renderStep({ response: { summary: 'Clear enough.', assumptions: [], questions: [] } })
    expect(screen.queryByRole('heading', { name: 'Assumptions' })).not.toBeInTheDocument()
    expect(screen.queryByRole('group')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Continue' })).toBeEnabled()
  })

  it('Continue sends the recommended options when nothing was touched (never blocked)', async () => {
    const user = userEvent.setup()
    const { onContinue, onGenerateNow } = renderStep()
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onContinue).toHaveBeenCalledWith([
      { questionId: 'q1', optionId: 'strict', freeText: null },
      { questionId: 'q2', optionId: 'casual', freeText: null },
    ])
    expect(onGenerateNow).not.toHaveBeenCalled()
  })

  it('sends the chosen chip together with the free text (PROM-D4)', async () => {
    const user = userEvent.setup()
    const { onContinue } = renderStep()
    await user.click(chip(question('How strict should it be?'), 'Lenient'))
    await user.type(within(question('Which tone?')).getByLabelText('Your own answer (optional)'), 'Warm but brief')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onContinue).toHaveBeenCalledWith([
      { questionId: 'q1', optionId: 'lenient', freeText: null },
      { questionId: 'q2', optionId: 'casual', freeText: 'Warm but brief' },
    ])
  })

  it('round 3 labels the primary button Generate (AC33)', async () => {
    const user = userEvent.setup()
    const { onContinue } = renderStep({ round: 3 })
    expect(screen.queryByRole('button', { name: 'Continue' })).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Generate' }))
    expect(onContinue).toHaveBeenCalledTimes(1)
  })

  it('Generate now sends the answers so far (AC34)', async () => {
    const user = userEvent.setup()
    const { onContinue, onGenerateNow } = renderStep()
    await user.click(chip(question('Which tone?'), 'Terse'))
    await user.click(screen.getByRole('button', { name: 'Generate now' }))
    expect(onGenerateNow).toHaveBeenCalledWith([
      { questionId: 'q1', optionId: 'strict', freeText: null },
      { questionId: 'q2', optionId: 'terse', freeText: null },
    ])
    expect(onContinue).not.toHaveBeenCalled()
  })

  it('busy disables both buttons and every input (E15)', () => {
    renderStep({ busy: true })
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Generate now' })).toBeDisabled()
    screen.getAllByRole('radio').forEach((r) => expect(r).toBeDisabled())
    screen.getAllByLabelText('Your own answer (optional)').forEach((i) => expect(i).toBeDisabled())
  })

  it('keeps answers across a busy cycle (cancel) but resets for a new round', async () => {
    const user = userEvent.setup()
    const { rerender, onContinue } = renderStep()
    await user.click(chip(question('How strict should it be?'), 'Lenient'))
    fireEvent.change(screen.getAllByLabelText('Your own answer (optional)')[0], { target: { value: 'keep me' } })

    rerender({ busy: true })
    rerender({ busy: false })
    expect(chip(question('How strict should it be?'), 'Lenient')).toBeChecked()
    expect(screen.getAllByLabelText('Your own answer (optional)')[0]).toHaveValue('keep me')

    rerender({ round: 2, response: { ...response, summary: 'Round two.' } })
    expect(screen.getByText('Round 2 of 3')).toBeInTheDocument()
    expect(chip(question('How strict should it be?'), 'Strict')).toBeChecked()
    expect(screen.getAllByLabelText('Your own answer (optional)')[0]).toHaveValue('')
    await user.click(screen.getByRole('button', { name: 'Continue' }))
    expect(onContinue).toHaveBeenCalledWith([
      { questionId: 'q1', optionId: 'strict', freeText: null },
      { questionId: 'q2', optionId: 'casual', freeText: null },
    ])
  })
})
