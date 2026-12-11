import { Icon } from '@/components/Icon'
import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { toast } from 'sonner'
import { HealthBadge } from '@/components/HealthBadge'
import { RippleLayer } from '@/components/RippleLayer'
import { ThemeToggle } from '@/components/ThemeToggle'
import { Button } from '@/components/ui/button'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { useAuth } from '@/features/auth'
import { CategorySidebar, categoryFilter } from '@/features/categories'
import { SettingsMenu } from '@/features/settings'
import { NAV_ICON_TONE } from '@/lib/iconTone'
import { cn } from '@/lib/utils'
import { changesRoute, NAV_GROUPS } from './navigation'

const SIDEBAR_COOKIE = 'sidebar_state'

/** shadcn writes this cookie on every toggle but never reads it back; this makes the choice persist. */
function readSidebarOpen(): boolean {
  try {
    return !document.cookie.split('; ').includes(`${SIDEBAR_COOKIE}=false`)
  } catch {
    return true
  }
}

/** Moves focus to the page H1 when the path changes (not on first load, where Skip to content leads). */
function useFocusHeadingOnNavigate() {
  const { pathname } = useLocation()
  const previous = useRef(pathname)
  useEffect(() => {
    if (previous.current === pathname) return
    previous.current = pathname
    document.querySelector<HTMLElement>('#main-content h1')?.focus()
  }, [pathname])
}

/** Protected app shell (S-Shell): sidebar, health, theme, sign out, and the routed page. */
export function Layout() {
  const { user, signOut } = useAuth()
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const [bridgeOpen, setBridgeOpen] = useState(false)
  useFocusHeadingOnNavigate()

  async function handleSignOut() {
    await signOut()
    toast.success('Signed out')
    // RequireAdmin has already redirected with `next`; land on a clean /login (PROM-AC6).
    navigate('/login', { replace: true })
  }

  return (
    <SidebarProvider defaultOpen={readSidebarOpen()}>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:ring-2 focus:ring-ring"
        onClick={(event) => {
          event.preventDefault()
          document.getElementById('main-content')?.focus()
        }}
      >
        Skip to content
      </a>
      <Sidebar variant="inset" collapsible="icon">
        <SidebarHeader>
          <div className="flex items-center justify-between gap-2">
            <div className="flex min-w-0 items-center gap-2 px-2 group-data-[collapsible=icon]:hidden">
              <span className="grid size-7 shrink-0 place-items-center rounded-md bg-foreground text-background">
                <Icon name="square-terminal" aria-hidden="true" className="size-4" />
              </span>
              <span className="truncate text-sm font-semibold">Prompt Store</span>
            </div>
            <SidebarTrigger />
          </div>
        </SidebarHeader>
        <SidebarContent>
          <nav aria-label="Main">
            {NAV_GROUPS.map((group) => (
              <Fragment key={group.label}>
                <SidebarGroup>
                  <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                  <SidebarGroupContent>
                    <SidebarMenu>
                      {group.items.map(({ label, to, icon, tone, isActive }) => {
                        // A category filter selects that category's item, not "All prompts" (one aria-current).
                        const active =
                          isActive(pathname, search) && !(to === '/prompts' && categoryFilter(search) !== null)
                        return (
                          <SidebarMenuItem key={to}>
                            <SidebarMenuButton asChild isActive={active} tooltip={label} className={cn('relative isolate', NAV_ICON_TONE[tone])}>
                              <Link to={to} viewTransition={changesRoute(to, pathname)} aria-current={active ? 'page' : undefined}>
                                {!active && <RippleLayer fillClassName="text-sidebar-accent" />}
                                <Icon name={icon} aria-hidden="true" play="hover" />
                                <span>{label}</span>
                              </Link>
                            </SidebarMenuButton>
                          </SidebarMenuItem>
                        )
                      })}
                    </SidebarMenu>
                  </SidebarGroupContent>
                </SidebarGroup>
                {group.label === 'Prompts' && <CategorySidebar />}
              </Fragment>
            ))}
          </nav>
        </SidebarContent>
        <SidebarFooter className="border-t border-sidebar-border pt-2">
          <SettingsMenu bridgeOpen={bridgeOpen} onBridgeOpenChange={setBridgeOpen} />
          <div className="flex items-center justify-between gap-1 group-data-[collapsible=icon]:flex-col group-data-[collapsible=icon]:items-center">
            {__BRIDGE_ENABLED__ ? <HealthBadge onConnect={() => setBridgeOpen(true)} /> : <span />}
            <ThemeToggle />
          </div>
          <div className="flex items-center justify-between gap-2 group-data-[collapsible=icon]:justify-center">
            <span className="truncate px-2 text-xs text-muted-foreground group-data-[collapsible=icon]:hidden">
              {user?.email}
            </span>
            <Button variant="ghost" size="sm" onClick={() => void handleSignOut()}>
              <Icon name="log-out" play="hover" aria-hidden="true" />
              <span className="group-data-[collapsible=icon]:sr-only">Sign out</span>
            </Button>
          </div>
        </SidebarFooter>
        <SidebarRail />
      </Sidebar>
      <SidebarInset id="main-content" tabIndex={-1} className="outline-none md:h-[calc(100svh-1rem)] md:overflow-y-auto md:border md:border-sidebar-border">
        {/* The routed content is the one View Transition group (`main-view`, motion.css); the shell stays static. */}
        <div data-view-transition="main-view" className="flex min-h-0 flex-1 flex-col [view-transition-name:main-view]">
          <Outlet />
        </div>
      </SidebarInset>
    </SidebarProvider>
  )
}
