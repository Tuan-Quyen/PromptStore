import { Folder, MoreHorizontal, Pencil, Trash2 } from 'lucide-react'
import { useRef } from 'react'
import { Link } from 'react-router'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { RippleLayer } from '@/components/RippleLayer'
import { SidebarMenuAction, SidebarMenuButton, SidebarMenuItem } from '@/components/ui/sidebar'
import { NAV_ICON_TONE } from '@/lib/iconTone'
import { cn } from '@/lib/utils'
import type { Category } from './api'
import { categoryHref } from './helpers'

type Props = {
  category: Category
  active: boolean
  /** `opener` is the menu button, the place focus returns to when the dialog closes. */
  onRename: (category: Category, opener: HTMLElement | null) => void
  onDelete: (category: Category, opener: HTMLElement | null) => void
}

/** Sidebar link to the list filtered by this category, with a Rename / Delete menu; "Other" has no menu (AC22a, D8). */
export function CategoryNavItem({ category, active, onRename, onDelete }: Props) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  // Set when a menu item opened a dialog: that dialog, not the menu, then decides where focus goes.
  const openedDialog = useRef(false)

  return (
    <SidebarMenuItem>
      <SidebarMenuButton asChild isActive={active} tooltip={category.name} className={cn('relative isolate', NAV_ICON_TONE.amber)}>
        <Link to={categoryHref(category.id)} aria-current={active ? 'page' : undefined}>
          {!active && <RippleLayer fillClassName="text-sidebar-accent" />}
          <Folder aria-hidden="true" />
          <span>{category.name}</span>
        </Link>
      </SidebarMenuButton>
      {!category.is_system && (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuAction ref={triggerRef} aria-label={`More actions for ${category.name}`}>
              <MoreHorizontal aria-hidden="true" />
            </SidebarMenuAction>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="right"
            align="start"
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (!openedDialog.current) triggerRef.current?.focus()
              openedDialog.current = false
            }}
          >
            <DropdownMenuItem
              onSelect={() => {
                openedDialog.current = true
                onRename(category, triggerRef.current)
              }}
            >
              <Pencil aria-hidden="true" />
              Rename
            </DropdownMenuItem>
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => {
                openedDialog.current = true
                onDelete(category, triggerRef.current)
              }}
            >
              <Trash2 aria-hidden="true" />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      )}
    </SidebarMenuItem>
  )
}
