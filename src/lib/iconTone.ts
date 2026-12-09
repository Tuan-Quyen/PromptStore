/**
 * Icon colour classes (DESIGN.md Icon colours). Literal strings so Tailwind sees them. `ICON_TONE` goes on the
 * `svg`; `NAV_ICON_TONE` goes on a sidebar button, whose `[&>svg]` rule would otherwise paint an active icon primary.
 */
export type IconTone = 'blue' | 'violet' | 'pink' | 'amber' | 'teal' | 'green'

export const ICON_TONE: Record<IconTone, string> = {
  blue: 'text-icon-blue',
  violet: 'text-icon-violet',
  pink: 'text-icon-pink',
  amber: 'text-icon-amber',
  teal: 'text-icon-teal',
  green: 'text-icon-green',
}

export const NAV_ICON_TONE: Record<IconTone, string> = {
  blue: '[&>svg]:text-icon-blue data-[active=true]:[&>svg]:text-icon-blue',
  violet: '[&>svg]:text-icon-violet data-[active=true]:[&>svg]:text-icon-violet',
  pink: '[&>svg]:text-icon-pink data-[active=true]:[&>svg]:text-icon-pink',
  amber: '[&>svg]:text-icon-amber data-[active=true]:[&>svg]:text-icon-amber',
  teal: '[&>svg]:text-icon-teal data-[active=true]:[&>svg]:text-icon-teal',
  green: '[&>svg]:text-icon-green data-[active=true]:[&>svg]:text-icon-green',
}
