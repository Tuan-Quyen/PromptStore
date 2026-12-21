import { describe, expect, it } from 'vitest'
import { generationJsonSchema, keywordChoiceJsonSchema, promptSpecJsonSchema } from './jsonSchema'

describe.each([
  ['generationJsonSchema', generationJsonSchema],
  ['promptSpecJsonSchema', promptSpecJsonSchema],
  ['keywordChoiceJsonSchema', keywordChoiceJsonSchema],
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

describe('tag suggestion (PTAG)', () => {
  it('generation schema allows an optional array of strings for tags', () => {
    const props = generationJsonSchema.properties as Props
    expect(props.tags.type).toBe('array')
    expect(props.tags.items.type).toBe('string')
    expect(generationJsonSchema.required as string[]).not.toContain('tags')
  })
})

describe('P2 schema (GSPLIT; P1 is gone, ADR-0023)', () => {
  it('there is no libraryChoice schema any more', async () => {
    const mod: Record<string, unknown> = await import('./jsonSchema')
    expect('libraryChoiceJsonSchema' in mod).toBe(false)
  })
  it('promptSpec: prompt_body and assumptions required, body 1..100000, assumptions at most 20', () => {
    const props = promptSpecJsonSchema.properties as Props
    expect([...(promptSpecJsonSchema.required as string[])].sort()).toEqual(['assumptions', 'prompt_body'])
    expect(props.prompt_body.minLength).toBe(1)
    expect(props.prompt_body.maxLength).toBe(100_000)
    expect(props.assumptions.type).toBe('array')
    expect(props.assumptions.maxItems).toBe(20)
  })
})

describe('keyword choice schema (step K)', () => {
  it('keywords is required: an array of { domain, keyword } strings', () => {
    const props = keywordChoiceJsonSchema.properties as Props
    expect(keywordChoiceJsonSchema.required as string[]).toEqual(['keywords'])
    expect(props.keywords.type).toBe('array')
    expect([...(props.keywords.items.required as string[])].sort()).toEqual(['domain', 'keyword'])
    expect(props.keywords.items.properties.domain.type).toBe('string')
    expect(props.keywords.items.properties.keyword.type).toBe('string')
  })
})
