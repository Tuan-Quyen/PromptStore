import { Icon } from '@/components/Icon'
import type { Ref } from 'react'
import { Button } from '@/components/ui/button'
import { Kbd } from '@/components/ui/kbd'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

type Props = {
  value: string
  onChange: (value: string) => void
  /** Clear button and Esc: the caller applies it at once, without the typing debounce. */
  onClear: () => void
  inputRef?: Ref<HTMLInputElement>
}

/** Search field of the list header: controlled, clearable, label hidden visually (DESIGN Copy: Search). */
export function PromptSearch({ value, onChange, onClear, inputRef }: Props) {
  return (
    <form role="search" className="relative w-64" onSubmit={(event) => event.preventDefault()}>
      <Label htmlFor="prompt-search" className="sr-only">
        Search prompts
      </Label>
      <Icon name="search"
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        id="prompt-search"
        ref={inputRef}
        type="text"
        autoComplete="off"
        placeholder="Search title or content"
        aria-keyshortcuts="/"
        value={value}
        className={value ? 'pr-9 pl-8' : 'pl-8'}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && value) {
            event.preventDefault()
            onClear()
          }
        }}
      />
      {!value && (
        <Kbd aria-hidden="true" className="absolute top-1/2 right-2 -translate-y-1/2">
          /
        </Kbd>
      )}
      {value && (
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label="Clear search"
          className="absolute top-1/2 right-1 size-7 -translate-y-1/2"
          onClick={() => {
            onClear()
            // The button leaves the DOM; keep the keyboard position in the field.
            document.getElementById('prompt-search')?.focus()
          }}
        >
          <Icon name="x" play="hover" aria-hidden="true" />
        </Button>
      )}
    </form>
  )
}
