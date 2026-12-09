import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { useRemoveLibraryItems } from './hooks'
import { childrenOf, type LibraryRow } from './model'

const NAMED = 5
const ERROR_COPY = "Couldn't delete. Try again."

type Props = {
  /** What the user picked. A plugin takes its commands, skills and connectors with it. */
  items: readonly LibraryRow[]
  /** The whole Library, to find the children of a picked plugin. */
  rows: readonly LibraryRow[]
  /** Called with the ids that are gone, after a full or a partial delete. */
  onDeleted: (ids: string[]) => void
  onClose: () => void
  onCloseAutoFocus?: (event: Event) => void
}

/** The ids to delete: each picked item, then the children of each picked plugin, once each. */
function gatherIds(items: readonly LibraryRow[], rows: readonly LibraryRow[]): string[] {
  const ids = new Set<string>()
  for (const item of items) {
    ids.add(item.id)
    if (item.type === 'plugin') for (const child of childrenOf(item, rows)) ids.add(child.id)
  }
  return [...ids]
}

function childrenSentence(plugins: number, children: number): string {
  const what = children === 1 ? '1 command, skill or connector' : `${children} commands, skills and connectors`
  return plugins === 1 ? `The plugin takes ${what} with it.` : `The ${plugins} plugins take ${what} with them.`
}

/**
 * Delete from the Library, for one row or a selection (UISET-AC2): one confirm, Cancel has focus. The item is only a
 * reference synced from Claude Code, so the copy says what brings it back: the next Sync on the bridge build, a Sync
 * from the local app on the hosted build (ADR-0009). All deleted: toast and close. Any failure: the dialog stays with
 * an error toast, the deleted ones go through `onDeleted` and the rest remain for another try.
 */
export function DeleteLibraryItemsDialog({ items, rows, onDeleted, onClose, onCloseAutoFocus }: Props) {
  const remove = useRemoveLibraryItems()
  const ids = gatherIds(items, rows)
  // A plugin is deleted only once all its children are (F12): the api needs to know which ids are its children.
  const plugins = Object.fromEntries(
    items.filter((item) => item.type === 'plugin').map((plugin) => [plugin.id, childrenOf(plugin, rows).map((child) => child.id)]),
  )
  const many = items.length > 1
  const pickedPlugins = items.filter((item) => item.type === 'plugin')
  const withPlugins = new Set(pickedPlugins.flatMap((plugin) => childrenOf(plugin, rows).map((child) => child.id)))
  const subject = many ? 'These are only references' : 'It is only a reference'
  const them = many ? 'them' : 'it'

  async function confirm() {
    let result
    try {
      result = await remove.mutateAsync({ ids, plugins })
    } catch {
      toast.error(ERROR_COPY)
      return
    }
    if (result.deleted.length) onDeleted(result.deleted)
    if (result.failed.length === 0) {
      toast.success(many ? `Deleted ${result.deleted.length} items from the Library` : 'Deleted from Library')
      onClose()
    } else if (result.deleted.length === 0) {
      toast.error(ERROR_COPY)
    } else {
      toast.error(
        `Deleted ${result.deleted.length} of ${ids.length} items. ${result.failed.length} couldn't be deleted and are still selected. Try again.`,
      )
    }
  }

  return (
    <AlertDialog open onOpenChange={(open) => !open && !remove.isPending && onClose()}>
      <AlertDialogContent onCloseAutoFocus={onCloseAutoFocus}>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            {many ? `Delete ${items.length} items from the Library?` : `Delete "${items[0]?.name}" from the Library?`}
          </AlertDialogTitle>
          <AlertDialogDescription className="space-y-2">
            <span className="block">
              {__BRIDGE_ENABLED__
                ? `${subject} synced from Claude Code through the bridge. Nothing is uninstalled; the next Sync adds ${them} back if still installed.`
                : `${subject} synced from Claude Code. Nothing is uninstalled; ${many ? 'they come' : 'it comes'} back only after a Sync from the local app.`}
            </span>
            <span className="block">{`Prompts that use ${them} keep their text and show ${them} as missing.`}</span>
            {pickedPlugins.length > 0 && withPlugins.size > 0 && (
              <span className="block">{childrenSentence(pickedPlugins.length, withPlugins.size)}</span>
            )}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {many && (
          <ul className="max-h-40 list-disc space-y-1 overflow-y-auto pl-5 text-sm [overflow-wrap:anywhere]">
            {items.slice(0, NAMED).map((item) => (
              <li key={item.id}>{item.name}</li>
            ))}
            {items.length > NAMED && <li className="list-none text-muted-foreground">{`and ${items.length - NAMED} more`}</li>}
          </ul>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={remove.isPending}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant="destructive"
            disabled={remove.isPending}
            aria-busy={remove.isPending}
            onClick={() => void confirm()}
          >
            {remove.isPending ? 'Deleting…' : many ? `Delete ${items.length} items` : 'Delete from Library'}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
