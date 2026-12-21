import { useId } from 'react'
import type { DictionaryKeyword } from '@shared/dictionary'
import { CHIP_CLASS } from '@/lib/chip'
import { MeaningPanel } from './MeaningPanel'

type Props = {
  /** Heading text: the section name, or the domain name in search results. */
  title: string
  keywords: DictionaryKeyword[]
  /** Unique per section on the page; the open keyword is `${scope}\n${keyword}`. */
  scope: string
  open: string | null
  onToggle: (key: string) => void
}

/** One section: a heading and its keywords as chip buttons. A chip is a disclosure; the open one shows its meaning below the row. */
export function KeywordSection({ title, keywords, scope, open, onToggle }: Props) {
  const panelId = useId()
  const openEntry = keywords.find((k) => open === `${scope}\n${k.keyword}`)
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold">{title}</h3>
      <div className="flex flex-wrap gap-2">
        {keywords.map((k) => {
          const key = `${scope}\n${k.keyword}`
          const isOpen = open === key
          return (
            <button
              key={k.keyword}
              type="button"
              aria-expanded={isOpen}
              aria-controls={isOpen ? panelId : undefined}
              data-state={isOpen ? 'on' : 'off'}
              className={`inline-flex h-8 items-center rounded-md border border-input px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring ${CHIP_CLASS}`}
              onClick={() => onToggle(key)}
            >
              {k.keyword}
            </button>
          )
        })}
      </div>
      {openEntry && <MeaningPanel id={panelId} entry={openEntry} />}
    </section>
  )
}
