import { Icon } from '@/components/Icon'
import { useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { ErrorState } from '@/components/ErrorState'
import {
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuSkeleton,
} from '@/components/ui/sidebar'
import type { Category } from './api'
import { CategoryDialog } from './CategoryDialog'
import { CategoryNavItem } from './CategoryNavItem'
import { DeleteCategoryDialog } from './DeleteCategoryDialog'
import { categoryFilter } from './helpers'
import { useCategories } from './hooks'

type DialogState =
  | { kind: 'create'; opener: HTMLElement | null }
  | { kind: 'rename' | 'delete'; category: Category; opener: HTMLElement | null }
  | null

const SKELETON_ROWS = 6
// Rows and alerts do not fit the 48 px icon rail; the label and "+" already hide there.
const HIDE_IN_RAIL = 'group-data-[collapsible=icon]:hidden'

/** Sidebar "Categories" group (S-Shell): states, links to the filtered list, create/rename/delete dialogs. */
export function CategorySidebar() {
  const { status, categories, canCreate, retry } = useCategories()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [dialog, setDialog] = useState<DialogState>(null)
  const addRef = useRef<HTMLButtonElement>(null)
  const activeId = pathname === '/prompts' ? categoryFilter(search) : null

  const close = () => setDialog(null)

  /** Focus goes back to the opener; if it is gone (deleted row) to the page heading, as on a route change. */
  function returnFocus(event: Event) {
    event.preventDefault()
    const opener = dialog?.opener
    if (opener?.isConnected) opener.focus()
    else document.querySelector<HTMLElement>('#main-content h1')?.focus()
  }

  /** PROM-E20: the deleted category was the active filter, so the list falls back to All (other params stay). */
  function onDeleted(category: Category) {
    if (categoryFilter(search) !== category.id) return
    const params = new URLSearchParams(search)
    params.delete('category')
    const rest = params.toString()
    void navigate(`/prompts${rest ? `?${rest}` : ''}`, { replace: true })
  }

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Categories</SidebarGroupLabel>
      <SidebarGroupAction
        ref={addRef}
        aria-label="Add category"
        title="Add category"
        disabled={!canCreate}
        className="top-2 right-2 size-6"
        onClick={() => setDialog({ kind: 'create', opener: addRef.current })}
      >
        <Icon name="plus" play="hover" aria-hidden="true" />
      </SidebarGroupAction>
      <SidebarGroupContent>
        {(status === 'seeding' || status === 'loading') && (
          <SidebarMenu aria-busy="true" aria-label="Loading categories" className={HIDE_IN_RAIL}>
            {Array.from({ length: SKELETON_ROWS }, (_, i) => (
              <SidebarMenuSkeleton key={i} showIcon />
            ))}
          </SidebarMenu>
        )}
        {status === 'seedFailed' && (
          <ErrorState title="Couldn't set up categories" onRetry={retry} className={`${HIDE_IN_RAIL} mx-2 w-auto`} />
        )}
        {status === 'error' && (
          <ErrorState title="Couldn't load categories" onRetry={retry} className={`${HIDE_IN_RAIL} mx-2 w-auto`} />
        )}
        {status === 'ready' &&
          (categories.length === 0 ? (
            <p className={`px-2 py-1 text-sm text-muted-foreground ${HIDE_IN_RAIL}`}>No categories</p>
          ) : (
            <SidebarMenu>
              {categories.map((category) => (
                <CategoryNavItem
                  key={category.id}
                  category={category}
                  active={category.id === activeId}
                  onRename={(c, opener) => setDialog({ kind: 'rename', category: c, opener })}
                  onDelete={(c, opener) => setDialog({ kind: 'delete', category: c, opener })}
                />
              ))}
            </SidebarMenu>
          ))}
      </SidebarGroupContent>
      {dialog?.kind === 'create' && (
        <CategoryDialog mode="create" categories={categories} onClose={close} onCloseAutoFocus={returnFocus} />
      )}
      {dialog?.kind === 'rename' && (
        <CategoryDialog
          mode="rename"
          category={dialog.category}
          categories={categories}
          onClose={close}
          onCloseAutoFocus={returnFocus}
        />
      )}
      {dialog?.kind === 'delete' && (
        <DeleteCategoryDialog
          category={dialog.category}
          onDeleted={onDeleted}
          onClose={close}
          onCloseAutoFocus={returnFocus}
        />
      )}
    </SidebarGroup>
  )
}
