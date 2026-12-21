import { Icon } from '@/components/Icon'
import { callLine, type LinkRef } from '@shared/library'
import { Button } from '@/components/ui/button'
import { ICON_TONE } from '@/lib/iconTone'
import { cn } from '@/lib/utils'

const TYPE = {
  skill: { icon: 'book-open', tone: 'amber', word: 'skill' },
  plugin: { icon: 'folder', tone: 'violet', word: 'plugin' },
  mcp: { icon: 'plug', tone: 'teal', word: 'MCP server' },
} as const

type Props = {
  /** Only the links whose exact line is still in the text. */
  links: readonly LinkRef[]
  /** Not while a refine turn rewrites the text. */
  removeDisabled: boolean
  onRemove: (link: LinkRef) => void
}

/** "Installed tools used": one row per call line at the top of the prompt. Hidden when there are none. Removing edits the text only: no Claude call. */
export function InstalledToolsUsed({ links, removeDisabled, onRemove }: Props) {
  if (links.length === 0) return null
  return (
    <section aria-label="Installed tools used" className="flex flex-col gap-2 rounded-lg border bg-card p-3 shadow-xs inset-shadow-glass">
      <h2 className="text-sm font-medium">Installed tools used</h2>
      <p className="text-sm text-muted-foreground">Already installed on this computer. The prompt starts by telling Claude to use them.</p>
      <ul className="flex flex-col gap-1">
        {links.map((link) => {
          const kind = TYPE[link.type]
          return (
            <li key={callLine(link)} className="flex flex-wrap items-center gap-2">
              <Icon name={kind.icon} aria-hidden="true" play="hover" className={cn('size-4 shrink-0', ICON_TONE[kind.tone])} />
              <span className="sr-only">{kind.word} </span>
              <code className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{callLine(link)}</code>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                data-installed-remove=""
                disabled={removeDisabled}
                aria-label={`Remove ${link.name}`}
                onClick={() => onRemove(link)}
              >
                Remove
              </Button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
