import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SUPABASE_STORAGE_KEY } from '@/lib/connection/supabaseConfig'
import { SupabaseConnectDialog } from './SupabaseConnectDialog'

beforeEach(() => localStorage.clear())

const saved = { url: 'https://abcd.supabase.co', publishableKey: 'sb_publishable_abc', source: 'saved' as const }

describe('SupabaseConnectDialog (edit mode)', () => {
  it('renders the title, description and prefilled fields when open; nothing when closed', () => {
    const { rerender } = render(<SupabaseConnectDialog open onOpenChange={vi.fn()} initial={saved} />)
    expect(screen.getByRole('dialog', { name: 'Supabase connection' })).toBeInTheDocument()
    expect(screen.getByText('Prompt Store keeps your prompts in your Supabase project.')).toBeInTheDocument()
    expect(screen.getByLabelText('Project URL')).toHaveValue(saved.url)
    rerender(<SupabaseConnectDialog open={false} onOpenChange={vi.fn()} initial={saved} />)
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Cancel closes it', async () => {
    const onOpenChange = vi.fn()
    render(<SupabaseConnectDialog open onOpenChange={onOpenChange} initial={saved} />)
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('a good Connect saves and reloads the page (UISET-AC7)', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 200 })))
    const reload = vi.fn()
    render(<SupabaseConnectDialog open onOpenChange={vi.fn()} initial={saved} reload={reload} />)
    await userEvent.click(screen.getByRole('button', { name: 'Connect' }))
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    vi.unstubAllGlobals()
  })

  it('Forget saved connection shows only for a saved source; it clears storage and reloads', async () => {
    localStorage.setItem(SUPABASE_STORAGE_KEY, JSON.stringify({ url: saved.url, publishableKey: saved.publishableKey }))
    const reload = vi.fn()
    const { rerender } = render(<SupabaseConnectDialog open onOpenChange={vi.fn()} initial={saved} reload={reload} />)
    await userEvent.click(screen.getByRole('button', { name: 'Forget saved connection' }))
    expect(localStorage.getItem(SUPABASE_STORAGE_KEY)).toBeNull()
    expect(reload).toHaveBeenCalledTimes(1)
    rerender(
      <SupabaseConnectDialog open onOpenChange={vi.fn()} initial={{ ...saved, source: 'default' }} reload={reload} />,
    )
    expect(screen.queryByRole('button', { name: 'Forget saved connection' })).not.toBeInTheDocument()
  })

  it('with no initial config (first run) it has empty fields and no Forget', () => {
    render(<SupabaseConnectDialog open onOpenChange={vi.fn()} initial={null} />)
    expect(screen.getByLabelText('Project URL')).toHaveValue('')
    expect(screen.queryByRole('button', { name: 'Forget saved connection' })).not.toBeInTheDocument()
  })
})
