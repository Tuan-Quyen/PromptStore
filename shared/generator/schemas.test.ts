import { describe, expect, it } from 'vitest'
import {
  BridgeErrorBody,
  CancelRequest,
  GeneratedFile,
  GenerationResult,
  KeywordChoice,
  KeywordsRequest,
  KeywordsResponse,
  Message,
  PromptSpec,
  TurnRequest,
  PromptResult,
} from './schemas'
import { MAX_KEYWORDS, MAX_LINKS } from './schemas'
import { SafePath, isSafePath } from './safePath'

const ok = (s: { safeParse: (v: unknown) => { success: boolean } }, v: unknown) => s.safeParse(v).success
const rep = (n: number, ch = 'a') => ch.repeat(n)
const uuid = '123e4567-e89b-42d3-a456-426614174000'

describe('SafePath (PROM-E16)', () => {
  it.each(['a.md', 'a/b/c.md', '.claude-plugin/plugin.json', 'A_b-1.2'])('accepts %s', (p) => {
    expect(ok(SafePath, p)).toBe(true)
    expect(isSafePath(p)).toBe(true)
  })
  it.each(['', '..', '../a', 'a/..', 'a/../b', '.', './a', '/a', 'a\\b', 'C:/a', 'C:\\a', 'a//b', 'a/', 'a b', 'é'])(
    'rejects %j',
    (p) => {
      expect(ok(SafePath, p)).toBe(false)
      expect(isSafePath(p)).toBe(false)
    },
  )
  it('limits length to 200', () => {
    expect(ok(SafePath, rep(200))).toBe(true)
    expect(ok(SafePath, rep(201))).toBe(false)
    expect(isSafePath(42)).toBe(false)
  })
})

describe('GeneratedFile', () => {
  it('content <= 100000, may be empty', () => {
    expect(ok(GeneratedFile, { path: 'a.md', content: rep(100_000) })).toBe(true)
    expect(ok(GeneratedFile, { path: 'a.md', content: rep(100_001) })).toBe(false)
    expect(ok(GeneratedFile, { path: 'a.md', content: '' })).toBe(true)
    expect(ok(GeneratedFile, { path: '../a.md', content: 'x' })).toBe(false)
  })
})

describe('GenerationResult', () => {
  const file = (path: string, content = 'x') => ({ path, content })
  const result = (files: unknown[], over: object = {}) => ({ name: 'my-thing', summary: 's', files, ...over })

  it('name is kebab-case 1..64', () => {
    for (const name of ['a', 'my-thing', 'a1-b2', rep(64)]) expect(ok(GenerationResult, result([file('a.md')], { name }))).toBe(true)
    for (const name of ['', 'My-Thing', 'a_b', '-a', 'a-', 'a--b', 'a b', rep(65)])
      expect(ok(GenerationResult, result([file('a.md')], { name }))).toBe(false)
  })
  it('summary is required and <= 2000', () => {
    expect(ok(GenerationResult, result([file('a.md')], { summary: '' }))).toBe(false)
    expect(ok(GenerationResult, result([file('a.md')], { summary: rep(2001) }))).toBe(false)
  })
  it('files 1..50', () => {
    expect(ok(GenerationResult, result([]))).toBe(false)
    expect(ok(GenerationResult, result(Array.from({ length: 50 }, (_, i) => file(`f${i}.md`))))).toBe(true)
    expect(ok(GenerationResult, result(Array.from({ length: 51 }, (_, i) => file(`f${i}.md`))))).toBe(false)
  })

  describe('PromptResult refines', () => {
    const s = PromptResult
    it('exactly 1 file', () => {
      expect(ok(s, result([file('a.md')]))).toBe(true)
      expect(ok(s, result([]))).toBe(false)
      expect(ok(s, result([file('a.md'), file('b.md')]))).toBe(false)
    })
    it('.json must parse', () => {
      expect(ok(s, result([file('a.json', '{oops')]))).toBe(false)
      expect(ok(s, result([file('a.json', '{}')]))).toBe(true)
    })
    it('two files with the same path are rejected', () => {
      expect(ok(s, result([file('a.md'), file('a.md', 'y')]))).toBe(false)
    })
    it('blank body is rejected (D4)', () => {
      const r = s.safeParse(result([file('p.md', '  ')]))
      expect(r.success).toBe(false)
      expect(r.error?.issues[0].message).toBe('main file is empty')
    })
    it.each(['../x.md', '/abs.md', 'a\\b.md', 'C:/x.md', './a.md'])('unsafe path %s fails at the file', (path) => {
      expect(ok(s, result([file(path)]))).toBe(false)
    })
    it('__proto__ path does not corrupt the check', () => {
      expect(ok(s, result([file('__proto__')]))).toBe(true)
    })
  })
})

describe('history message size limits (I18)', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'x' }
  const msg = { role: 'user', step: 'generate', payload: {}, at: '2026-01-01T00:00:00.000Z' }
  const send = (over: object) => TurnRequest.safeParse({ ...base, history: [{ ...msg, ...over }] })
  const issuesOf = (over: object) => send(over).error?.issues.map((i) => [i.path.join('.'), i.message])
  /** A string payload of exactly `n` characters as JSON (two of them are the quotes). */
  const sized = (n: number) => rep(n - 2)

  it('oversized payload or at is refused clearly; app values and old sessions pass (I18)', () => {
    expect(send({ payload: sized(1_000_000) }).success).toBe(true)
    expect(issuesOf({ payload: sized(1_000_001) })).toEqual([['history.0.payload', 'larger than 1000000 characters as JSON']])
    expect(send({ at: rep(64) }).success).toBe(true)
    expect(issuesOf({ at: rep(65) })).toEqual([['history.0.at', 'longer than 64 characters']])
  })

  it('accepts the largest values the app can create, every character escaped', () => {
    const worst = (n: number) => rep(n, '\u0001')
    const file = { path: rep(200), content: worst(100_000) }
    const links = Array.from({ length: MAX_LINKS }, (_, i) => ({ type: 'plugin', plugin: rep(128), name: `${i}${rep(127)}` }))
    const keywords = Array.from({ length: MAX_KEYWORDS }, (_, i) => ({ domain: rep(64), keyword: `${i}${rep(62)}` }))
    const user = { message: worst(4000), files: [file], keywords, links }
    const reply = { name: rep(64), summary: worst(2000), files: [file], category: worst(40), tags: [worst(32), worst(32), worst(32)] }
    expect(send({ payload: user, at: new Date(8.64e15).toISOString() }).success).toBe(true)
    expect(send({ role: 'assistant', payload: reply }).success).toBe(true)
  })

  it('the stored-row schema has no size limit, so an old session still opens', () => {
    expect(ok(Message, { ...msg, payload: sized(1_000_001), at: rep(65) })).toBe(true)
  })
})

describe('Message', () => {
  // `clarify` stays a valid stored step: sessions saved before GNOCL hold such messages (read only).
  const msg = { role: 'user', step: 'clarify', payload: { answers: [] }, at: '2026-12-02T00:00:00.000Z' }
  it('accepts a valid message', () => {
    expect(ok(Message, msg)).toBe(true)
    expect(ok(Message, { ...msg, role: 'assistant', payload: { name: 'x' } })).toBe(true)
  })
  it('rejects bad role, step, missing payload or at', () => {
    expect(ok(Message, { ...msg, role: 'system' })).toBe(false)
    expect(ok(Message, { ...msg, step: 'done' })).toBe(false)
    expect(ok(Message, { role: 'user', step: 'clarify', at: 'x' })).toBe(false)
    expect(ok(Message, { ...msg, at: '' })).toBe(false)
  })
})

describe('TurnRequest', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'write a poem' }
  const files = (n: number) => Array.from({ length: n }, (_, i) => ({ path: `f${i}.md`, content: 'x' }))

  it('accepts a minimal request', () => {
    expect(ok(TurnRequest, base)).toBe(true)
  })
  it('sessionId is a uuid', () => {
    expect(ok(TurnRequest, { ...base, sessionId: 'nope' })).toBe(false)
  })
  it('claudeSessionId is a uuid or null (N1)', () => {
    expect(ok(TurnRequest, { ...base, claudeSessionId: uuid })).toBe(true)
    expect(ok(TurnRequest, { ...base, claudeSessionId: '--dangerous-flag' })).toBe(false)
    expect(ok(TurnRequest, { ...base, claudeSessionId: '' })).toBe(false)
    const missing: Record<string, unknown> = { ...base }
    delete missing.claudeSessionId
    expect(ok(TurnRequest, missing)).toBe(false)
  })
  it('step is an enum', () => {
    expect(ok(TurnRequest, { ...base, step: 'other' })).toBe(false)
  })
  it('TurnRequest rejects step clarify', () => {
    expect(ok(TurnRequest, { ...base, step: 'clarify' })).toBe(false)
    expect(ok(TurnRequest, { ...base, step: 'generate' })).toBe(true)
  })
  it('the Library catalog fields are gone: libraryItems and libraryResumed are dropped', () => {
    const got = TurnRequest.parse({ ...base, libraryItems: [{ type: 'skill', plugin: '', name: 'x', description: null }], libraryResumed: true, outputType: 'skill' })
    expect('libraryItems' in got).toBe(false)
    expect('libraryResumed' in got).toBe(false)
    expect('outputType' in got).toBe(false)
  })
  it('keywords and links are optional and absent by default', () => {
    const got = TurnRequest.parse(base)
    expect(got.keywords).toBeUndefined()
    expect(got.links).toBeUndefined()
  })
  it('keywords: up to 12 picks of domain and keyword, unique on both ignoring case (shape only, no dictionary membership)', () => {
    const kw = (n: number) => Array.from({ length: n }, (_, i) => ({ domain: 'Core technical', keyword: `kw${i}` }))
    expect(MAX_KEYWORDS).toBe(12)
    expect(ok(TurnRequest, { ...base, keywords: [] })).toBe(true)
    expect(ok(TurnRequest, { ...base, keywords: kw(12) })).toBe(true)
    expect(ok(TurnRequest, { ...base, keywords: kw(13) })).toBe(false)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Backend', keyword: 'Go' }, { domain: 'Backend', keyword: 'go' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Backend', keyword: 'Cache' }, { domain: 'backend', keyword: 'CACHE' }] })).toBe(false)
    // the same term in two domains is two picks
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Backend', keyword: 'Cache' }, { domain: 'Frontend', keyword: 'Cache' }] })).toBe(true)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Nowhere', keyword: 'not in any dictionary' }] })).toBe(true)
    expect(ok(TurnRequest, { ...base, keywords: ['Go'] })).toBe(false)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Backend', keyword: '' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: '', keyword: 'Go' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, keywords: [{ domain: 'Backend', keyword: 'Go', meaning: 'x' }] })).toBe(false)
  })
  it('links: up to 5 unique skill, plugin or mcp refs; a command is not linkable', () => {
    const link = (i: number) => ({ type: 'skill', plugin: '', name: `s${i}` })
    expect(MAX_LINKS).toBe(5)
    expect(ok(TurnRequest, { ...base, links: Array.from({ length: 5 }, (_, i) => link(i)) })).toBe(true)
    expect(ok(TurnRequest, { ...base, links: Array.from({ length: 6 }, (_, i) => link(i)) })).toBe(false)
    expect(ok(TurnRequest, { ...base, links: [link(1), link(1)] })).toBe(false)
    expect(ok(TurnRequest, { ...base, links: [{ type: 'command', plugin: 'p', name: 'c' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, links: [{ type: 'plugin', plugin: '', name: 'tt' }, { type: 'mcp', plugin: '', name: 'github' }] })).toBe(true)
    expect(ok(TurnRequest, { ...base, links: [{ ...link(1), name: 'bad name' }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, links: [{ ...link(1), description: 'long list' }] })).toBe(false)
  })
  it('intent 1..4000 (AC30)', () => {
    expect(ok(TurnRequest, { ...base, intent: '' })).toBe(false)
    expect(ok(TurnRequest, { ...base, intent: rep(4000) })).toBe(true)
    expect(ok(TurnRequest, { ...base, intent: rep(4001) })).toBe(false)
  })
  it('message 1..4000', () => {
    expect(ok(TurnRequest, { ...base, message: '' })).toBe(false)
    expect(ok(TurnRequest, { ...base, message: rep(4000) })).toBe(true)
    expect(ok(TurnRequest, { ...base, message: rep(4001) })).toBe(false)
  })
  it('answers from an older client are dropped, not carried', () => {
    expect(TurnRequest.parse({ ...base, answers: [{ questionId: 'q', optionId: 'o', freeText: null }] })).not.toHaveProperty('answers')
  })
  it('files reuse GeneratedFile: 1..50, content <= 100000, safe paths', () => {
    expect(ok(TurnRequest, { ...base, files: files(1) })).toBe(true)
    expect(ok(TurnRequest, { ...base, files: files(50) })).toBe(true)
    expect(ok(TurnRequest, { ...base, files: files(0) })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: files(51) })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: [{ path: 'a.md', content: rep(100_001) }] })).toBe(false)
    expect(ok(TurnRequest, { ...base, files: [{ path: '../a.md', content: 'x' }] })).toBe(false)
  })
  it('history <= 100 messages', () => {
    const m = { role: 'user', step: 'clarify', payload: 'x', at: 't' }
    expect(ok(TurnRequest, { ...base, history: Array(100).fill(m) })).toBe(true)
    expect(ok(TurnRequest, { ...base, history: Array(101).fill(m) })).toBe(false)
  })
})

describe('CancelRequest and BridgeErrorBody', () => {
  it('cancel needs a uuid', () => {
    expect(ok(CancelRequest, { sessionId: uuid })).toBe(true)
    expect(ok(CancelRequest, { sessionId: 'x' })).toBe(false)
  })
  it('error body shape', () => {
    expect(ok(BridgeErrorBody, { error: { code: 'timeout', message: 'm' } })).toBe(true)
    expect(ok(BridgeErrorBody, { error: { code: 'timeout' } })).toBe(false)
    expect(ok(BridgeErrorBody, { code: 'timeout' })).toBe(false)
  })
})

describe('category suggestion (GCAT)', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'x' }
  const result = { name: 'a', summary: 's', files: [{ path: 'prompt.md', content: 'x' }] }

  it('a turn carries category names and a result may name one category or null', () => {
    expect(ok(TurnRequest, base)).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: ['Writing', 'Coding'] })).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: Array.from({ length: 100 }, (_, i) => `c${i}`) })).toBe(true)
    expect(ok(TurnRequest, { ...base, categories: Array.from({ length: 101 }, (_, i) => `c${i}`) })).toBe(false)
    expect(ok(TurnRequest, { ...base, categories: [''] })).toBe(false)
    expect(ok(TurnRequest, { ...base, categories: ['a'.repeat(41)] })).toBe(false)
    expect(ok(GenerationResult, result)).toBe(true)
    expect(ok(GenerationResult, { ...result, category: 'Writing' })).toBe(true)
    expect(ok(GenerationResult, { ...result, category: null })).toBe(true)
    expect(ok(GenerationResult, { ...result, category: 3 })).toBe(false)
    expect(GenerationResult.parse({ ...result, category: 'Writing' }).category).toBe('Writing')
  })
})

describe('tag suggestion (PTAG)', () => {
  const base = { sessionId: uuid, claudeSessionId: null, step: 'generate', intent: 'x' }
  const result = { name: 'a', summary: 's', files: [{ path: 'prompt.md', content: 'x' }] }
  const tagsOf = (tags: unknown) => GenerationResult.parse({ ...result, tags }).tags

  it('a generation result may carry up to 3 normalized tags', () => {
    expect(GenerationResult.parse(result).tags).toBeUndefined()
    expect(tagsOf(['debug', 'frontend', 'code review'])).toEqual(['debug', 'frontend', 'code review'])
    // normalized: NFC, lowercase, single spaces, trimmed
    expect(tagsOf(['  Code   Review ', 'DEBUG'])).toEqual(['code review', 'debug'])
    // invalid and duplicate tags are dropped silently, never a parse error
    expect(tagsOf(['a,b', '', 'x'.repeat(33), 'zero​width', 3, null, 'Debug', 'debug', 'test'])).toEqual(['debug', 'test'])
    // capped at 3, first kept
    expect(tagsOf(['a', 'b', 'c', 'd', 'e'])).toEqual(['a', 'b', 'c'])
    // not an array reads as no suggestion
    expect(tagsOf('debug')).toBeUndefined()
    expect(tagsOf([])).toEqual([])
    // idempotent: a stored result parses to the same list
    const once = tagsOf(['B', 'a', 'B'])
    expect(tagsOf(once)).toEqual(once)
    expect(ok(PromptResult, { ...result, tags: ['Debug', 3] })).toBe(true)
  })

  it('a 20-emoji tag (40 UTF-16 units, 20 code points) is a valid turn tag and a valid result tag; 33 code points is not', () => {
    const emoji20 = '😀'.repeat(20)
    expect(ok(TurnRequest, { ...base, tags: [emoji20] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: ['😀'.repeat(32)] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: ['😀'.repeat(33)] })).toBe(false)
    expect(tagsOf([emoji20, '😀'.repeat(33), 'ok'])).toEqual([emoji20, 'ok'])
    expect(ok(GenerationResult, { ...result, tags: ['😀'.repeat(33)] })).toBe(true)
  })

  it('a turn carries up to 50 existing tag names', () => {
    expect(ok(TurnRequest, base)).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: [] })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: Array.from({ length: 50 }, (_, i) => `t${i}`) })).toBe(true)
    expect(ok(TurnRequest, { ...base, tags: Array.from({ length: 51 }, (_, i) => `t${i}`) })).toBe(false)
    expect(ok(TurnRequest, { ...base, tags: [''] })).toBe(false)
    expect(ok(TurnRequest, { ...base, tags: ['a'.repeat(33)] })).toBe(false)
  })
})

describe('PromptSpec (GSPLIT P2 answer)', () => {
  const spec = { prompt_body: '## Mục tiêu\nx', assumptions: ['a'] }

  it('accepts a body with or without assumptions', () => {
    expect(ok(PromptSpec, spec)).toBe(true)
    expect(ok(PromptSpec, { ...spec, assumptions: [] })).toBe(true)
  })
  it('both keys are required', () => {
    expect(ok(PromptSpec, { prompt_body: 'x' })).toBe(false)
    expect(ok(PromptSpec, { assumptions: [] })).toBe(false)
  })
  it('the body is 1..100000 characters', () => {
    expect(ok(PromptSpec, { ...spec, prompt_body: '' })).toBe(false)
    expect(ok(PromptSpec, { ...spec, prompt_body: rep(100_000) })).toBe(true)
    expect(ok(PromptSpec, { ...spec, prompt_body: rep(100_001) })).toBe(false)
  })
  it('assumptions: at most 20, each 1..4000 characters', () => {
    expect(ok(PromptSpec, { ...spec, assumptions: Array.from({ length: 20 }, () => 'a') })).toBe(true)
    expect(ok(PromptSpec, { ...spec, assumptions: Array.from({ length: 21 }, () => 'a') })).toBe(false)
    expect(ok(PromptSpec, { ...spec, assumptions: [rep(4001)] })).toBe(false)
  })
})

describe('KeywordsRequest (step K, ADR-0023)', () => {
  const req = { sessionId: uuid, intent: 'làm app bán bánh online', dictionary: [{ domain: 'Front-end', keywords: ['React', 'SEO'] }] }
  it('accepts an idea in any language and the names by domain', () => {
    expect(ok(KeywordsRequest, req)).toBe(true)
    expect(ok(KeywordsRequest, { ...req, dictionary: [] })).toBe(true)
  })
  it('needs a uuid session, a non-empty intent of at most 4000 characters, and a dictionary', () => {
    expect(ok(KeywordsRequest, { ...req, sessionId: 'x' })).toBe(false)
    expect(ok(KeywordsRequest, { ...req, intent: '' })).toBe(false)
    expect(ok(KeywordsRequest, { ...req, intent: rep(4001) })).toBe(false)
    expect(ok(KeywordsRequest, { sessionId: uuid, intent: 'x' })).toBe(false)
  })
  it('names only: an extra field (meaning, section) is refused', () => {
    expect(ok(KeywordsRequest, { ...req, dictionary: [{ domain: 'a', keywords: ['b'], meaning: 'm' }] })).toBe(false)
    expect(ok(KeywordsRequest, { ...req, extra: 1 })).toBe(false)
  })
  it('bounds: at most 64 domains, 400 names a domain, 3000 names in all', () => {
    const domain = (i: number, n: number) => ({ domain: `d${i}`, keywords: Array.from({ length: n }, (_, k) => `k${i}-${k}`) })
    expect(ok(KeywordsRequest, { ...req, dictionary: Array.from({ length: 64 }, (_, i) => domain(i, 1)) })).toBe(true)
    expect(ok(KeywordsRequest, { ...req, dictionary: Array.from({ length: 65 }, (_, i) => domain(i, 1)) })).toBe(false)
    expect(ok(KeywordsRequest, { ...req, dictionary: [domain(0, 400)] })).toBe(true)
    expect(ok(KeywordsRequest, { ...req, dictionary: [domain(0, 401)] })).toBe(false)
    expect(ok(KeywordsRequest, { ...req, dictionary: Array.from({ length: 8 }, (_, i) => domain(i, 375)) })).toBe(true)
    expect(ok(KeywordsRequest, { ...req, dictionary: Array.from({ length: 8 }, (_, i) => domain(i, 376)) })).toBe(false)
  })
  it('each name follows the KeywordPick rule: 1-64 printable ASCII, trimmed', () => {
    for (const bad of ['', ' x', 'x ', rep(65), 'Mục', 'a\nb']) {
      expect(ok(KeywordsRequest, { ...req, dictionary: [{ domain: 'd', keywords: [bad] }] }), JSON.stringify(bad)).toBe(false)
      expect(ok(KeywordsRequest, { ...req, dictionary: [{ domain: bad, keywords: ['k'] }] }), JSON.stringify(bad)).toBe(false)
    }
    expect(ok(KeywordsRequest, { ...req, dictionary: [{ domain: 'UI/UX design', keywords: [rep(64), 'C++', '.NET'] }] })).toBe(true)
  })
})

describe('KeywordsResponse and KeywordChoice (step K)', () => {
  const pick = (i: number) => ({ domain: 'Front-end', keyword: `k${i}` })
  it('the response holds 0 to 12 picks; [] is a valid answer', () => {
    expect(ok(KeywordsResponse, { keywords: [] })).toBe(true)
    expect(ok(KeywordsResponse, { keywords: Array.from({ length: MAX_KEYWORDS }, (_, i) => pick(i)) })).toBe(true)
    expect(ok(KeywordsResponse, { keywords: Array.from({ length: MAX_KEYWORDS + 1 }, (_, i) => pick(i)) })).toBe(false)
    expect(ok(KeywordsResponse, {})).toBe(false)
  })
  it('the model answer is only domain and keyword strings with generous bounds: the route, not the schema, drops wrong ones', () => {
    expect(ok(KeywordChoice, { keywords: [{ domain: 'Mục lục', keyword: 'không có' }] })).toBe(true)
    expect(ok(KeywordChoice, { keywords: Array.from({ length: 30 }, (_, i) => pick(i)) })).toBe(true)
    expect(ok(KeywordChoice, { keywords: [{ domain: 'a' }] })).toBe(false)
    expect(ok(KeywordChoice, { keywords: 'x' })).toBe(false)
    expect(ok(KeywordChoice, {})).toBe(false)
  })
})
