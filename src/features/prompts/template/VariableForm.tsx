import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import type { TemplateVariable } from './template'
import { metaFor, type VariableMetaEntry } from './variableMeta'

type Props = {
  variables: TemplateVariable[]
  /** Values the user has set; a name that is absent shows its default. */
  values: Record<string, string>
  onChange: (name: string, value: string) => void
  onReset: () => void
  /** Hint and Example per name (PTE-AC19..AC23); a name without an entry shows neither. */
  meta?: readonly VariableMetaEntry[]
}

/** One auto-growing field per variable, in order of first appearance (PROM-AC23). */
export function VariableForm({ variables, values, onChange, onReset, meta = [] }: Props) {
  return (
    <form className="flex flex-col gap-4" aria-label="Variables" onSubmit={(event) => event.preventDefault()}>
      {variables.map((v) => {
        const id = `var-${v.name}`
        const { hint, example } = metaFor(meta, v.name)
        const describedBy = [hint ? `${id}-help` : '', v.default ? `${id}-hint` : ''].filter(Boolean).join(' ')
        return (
          <div key={v.name} className="flex flex-col gap-1.5">
            <Label htmlFor={id} className="font-mono">
              {v.name}
            </Label>
            {hint ? (
              <p id={`${id}-help`} className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {hint}
              </p>
            ) : null}
            <Textarea
              id={id}
              rows={1}
              className="max-h-64 min-h-9 resize-y"
              value={Object.hasOwn(values, v.name) ? (values[v.name] as string) : (v.default ?? '')}
              onChange={(event) => onChange(v.name, event.target.value)}
              placeholder={example ? `e.g. ${example}` : undefined}
              aria-describedby={describedBy || undefined}
            />
            {v.default ? (
              <p id={`${id}-hint`} className="text-xs text-muted-foreground">
                Default: {v.default}
              </p>
            ) : null}
          </div>
        )
      })}
      <div>
        <Button type="button" variant="outline" size="sm" onClick={onReset}>
          Reset to defaults
        </Button>
      </div>
    </form>
  )
}
