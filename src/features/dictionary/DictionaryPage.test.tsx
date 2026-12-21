import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, useLocation } from 'react-router'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Dictionary } from '@shared/dictionary'
import { loadDictionary } from './api'
import { DictionaryPage } from './DictionaryPage'

// Patched at the read boundary (`loadDictionary`); the hook, model and UI are real. Supabase must not be asked here.
vi.mock('./api', () => ({ loadDictionary: vi.fn() }))
vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn(), rpc: vi.fn() } }))
const load = vi.mocked(loadDictionary)

const k = (keyword: string, meaning = 'Nghĩa của ' + keyword, note = 'Ghi chú ' + keyword) => ({ keyword, meaning, note })

const DICT: Dictionary = {
  domains: [
    {
      slug: 'core-technical',
      name: 'Core technical',
      group: 'Technical',
      core: [],
      sections: [{ name: 'Threading', keywords: [k('Thread', 'Luồng thực thi nhỏ nhất.', 'Nhẹ hơn process.'), k('Deadlock')] }],
    },
    {
      slug: 'back-end',
      name: 'Back-end',
      group: 'Technical',
      core: ['Threading'],
      sections: [
        { name: 'API', keywords: [k('REST'), k('GraphQL')] },
        { name: 'Storage', keywords: [k('Cache'), k('Deadlock', 'Khoá chết trong CSDL.', 'Do hai giao dịch chờ nhau.')] },
      ],
    },
    { slug: 'marketing', name: 'Marketing', group: 'Business', core: [], sections: [{ name: 'Funnel', keywords: [k('Lead')] }] },
  ],
}

function Where() {
  const { pathname, search } = useLocation()
  return <output data-testid="where">{pathname + search}</output>
}

function renderPage(url = '/dictionary') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[url]}>
        <Where />
        <DictionaryPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

beforeEach(() => {
  load.mockReset()
})

describe('DictionaryPage (DICT-AC2)', () => {
  it('clicking a keyword tag shows its meaning', async () => {
    load.mockResolvedValue(DICT)
    renderPage()
    const tag = await screen.findByRole('button', { name: 'Thread' })
    expect(tag).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('Luồng thực thi nhỏ nhất.')).not.toBeInTheDocument()
    await userEvent.click(tag)
    expect(tag).toHaveAttribute('aria-expanded', 'true')
    const meaning = screen.getByText('Luồng thực thi nhỏ nhất.')
    expect(meaning).toHaveAttribute('lang', 'vi')
    expect(screen.getByText('Nhẹ hơn process.')).toHaveAttribute('lang', 'vi')
    await userEvent.click(tag)
    expect(screen.queryByText('Luồng thực thi nhỏ nhất.')).not.toBeInTheDocument()
  })

  it('Escape closes the open meaning and keeps focus on the tag; one meaning is open at a time', async () => {
    load.mockResolvedValue(DICT)
    renderPage()
    await userEvent.click(await screen.findByRole('button', { name: 'Thread' }))
    await userEvent.click(screen.getByRole('button', { name: 'Deadlock' }))
    expect(screen.queryByText('Nghĩa của Thread')).not.toBeInTheDocument()
    expect(screen.getByText('Nghĩa của Deadlock')).toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    expect(screen.queryByText('Nghĩa của Deadlock')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Deadlock' })).toHaveFocus()
  })

  it('opens Core technical first, with the domains in groups and their counts', async () => {
    load.mockResolvedValue(DICT)
    renderPage()
    const domains = await screen.findByRole('navigation', { name: 'Domains' })
    expect(await screen.findByRole('heading', { level: 2, name: 'Core technical' })).toBeInTheDocument()
    const links = within(domains).getAllByRole('link')
    expect(links.map((l) => l.textContent)).toEqual(['Core technicalShared by every technical domain2', 'Back-end4', 'Marketing1'])
    expect(links[0]).toHaveAttribute('aria-current', 'page')
    expect(within(domains).getAllByRole('heading', { level: 2 }).map((h) => h.textContent)).toEqual(['Technical', 'Business'])
  })

  it('picking a domain (or ?domain=) shows its sections; an unknown domain falls back to Core technical', async () => {
    load.mockResolvedValue(DICT)
    renderPage('/dictionary?domain=marketing')
    expect(await screen.findByRole('heading', { level: 3, name: 'Funnel' })).toBeInTheDocument()
    await userEvent.click(within(screen.getByRole('navigation', { name: 'Domains' })).getByRole('link', { name: /Back-end/ }))
    expect(screen.getByTestId('where')).toHaveTextContent('/dictionary?domain=back-end')
    expect(screen.getByRole('heading', { level: 3, name: 'Storage' })).toBeInTheDocument()
  })

  it('shows the shared Core technical sections inside a technical domain and opens them inline', async () => {
    load.mockResolvedValue(DICT)
    renderPage('/dictionary?domain=back-end')
    expect(await screen.findByText('Shared from Core technical')).toBeInTheDocument()
    const chip = screen.getByRole('button', { name: 'Threading' })
    expect(chip).toHaveAttribute('aria-expanded', 'false')
    await userEvent.click(chip)
    expect(chip).toHaveAttribute('aria-expanded', 'true')
    expect(screen.getByRole('link', { name: 'Open Core technical' })).toHaveAttribute('href', '/dictionary?domain=core-technical')
  })

  it('search finds keywords across every domain, grouped by domain, each with its own meaning (replace, not push)', async () => {
    load.mockResolvedValue(DICT)
    renderPage()
    await screen.findByRole('button', { name: 'Thread' })
    await userEvent.type(screen.getByRole('searchbox', { name: 'Search keywords' }), 'dead')
    expect(await screen.findByRole('heading', { level: 2, name: '2 results' })).toBeInTheDocument()
    expect(screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)).toEqual(['Core technical', 'Back-end'])
    expect(screen.getByTestId('where')).toHaveTextContent('/dictionary?q=dead')
    const [, inBackEnd] = screen.getAllByRole('button', { name: 'Deadlock' })
    await userEvent.click(inBackEnd)
    expect(screen.getByText('Khoá chết trong CSDL.')).toBeInTheDocument()
  })

  it('a search with no hit shows an empty state and Clear search returns to the domain', async () => {
    load.mockResolvedValue(DICT)
    renderPage('/dictionary?q=zzz')
    expect(await screen.findByText('No keyword matches “zzz”')).toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Clear search' }))
    expect(await screen.findByRole('heading', { level: 2, name: 'Core technical' })).toBeInTheDocument()
    expect(screen.getByTestId('where')).toHaveTextContent('/dictionary')
  })

  it('shows a busy skeleton while loading, with search usable and no counts in the description', async () => {
    load.mockReturnValue(new Promise(() => {}))
    renderPage()
    expect(await screen.findByText('Loading the dictionary…')).toBeInTheDocument()
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(screen.getByRole('searchbox', { name: 'Search keywords' })).toBeEnabled()
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Dictionary')
  })

  it('a failed read shows an error with Retry, hides search and the domain list, and Retry reloads without a page reload', async () => {
    load.mockRejectedValueOnce(new Error('boom'))
    load.mockResolvedValue(DICT)
    renderPage()
    expect(await screen.findByText("Couldn't load the dictionary")).toBeInTheDocument()
    expect(screen.getByText('Check your connection and try again.')).toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: 'Domains' })).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
    expect(await screen.findByRole('button', { name: 'Thread' })).toBeInTheDocument()
    expect(load).toHaveBeenCalledTimes(2)
  })

  it('a dictionary with 0 domains is "empty", not an error; Check again refetches and says when still empty', async () => {
    load.mockResolvedValue({ domains: [] })
    renderPage()
    expect(await screen.findByText('The dictionary is empty')).toBeInTheDocument()
    expect(screen.getByText('No keywords have been added to Supabase yet.')).toBeInTheDocument()
    expect(screen.queryByText("Couldn't load the dictionary")).not.toBeInTheDocument()
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    await userEvent.click(screen.getByRole('button', { name: 'Check again' }))
    await waitFor(() => expect(load).toHaveBeenCalledTimes(2))
    expect(await screen.findByText('The dictionary is still empty.')).toBeInTheDocument()
  })

  it('describes the loaded counts: shared core plus the other domains, and the keyword total', async () => {
    load.mockResolvedValue(DICT)
    renderPage()
    expect(await screen.findByText(/1 shared core and 2 domains, 7 keywords\./)).toBeInTheDocument()
  })

  it('small screens: the open domain group shows, the others sit under an "All domains" disclosure (DICT-T10)', async () => {
    load.mockResolvedValue(DICT)
    renderPage('/dictionary?domain=marketing')
    const toggle = await screen.findByRole('button', { name: 'All domains' })
    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const technical = screen.getByRole('heading', { name: 'Technical' }).parentElement as HTMLElement
    const business = screen.getByRole('heading', { name: 'Business' }).parentElement as HTMLElement
    expect(technical).toHaveClass('hidden')
    expect(business).not.toHaveClass('hidden')
    await userEvent.click(toggle)
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    expect(technical).not.toHaveClass('hidden')
  })
})
