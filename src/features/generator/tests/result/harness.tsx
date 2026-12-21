import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import type { GenerationResult } from '@shared/generator'
import type { LinkRef } from '@shared/library'

export function renderWithApp(ui: ReactElement) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const router = createMemoryRouter(
    [
      { path: '/', element: ui },
      { path: '/prompts/:id', element: <h1>Editor</h1> },
    ],
    { initialEntries: ['/'] },
  )
  render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  )
  return { router }
}

/** A generator result: always exactly one file. */
export function makeResult(content = '# Prompt\n\nDo the thing.', name = 'my-result'): GenerationResult {
  return { name, summary: 'A summary', files: [{ path: 'prompt.md', content }] }
}

/** Links of the Generator session (ADR-0023): identity only. */
export const SKILL: LinkRef = { type: 'skill', plugin: '', name: 'github' }
export const PLUGIN_SKILL: LinkRef = { type: 'skill', plugin: 'technical-team', name: 'feature-dev' }
export const PLUGIN: LinkRef = { type: 'plugin', plugin: '', name: 'technical-team' }
export const MCP: LinkRef = { type: 'mcp', plugin: '', name: 'postgres' }
