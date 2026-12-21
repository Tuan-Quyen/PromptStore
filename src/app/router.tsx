import { createBrowserRouter, Navigate, type RouteObject } from 'react-router'
import { LoginPage, RequireAdmin } from '@/features/auth'
import { HistoryPage } from '@/features/generator/HistoryPage'
import { IdeaPage } from '@/features/generator/IdeaPage'
import { InboxPage } from '@/features/inbox/InboxPage'
import { LibraryPage } from '@/features/library/LibraryPage'
import { DictionaryPage } from '@/features/dictionary'
import { PromptListPage } from '@/features/prompts'
import { Layout } from './Layout'
import { NotFound } from './NotFound'
import { PublicLayout } from './PublicLayout'

/**
 * The editor loads on first use: it is the only screen that needs the Markdown stack (react-markdown, remark),
 * which would otherwise weigh on every first paint, the sign-in screen included. Imported by file, not through
 * the feature index, or the split is lost.
 */
const promptEditorRoute = {
  lazy: async () => ({ Component: (await import('@/features/prompts/PromptEditorPage')).PromptEditorPage }),
}

/** The generator session shows results (Markdown preview), so it loads on first use too. */
const generatorSessionRoute = {
  lazy: async () => ({ Component: (await import('@/features/generator/SessionPage')).SessionPage }),
}

/**
 * Bridge screens (Library, Generator, Inbox) exist only when `__BRIDGE_ENABLED__`; in a hosted build (ADR-0009) the constant is
 * false, the bundler drops them with their `/api` code, and those paths redirect to the prompt list.
 */
const bridgeRoutes: RouteObject[] = __BRIDGE_ENABLED__
  ? [
      { path: 'library', element: <LibraryPage /> },
      { path: 'inbox', element: <InboxPage /> },
      { path: 'generator', element: <IdeaPage /> },
      { path: 'generator/history', element: <HistoryPage /> },
      { path: 'generator/:sessionId', ...generatorSessionRoute },
    ]
  : ['library', 'inbox', 'generator', 'generator/history', 'generator/:sessionId'].map((path) => ({
      path,
      element: <Navigate to="/prompts" replace />,
    }))

/**
 * Route table, exported so tests can run it under a memory router. `/` is a protected index route to
 * `/prompts` (PROM-AC1); `/login` and `*` are public.
 * `/prompts/new` and `/prompts/:id` are the prompt editor (PROM-T10); `/library?item=<id>` is the Library (LIB-T7),
 * imported by file so the picker's cmdk stays out of the first paint.
 */
export const routes: RouteObject[] = [
  {
    element: <PublicLayout />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '*', element: <NotFound /> },
    ],
  },
  {
    element: <RequireAdmin />,
    children: [
      {
        element: <Layout />,
        children: [
          { index: true, element: <Navigate to="/prompts" replace /> },
          { path: 'prompts', element: <PromptListPage /> },
          { path: 'prompts/new', ...promptEditorRoute },
          { path: 'prompts/:id', ...promptEditorRoute },
          { path: 'dictionary', element: <DictionaryPage /> },
          ...bridgeRoutes,
        ],
      },
    ],
  },
]

export const createAppRouter = () => createBrowserRouter(routes)
