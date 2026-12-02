import { Outlet } from 'react-router'
import { ThemeToggle } from '@/components/ThemeToggle'

/** Wraps the public routes (`/login`, `*`): theme menu top-right, so LoginPage stays free of it. */
export function PublicLayout() {
  return (
    <div className="relative">
      <div className="absolute top-4 right-4 z-10">
        <ThemeToggle />
      </div>
      <Outlet />
    </div>
  )
}
