import { useId } from 'react'
import { MAX_FREE_TEXT, type Answer, type Question } from '@shared/generator'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'

type ClarifyQuestionProps = {
  question: Question
  value: Answer
  onChange: (answer: Answer) => void
  disabled?: boolean
}

/** The answer a question starts with: its recommended option, no free text (PROM-D4). */
export function defaultAnswer(question: Question): Answer {
  return { questionId: question.id, optionId: question.recommendedOptionId, freeText: null }
}

/** One question: single-select chips plus an optional own answer, sent together (PROM-D4). */
export function ClarifyQuestion({ question, value, onChange, disabled = false }: ClarifyQuestionProps) {
  const inputId = useId()
  return (
    <fieldset className="space-y-3" disabled={disabled}>
      <legend className="text-sm font-medium">{question.text}</legend>
      <ToggleGroup
        type="single"
        variant="outline"
        spacing={2}
        className="flex-wrap"
        value={value.optionId ?? ''}
        disabled={disabled}
        // Radix reports '' when the pressed chip is clicked again: that clears the choice.
        onValueChange={(optionId) => onChange({ ...value, optionId: optionId || null })}
      >
        {question.options.map((option) => (
          <ToggleGroupItem key={option.id} value={option.id} className="gap-2 data-[state=on]:border-primary data-[state=on]:bg-primary/10 data-[state=on]:font-semibold data-[state=on]:text-foreground">
            {option.label}
            {option.id === question.recommendedOptionId && <Badge variant="secondary">Recommended</Badge>}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <div className="space-y-1">
        <label htmlFor={inputId} className="text-xs text-muted-foreground">
          Your own answer (optional)
        </label>
        <Input
          id={inputId}
          value={value.freeText ?? ''}
          maxLength={MAX_FREE_TEXT}
          disabled={disabled}
          onChange={(event) => onChange({ ...value, freeText: event.target.value === '' ? null : event.target.value })}
        />
      </div>
    </fieldset>
  )
}
