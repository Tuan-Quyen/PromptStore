import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import type { ResolvedSupabaseConfig } from '@/lib/connection/supabaseConfig'
import { SupabaseConnectionView } from './SupabaseConnectionView'
import type { SupabaseProbeState } from './useSupabaseProbe'

const saved: ResolvedSupabaseConfig = {
  url: 'https://abcd.supabase.co',
  publishableKey: 'sb_publishable_0123456789abcdefghijklmnopqrstuvwxyz',
  source: 'saved',
}

function renderView(
  probe: SupabaseProbeState = { state: 'connected' },
  config: ResolvedSupabaseConfig = saved,
  extra: { onOpenChange?: (open: boolean) => void; recheck?: () => void } = {},
) {
  const onOpenChange = extra.onOpenChange ?? vi.fn()
  const recheck = extra.recheck ?? vi.fn()
  render(
    <SupabaseConnectionView open onOpenChange={onOpenChange} config={config} probe={{ ...probe, recheck }} />,
  )
  return { onOpenChange, recheck }
}

describe('SupabaseConnectionView (view-only, signed in; UISET-AC7)', () => {
  it('shows status, project URL, the full unmasked key, the source and the sign-out note', () => {
    renderView()
    const dialog = screen.getByRole('dialog', { name: 'Supabase connection' })
    expect(within(dialog).getByText('https://abcd.supabase.co')).toBeInTheDocument()
    expect(within(dialog).getByText(saved.publishableKey)).toBeInTheDocument()
    expect(within(dialog).getByText('Saved in this browser')).toBeInTheDocument()
    expect(within(dialog).getByRole('status')).toHaveTextContent('Connected')
    expect(
      within(dialog).getByText('To change the project, sign out and use Settings on the sign-in screen.'),
    ).toBeInTheDocument()
  })

  it('names a build default source', () => {
    renderView({ state: 'connected' }, { ...saved, source: 'default' })
    expect(screen.getByText('Build default')).toBeInTheDocument()
    expect(screen.queryByText('Saved in this browser')).not.toBeInTheDocument()
  })

  it('has no inputs and only Check again and Close (no edit, disconnect or forget)', () => {
    renderView()
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument()
    expect(within(dialog).getAllByRole('button').map((b) => b.textContent)).toEqual(['Check again', 'Close'])
  })

  it('Check again re-runs the probe; Close asks to close', async () => {
    const { onOpenChange, recheck } = renderView()
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    expect(recheck).toHaveBeenCalledTimes(1)
    await userEvent.click(screen.getByRole('button', { name: 'Close' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('shows Checking… while the probe runs and disables Check again', () => {
    renderView({ state: 'checking' })
    expect(screen.getByRole('status')).toHaveTextContent('Checking…')
    expect(screen.getByRole('button', { name: 'Check again' })).toBeDisabled()
  })

  it.each([
    [{ state: 'error', failure: 'invalid_key' }, 'Supabase rejected the key.'],
    [{ state: 'error', failure: 'timeout' }, "abcd.supabase.co didn't answer in 10 s. Try again."],
    [{ state: 'error', failure: 'unreachable' }, "Couldn't reach abcd.supabase.co. Check your connection."],
    [{ state: 'error', failure: 'unexpected' }, 'Supabase answered with an error. Try again.'],
  ] as [SupabaseProbeState, string][])('probe failure %j shows its message and keeps Check again', (probe, text) => {
    renderView(probe)
    expect(screen.getByRole('status')).toHaveTextContent(text)
    expect(screen.getByRole('button', { name: 'Check again' })).toBeEnabled()
  })
})
