import { describe, expect, it } from 'vitest'
import { clarifyJsonSchema, generationJsonSchema } from './jsonSchema'

describe.each([
  ['clarifyJsonSchema', clarifyJsonSchema],
  ['generationJsonSchema', generationJsonSchema],
])('%s', (_name, schema) => {
  it('is a plain object schema', () => {
    expect(schema.type).toBe('object')
    expect(typeof schema.properties).toBe('object')
  })
  it('is self-contained: no $ref, $defs, definitions or $schema', () => {
    const text = JSON.stringify(schema)
    expect(text).not.toContain('$ref')
    expect(text).not.toContain('$defs')
    expect(text).not.toContain('definitions')
    expect('$schema' in schema).toBe(false)
  })
  it('round-trips as JSON (what --json-schema receives)', () => {
    expect(JSON.parse(JSON.stringify(schema))).toEqual(schema)
  })
})

// Navigating a generated JSON Schema: shape is checked by the assertions themselves.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Props = Record<string, any>

describe('schema content', () => {
  it('clarify: questions maxItems 4 with 2..6 options', () => {
    const props = clarifyJsonSchema.properties as Props
    expect(props.questions.maxItems).toBe(4)
    expect(props.questions.items.properties.options.minItems).toBe(2)
    expect(props.questions.items.properties.options.maxItems).toBe(6)
    expect(props.questions.items.required).toContain('recommendedOptionId')
    expect(clarifyJsonSchema.required).toEqual(expect.arrayContaining(['summary', 'assumptions', 'questions']))
  })
  it('generation: files exactly 1, content maxLength 100000, kebab name pattern', () => {
    const props = generationJsonSchema.properties as Props
    expect(props.files.minItems).toBe(1)
    expect(props.files.maxItems).toBe(1)
    expect(props.files.items.properties.content.maxLength).toBe(100_000)
    expect(props.files.items.properties.path.pattern).toBeTypeOf('string')
    expect(props.name.pattern).toBeTypeOf('string')
  })
})

describe('category suggestion (GCAT)', () => {
  it('generation schema allows an optional category of string or null', () => {
    const props = generationJsonSchema.properties as Record<string, { type?: unknown; anyOf?: unknown }>
    expect(JSON.stringify(props.category)).toContain('null')
    expect(JSON.stringify(props.category)).toContain('string')
    expect(generationJsonSchema.required as string[]).not.toContain('category')
  })
})
