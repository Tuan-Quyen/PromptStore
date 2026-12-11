import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { describe, expect, it, vi } from 'vitest'
import type { PromptListItem } from './api'
import { PromptCard } from './PromptCard'

vi.mock('@/lib/supabase', () => ({ supabase: {} }))
vi.mock('./useMissingRefs', () => ({ useMissingRefs: () => 0 }))

const prompt = {
  id: 'p1',
  title: 'SEO brief',
  description: null,
  content: 'Write a brief',
  is_favorite: false,
  is_template: false,
  category_id: null,
  refs: [],
  updated_at: '2026-12-01T00:00:00Z',
} as unknown as PromptListItem

function renderCard(selected = false) {
  const onToggleFavorite = vi.fn()
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>
        <PromptCard
          prompt={prompt}
          categoryName="Writing"
          selection={{ selected, anySelected: selected, onSelect: vi.fn() }}
          onToggleFavorite={onToggleFavorite}
          onDelete={vi.fn()}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  const card = screen.getByRole('heading', { name: 'SEO brief' }).closest('[data-slot="card"]') as HTMLElement
  return { card, onToggleFavorite }
}

describe('PromptCard icon colours and hover ripple (UISET-AC5, AC6)', () => {
  it('is a ripple host that does not clip its focus ring; hover spreads one circle', async () => {
    const { card } = renderCard()
    expect(card).toHaveClass('relative', 'isolate')
    expect(card).not.toHaveClass('overflow-hidden')
    expect(card.querySelector('[data-ripple-layer]')).not.toBeNull()
    await userEvent.hover(card)
    expect(card.querySelectorAll('[data-ripple-circle]')).toHaveLength(1)
  })

  it('a selected card has no ripple', () => {
    const { card } = renderCard(true)
    expect(card.querySelector('[data-ripple-layer]')).toBeNull()
  })

  it('the heart toggle still works and the category folder is amber', async () => {
    const { card, onToggleFavorite } = renderCard()
    await userEvent.click(screen.getByRole('button', { name: 'Add "SEO brief" to favorites' }))
    expect(onToggleFavorite).toHaveBeenCalledWith(prompt, true)
    expect(card.querySelector('.lucide-folder')).toHaveClass('text-icon-amber')
  })
})

describe('PromptCard icons play on hover (VIVID-T2)', () => {
  const PLAY = 'icon-play-hover'

  it('the folder, the ellipsis and the badge icons carry icon-play-hover; the heart too (it keeps its press pop)', () => {
    const rich = { ...prompt, is_template: true, source_session_id: 's1', refs: [{ type: 'skill', plugin: '', name: 'x' }] } as unknown as PromptListItem
    render(
      <QueryClientProvider client={new QueryClient()}>
        <MemoryRouter>
          <PromptCard
            prompt={rich}
            categoryName="Writing"
            selection={{ selected: false, anySelected: false, onSelect: vi.fn() }}
            onToggleFavorite={vi.fn()}
            onDelete={vi.fn()}
          />
        </MemoryRouter>
      </QueryClientProvider>,
    )
    const card = screen.getByRole('heading', { name: 'SEO brief' }).closest('[data-slot="card"]') as HTMLElement
    for (const name of ['folder', 'braces', 'bot', 'library']) {
      expect(card.querySelector(`.lucide-${name}`), name).toHaveClass(PLAY)
    }
    expect(screen.getByRole('button', { name: 'More actions for "SEO brief"' }).querySelector('svg')).toHaveClass(PLAY)
    expect(screen.getByRole('button', { name: 'Add "SEO brief" to favorites' }).querySelector('svg')).toHaveClass(PLAY)
  })

  it('the menu items Edit and Delete icons carry icon-play-hover', async () => {
    renderCard()
    await userEvent.click(screen.getByRole('button', { name: 'More actions for "SEO brief"' }))
    for (const name of ['Edit', 'Delete']) {
      expect((await screen.findByRole('menuitem', { name })).querySelector('svg'), name).toHaveClass(PLAY)
    }
  })
})
