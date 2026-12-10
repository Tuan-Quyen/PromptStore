import { Bot, FileText, Heart, History, Inbox, Library, type LucideIcon } from 'lucide-react'
import { type IconTone } from '@/lib/iconTone'

export type NavItem = {
  label: string
  to: string
  Icon: LucideIcon
  /** Icon colour token (DESIGN.md Icon colours). */
  tone: IconTone
  /** Exactly one item matches a location, so `aria-current="page"` is never on two links. */
  isActive: (pathname: string, search: string) => boolean
}

export type NavGroup = { label: string; items: NavItem[] }

const isFavorites = (search: string) => new URLSearchParams(search).get('view') === 'favorites'

/** Bridge-backed screens; absent from the hosted build (ADR-0009). */
const BRIDGE_NAV_ITEMS: NavItem[] = [
      { label: 'Inbox', to: '/inbox', Icon: Inbox, tone: 'teal', isActive: (pathname) => pathname === '/inbox' },
      { label: 'Generator', to: '/generator', Icon: Bot, tone: 'green', isActive: (pathname) => pathname === '/generator' },
      {
        label: 'Generator history',
        to: '/generator/history',
        Icon: History,
        tone: 'green',
        isActive: (pathname) => pathname === '/generator/history',
      },
]

/**
 * Sidebar (frontend-design, Sidebar): Prompts (the store's own content; Categories follow it) and Tools. "Library"
 * names only the user's own catalog, so it is a Tools item with the `Library` icon (LIB-AC10).
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Prompts',
    items: [
      {
        label: 'All prompts',
        to: '/prompts',
        Icon: FileText,
        tone: 'blue',
        isActive: (pathname, search) => pathname === '/prompts' && !isFavorites(search),
      },
      {
        label: 'Favorites',
        to: '/prompts?view=favorites',
        Icon: Heart,
        tone: 'pink',
        isActive: (pathname, search) => pathname === '/prompts' && isFavorites(search),
      },
    ],
  },
  {
    label: 'Tools',
    items: [
      { label: 'Library', to: '/library', Icon: Library, tone: 'violet', isActive: (pathname) => pathname === '/library' },
      ...(__BRIDGE_ENABLED__ ? BRIDGE_NAV_ITEMS : []),
    ],
  },
]

/**
 * True when following `to` from `pathname` changes the route; only then does a link ask for a View Transition.
 * A same-path link (Favorites from All prompts, a category filter) only changes the query and stays still.
 */
export const changesRoute = (to: string, pathname: string) => to.split('?')[0] !== pathname
