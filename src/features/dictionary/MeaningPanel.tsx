import type { DictionaryKeyword } from '@shared/dictionary'

/** The meaning of one keyword, under its section (level 2 card). The keyword is English; meaning and note are Vietnamese. */
export function MeaningPanel({ id, entry }: { id: string; entry: DictionaryKeyword }) {
  return (
    <div id={id} className="mt-3 w-full rounded-lg border bg-card p-4 shadow-xs inset-shadow-glass">
      <p className="text-sm font-semibold">{entry.keyword}</p>
      <p lang="vi" className="mt-1 text-sm">
        {entry.meaning}
      </p>
      <p lang="vi" className="mt-1 text-sm text-muted-foreground">
        {entry.note}
      </p>
    </div>
  )
}
