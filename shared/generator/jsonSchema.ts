import { z } from 'zod'
import { LibraryChoice, PromptResultShape, PromptSpec } from './schemas'

// Plain, self-contained JSON Schema for `claude --json-schema`: draft-7, no `$ref`, no `$schema` key
// (the CLI's validator may not know the 2020-12 URI). Refines are not representable: the bridge re-validates with Zod.
function toPlain(schema: z.ZodType): Record<string, unknown> {
  const json = z.toJSONSchema(schema, { target: 'draft-7', unrepresentable: 'throw' }) as Record<string, unknown>
  delete json.$schema
  return json
}

export const generationJsonSchema = toPlain(PromptResultShape)
export const libraryChoiceJsonSchema = toPlain(LibraryChoice)
export const promptSpecJsonSchema = toPlain(PromptSpec)
