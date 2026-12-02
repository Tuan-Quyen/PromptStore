import { Bot, FileText, History, Inbox, Library, Star, type LucideIcon } from 'lucide-react'

export type NavItem = {
  label: string
  to: string
  Icon: LucideIcon
  /** Exactly one item matches a location, so `aria-current="page"` is never on two links. */
  isActive: (pathname: string, search: string) => boolean
}

export type NavGroup = { label: string; items: NavItem[] }

const isFavorites = (search: string) => new URLSearchParams(search).get('view') === 'favorites'

/**
 * Sidebar (frontend-design, Sidebar): Prompts (the store's own content; Categories follow it) and Tools. "Library"
 * names only the synced catalog, so it is a Tools item with the `Library` icon (LIB-AC10).
 */
export const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Prompts',
    items: [
      {
        label: 'All prompts',
        to: '/prompts',
        Icon: FileText,
        isActive: (pathname, search) => pathname === '/prompts' && !isFavorites(search),
      },
      {
        label: 'Favorites',
        to: '/prompts?view=favorites',
        Icon: Star,
        isActive: (pathname, search) => pathname === '/prompts' && isFavorites(search),
      },
    ],
  },
  {
    label: 'Tools',
    items: [
      { label: 'Library', to: '/library', Icon: Library, isActive: (pathname) => pathname === '/library' },
      { label: 'Inbox', to: '/inbox', Icon: Inbox, isActive: (pathname) => pathname === '/inbox' },
      { label: 'Generator', to: '/generator', Icon: Bot, isActive: (pathname) => pathname === '/generator' },
      {
        label: 'Generator history',
        to: '/generator/history',
        Icon: History,
        isActive: (pathname) => pathname === '/generator/history',
      },
    ],
  },
]
