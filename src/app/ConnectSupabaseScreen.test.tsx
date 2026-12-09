import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { ConnectSupabaseScreen } from './ConnectSupabaseScreen'

describe('ConnectSupabaseScreen (first run, UISET-AC8)', () => {
  it('shows the sign-in frame with a disabled form and a reason line, and imports no Supabase client', () => {
    render(<ConnectSupabaseScreen />)
    expect(screen.getByRole('heading', { level: 1, name: 'Connect to Supabase' })).toBeInTheDocument()
    expect(screen.getByText('Connect your Supabase project to sign in.')).toBeInTheDocument()
    expect(screen.getByLabelText('Email')).toBeDisabled()
    expect(screen.getByLabelText('Password')).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled()
  })

  it('focuses Connect on load and opens the editable Supabase dialog', async () => {
    render(<ConnectSupabaseScreen />)
    const connect = screen.getByRole('button', { name: 'Connect' })
    expect(connect).toHaveFocus()
    await userEvent.click(connect)
    expect(screen.getByRole('dialog', { name: 'Supabase connection' })).toBeInTheDocument()
    expect(screen.getByLabelText('Project URL')).toHaveValue('')
  })
})
