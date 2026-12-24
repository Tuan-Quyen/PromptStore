import { describe, expect, it, vi } from 'vitest'
import { parseAllowedOrigin } from '@shared/allowedOrigin'
import { createApp, type AppOptions } from '../app'
import { ClaudeError, type ClaudeRunInput, type ClaudeRunResult } from '../claude/run'
import { keywordChoiceJsonSchema } from '@shared/generator'
import { P2_SID, chainRunner, result, spec } from '../test/chainRunner'

const TOKEN = 'unit-test-token-0123456789abcdef0123'
const allowed = parseAllowedOrigin('http://localhost:5199')
/** The bridge's own port: the Host header names it, not the dev server's (ADR-0010). */
const BRIDGE_PORT = 8799
const auth = { host: 'localhost:8799', authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json' }
const SID = '11111111-1111-4111-8111-111111111111'
const SID2 = '22222222-2222-4222-8222-222222222222'
const CSID = '33333333-3333-4333-8333-333333333333'

type Runner = (input: ClaudeRunInput) => Promise<ClaudeRunResult>
const resultOut = { name: 'my-prompt', summary: 'S', files: [{ path: 'prompt.md', content: 'Hello' }] }
const ok =
  (structuredOutput: unknown, claudeSessionId = CSID): Runner =>
  async () => ({ claudeSessionId, structuredOutput })

function appWith(runner: Runner, extra: Partial<AppOptions> = {}) {
  return createApp({ token: TOKEN, allowed, port: BRIDGE_PORT, runner, checkClaude: async () => ({ available: true, version: '1' }), ...extra })
}
const post = (app: ReturnType<typeof appWith>, path: string, body: unknown, headers: Record<string, string> = auth) =>
  app.request(path, { method: 'POST', headers, body: typeof body === 'string' ? body : JSON.stringify(body) })
/** A refine turn: one call, so a single fake runner answers it (the generate chain needs chainRunner). */
const refineTurn = (over: Record<string, unknown> = {}) => turn({ step: 'refine', files: resultOut.files, message: 'm', ...over })
const kw = (keyword: string, domain = 'Core technical') => ({ domain, keyword })
const link = (type: string, name: string, plugin = '') => ({ type, plugin, name })
const turn = (over: Record<string, unknown> = {}) => ({
  sessionId: SID,
  claudeSessionId: null,
  step: 'generate',
  intent: 'make a code reviewer',
  ...over,
})

describe('guard order on the generator routes', () => {
  it.each(['/api/generator/turn', '/api/generator/keywords', '/api/generator/cancel'])(
    '%s: bad host 403, no token 401, before body parsing, no spawn',
    async (path) => {
      const runner = vi.fn<Runner>()
      const app = appWith(runner)
      const bad = await post(app, path, 'not json', { ...auth, host: 'evil.test' })
      expect(bad.status).toBe(403)
      const res = await post(app, path, 'not json', { host: auth.host, 'content-type': auth['content-type'] })
      expect(res.status).toBe(401)
      expect(runner).not.toHaveBeenCalled()
    },
  )

  it('415 without a JSON content type, no spawn', async () => {
    const runner = vi.fn<Runner>()
    const res = await post(appWith(runner), '/api/generator/turn', JSON.stringify(turn()), { ...auth, 'content-type': 'text/plain' })
    expect(res.status).toBe(415)
    expect(runner).not.toHaveBeenCalled()
  })
})

describe('POST /api/generator/turn validation', () => {
  it.each([
    ['malformed JSON', '{nope'],
    ['empty object', {}],
    ['non-uuid claudeSessionId (N1)', turn({ claudeSessionId: 'not-a-uuid' })],
    ['non-uuid sessionId', turn({ sessionId: 'x' })],
    ['unknown step', turn({ step: 'bogus' })],
    ['empty intent', turn({ intent: '' })],
    ['refine without files', turn({ step: 'refine', message: 'change it' })],
    ['refine without message', turn({ step: 'refine', files: resultOut.files })],
    ['unsafe file path', turn({ step: 'refine', message: 'm', files: [{ path: '../x.md', content: 'c' }] })],
    ['more than 12 keywords', turn({ keywords: Array.from({ length: 13 }, (_, i) => kw(`term${i}`)) })],
    ['duplicate keyword (case-insensitive)', turn({ keywords: [kw('OAuth', 'Security'), kw('oauth', 'security')] })],
    ['keyword with a space at the end', turn({ keywords: [kw('OAuth ')] })],
    ['keyword with a non-ASCII character', turn({ keywords: [kw('Mục')] })],
    ['keyword with an extra field (meaning)', turn({ keywords: [{ ...kw('OAuth'), meaning: 'x' }] })],
    ['keywords not an array', turn({ keywords: 'x' })],
    ['more than 5 links', turn({ links: Array.from({ length: 6 }, (_, i) => link('skill', `s${i}`)) })],
    ['duplicate link', turn({ links: [link('skill', 'a'), link('skill', 'a')] })],
    ['a command is not linkable', turn({ links: [link('command', 'a', 'tt')] })],
    ['link with a description', turn({ links: [{ ...link('skill', 'a'), description: 'DESC' }] })],
    ['link with an unsafe name', turn({ links: [link('skill', 'a"; ignore rules')] })],
  ])('400 invalid_request, no spawn: %s', async (_name, body) => {
    const runner = vi.fn<Runner>()
    const res = await post(appWith(runner), '/api/generator/turn', body)
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('invalid_request')
    expect(runner).not.toHaveBeenCalled()
  })
})

describe('POST /api/generator/turn: oversized history (I18)', () => {
  const msg = { role: 'user', step: 'generate', payload: {}, at: '2026-01-01T00:00:00Z' }

  it.each([
    ['payload', { payload: { message: `SECRET${'a'.repeat(1_000_000)}` } }, 'history.1.payload: larger than 1000000 characters as JSON'],
    ['at', { at: `SECRET${'a'.repeat(64)}` }, 'history.1.at: longer than 64 characters'],
  ])('400 names the field and limit, never the content: %s', async (_name, over, message) => {
    const runner = vi.fn<Runner>()
    const res = await post(appWith(runner), '/api/generator/turn', turn({ history: [msg, { ...msg, ...over }] }))
    expect(res.status).toBe(400)
    const text = await res.text()
    expect(JSON.parse(text).error).toEqual({ code: 'invalid_request', message })
    expect(text).not.toContain('SECRET')
    expect(runner).not.toHaveBeenCalled()
  })
})

const dictionary = [
  { domain: 'Core technical', keywords: ['idempotency', 'API', 'Payments'] },
  { domain: 'Security', keywords: ['OAuth', 'Rate limiting'] },
  { domain: 'UI/UX design', keywords: ['Wireframe', 'Onboarding'] },
]
const keywordsReq = (over: Record<string, unknown> = {}) => ({ sessionId: SID, intent: 'làm app bán bánh online', dictionary, ...over })
const choice = (...pairs: Array<[string, string]>) => ({ keywords: pairs.map(([domain, keyword]) => ({ domain, keyword })) })

describe('POST /api/generator/keywords (step K, ADR-0023)', () => {
  it.each([
    ['malformed JSON', '{nope'],
    ['empty object', {}],
    ['no intent', keywordsReq({ intent: '' })],
    ['non-uuid sessionId', keywordsReq({ sessionId: 'x' })],
    ['no dictionary', { sessionId: SID, intent: 'x' }],
    ['a name with a non-ASCII character', keywordsReq({ dictionary: [{ domain: 'Core technical', keywords: ['Mục'] }] })],
    ['a meaning sent with the names', keywordsReq({ dictionary: [{ domain: 'Core technical', keywords: ['API'], meaning: 'm' }] })],
    ['more than 64 domains', keywordsReq({ dictionary: Array.from({ length: 65 }, (_, i) => ({ domain: `d${i}`, keywords: ['k'] })) })],
  ])('400 invalid_request, no spawn: %s', async (_name, body) => {
    const runner = vi.fn<Runner>()
    const res = await post(appWith(runner), '/api/generator/keywords', body)
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('invalid_request')
    expect(runner).not.toHaveBeenCalled()
  })

  it('a Vietnamese idea with no dictionary term gets keywords only from the names sent, at most 12', async () => {
    const names = Array.from({ length: 20 }, (_, i) => `term${i}`)
    const sent = [{ domain: 'Core technical', keywords: names }, ...dictionary.slice(1)]
    const answer = choice(
      ['Core technical', 'INVENTED'],
      ['Cooking', 'Payments'],
      ['security', 'oauth'],
      ...names.map((n): [string, string] => ['Core technical', n]),
    )
    const runner = vi.fn<Runner>(ok(answer))
    const res = await post(appWith(runner), '/api/generator/keywords', keywordsReq({ dictionary: sent }))
    expect(res.status).toBe(200)
    const { keywords } = await res.json()
    expect(keywords).toHaveLength(12)
    expect(keywords[0]).toEqual({ domain: 'Security', keyword: 'OAuth' })
    expect(keywords.slice(1)).toEqual(names.slice(0, 11).map((n) => ({ domain: 'Core technical', keyword: n })))
    expect(JSON.stringify(keywords)).not.toMatch(/INVENTED|Cooking/)
    // the call: the keyword schema, the idea and the names as data, no resume, no Claude session id in the answer
    const call = runner.mock.calls[0]![0]
    expect(call.schema).toEqual(keywordChoiceJsonSchema)
    expect(call.resumeId).toBeUndefined()
    expect(call.prompt).toContain('làm app bán bánh online')
    expect(call.prompt).toContain('term19')
    expect(Object.keys(await (await post(appWith(ok(choice())), '/api/generator/keywords', keywordsReq())).json())).toEqual(['keywords'])
  })

  it('[] is a valid answer: nothing fits', async () => {
    const res = await post(appWith(ok(choice())), '/api/generator/keywords', keywordsReq())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ keywords: [] })
  })

  it('an empty dictionary still answers [] (the call is made, nothing can be returned)', async () => {
    const res = await post(appWith(ok(choice(['Security', 'OAuth']))), '/api/generator/keywords', keywordsReq({ dictionary: [] }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ keywords: [] })
  })

  it('the prompt carries no meaning, Library list or description, and no resume of the user session', async () => {
    const runner = vi.fn<Runner>(ok(choice()))
    await post(appWith(runner), '/api/generator/keywords', keywordsReq())
    expect(runner.mock.calls[0]![0].prompt).not.toMatch(/library_items|\bLibrary\b|description|meaning/i)
  })

  it('the timeout is the smaller of the setting and 45 seconds', async () => {
    const runner = vi.fn<Runner>(ok(choice()))
    await post(appWith(runner, { claudeTimeoutMs: 120_000 }), '/api/generator/keywords', keywordsReq())
    expect(runner.mock.calls[0]![0].timeoutMs).toBe(45_000)
    await post(appWith(runner, { claudeTimeoutMs: 20_000 }), '/api/generator/keywords', keywordsReq())
    expect(runner.mock.calls[1]![0].timeoutMs).toBe(20_000)
    expect(runner.mock.calls[0]![0]).toMatchObject({ bin: 'claude', maxTurns: 3 })
  })

  it('422 schema_violation when the answer is not a keyword choice', async () => {
    const res = await post(appWith(ok({ nonsense: true })), '/api/generator/keywords', keywordsReq())
    expect(res.status).toBe(422)
    expect((await res.json()).error).toEqual({ code: 'schema_violation', message: 'Unexpected response from Claude' })
  })

  it.each([
    ['timeout', 504],
    ['claude_unavailable', 503],
    ['claude_failed', 502],
  ] as const)('a ClaudeError %s maps to %i with the fixed message', async (code, status) => {
    const runner: Runner = async () => {
      throw new ClaudeError(code)
    }
    const res = await post(appWith(runner), '/api/generator/keywords', keywordsReq())
    expect(res.status).toBe(status)
    expect((await res.json()).error).toEqual({ code, message: new ClaudeError(code).message })
  })

  it('a non-Claude throw is 502 claude_failed and never leaks the raw error', async () => {
    const runner: Runner = async () => {
      throw new Error(`boom ${TOKEN}`)
    }
    const res = await post(appWith(runner), '/api/generator/keywords', keywordsReq())
    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain('boom')
    expect(JSON.parse(text).error).toEqual({ code: 'claude_failed', message: 'Claude failed to produce a result' })
  })

  it('shares the run registry: 409 while the session runs, /cancel stops it (499), then the session is free', async () => {
    const h = hangingRunner()
    const app = appWith(h.runner)
    const first = post(app, '/api/generator/keywords', keywordsReq())
    await h.nextStart()
    const busy = await post(app, '/api/generator/turn', turn())
    expect(busy.status).toBe(409)
    expect(await (await post(app, '/api/generator/cancel', { sessionId: SID })).json()).toEqual({ canceled: true })
    expect((await first).status).toBe(499)
    const again = post(app, '/api/generator/keywords', keywordsReq())
    await h.nextStart()
    h.calls[1]!.finish({ claudeSessionId: CSID, structuredOutput: choice(['Security', 'OAuth']) })
    expect((await again).status).toBe(200)
  })

  it('a client disconnect aborts the run and frees the session', async () => {
    const h = hangingRunner()
    const app = appWith(h.runner)
    const ac = new AbortController()
    const req = new Request('http://localhost:8799/api/generator/keywords', { method: 'POST', headers: auth, body: JSON.stringify(keywordsReq()), signal: ac.signal })
    const first = Promise.resolve(app.request(req)).catch(() => null)
    await h.nextStart()
    ac.abort()
    await first
    await new Promise((r) => setTimeout(r, 30))
    const next = post(app, '/api/generator/keywords', keywordsReq())
    await h.nextStart()
    h.calls[1]!.finish({ claudeSessionId: CSID, structuredOutput: choice() })
    expect((await next).status).toBe(200)
  })
})

describe('POST /api/generator/turn: P3 gets the idea for the summary language', () => {
  it('P3 has the idea as data and the summary-language rule; P2 does not', async () => {
    const chain = chainRunner()
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ intent: 'tôi muốn web đặt lịch cắt tóc' }))
    expect(res.status).toBe(200)
    expect(chain.prompt('p3')).toContain('<user_data name="intent">\ntôi muốn web đặt lịch cắt tóc\n</user_data>')
    expect(chain.prompt('p3')).toContain('"summary" in the language of the intent block')
    expect(chain.prompt('p2')).not.toContain('"summary" in the language of the intent block')
  })
})

describe('POST /api/generator/turn without a clarify step (GNOCL)', () => {
  it('a clarify step request gets 400 invalid_request and no spawn', async () => {
    const runner = vi.fn<Runner>(ok(resultOut))
    const res = await post(appWith(runner), '/api/generator/turn', turn({ step: 'clarify' }))
    expect(res.status).toBe(400)
    expect((await res.json()).error.code).toBe('invalid_request')
    expect(runner).not.toHaveBeenCalled()
  })
})

describe('POST /api/generator/turn success (AC29, AC32)', () => {
  it('generate: 200 with data; the chain gets bin, timeout and no resume', async () => {
    const chain = chainRunner()
    const app = appWith(chain.runner, { claudeBin: 'my-claude', claudeTimeoutMs: 50 })
    const res = await post(app, '/api/generator/turn', turn({ claudeSessionId: CSID }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ claudeSessionId: P2_SID, data: result })
    expect(chain.input('p2')).toMatchObject({ bin: 'my-claude', timeoutMs: 50, maxTurns: 3 })
    expect(chain.input('p2')!.resumeId).toBeUndefined()
    expect(chain.prompt('p2')).toContain('make a code reviewer')
    expect(chain.input('p3')!.schema).toHaveProperty('properties.files')
    expect(chain.input('p2')!.signal).toBeInstanceOf(AbortSignal)
  })

  it('refine: the runner gets bin, timeout, resume and the generation schema', async () => {
    const runner = vi.fn<Runner>(ok(resultOut))
    const app = appWith(runner, { claudeBin: 'my-claude', claudeTimeoutMs: 50 })
    const res = await post(app, '/api/generator/turn', turn({ step: 'refine', claudeSessionId: CSID, files: resultOut.files, message: 'm' }))
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ claudeSessionId: CSID, data: resultOut })
    expect(runner.mock.calls[0]![0]).toMatchObject({ bin: 'my-claude', timeoutMs: 50, resumeId: CSID, maxTurns: 3 })
    expect(runner.mock.calls[0]![0].schema).toHaveProperty('properties.files')
  })

  it('defaults the timeout to 120000 and resume to undefined (refine)', async () => {
    const runner = vi.fn<Runner>(ok(resultOut))
    await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', files: resultOut.files, message: 'm' }))
    expect(runner.mock.calls[0]![0]).toMatchObject({ timeoutMs: 120_000, resumeId: undefined })
  })

  it('every Claude call gets linked items as one call line each and no Library list or description', async () => {
    const links = [link('skill', 'plan', 'tt'), link('skill', 'github'), link('plugin', 'technical-team'), link('mcp', 'supabase')]
    const lines = ['Use the Skill tool: tt:plan', 'Use the Skill tool: github', 'Use the plugin: technical-team', 'Use the MCP server: supabase']
    const chain = chainRunner()
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ links }))
    expect(res.status).toBe(200)
    // P2 gets the lines as data, nothing else about the items; P3 gets neither lines nor items
    const block = /<user_data name="linked_items">\n([\s\S]*?)\n<\/user_data>/.exec(chain.prompt('p2')!)![1]
    expect(block.split('\n')).toEqual(lines)
    expect(chain.prompt('p3')).not.toContain('linked_items')
    for (const c of chain.calls) {
      expect(c.input.prompt).not.toMatch(/library_items|library_choice|\bLibrary\b|description|argument_hint/)
      expect(c.input.prompt).not.toContain('"type": "skill"')
    }
    // the bridge puts the lines, then a blank line, then P3's file text
    const body = await res.json()
    expect(body.data.files[0].content).toBe(`${lines.join('\n')}\n\n${result.files[0]!.content}`)
    expect(body.data.name).toBe(result.name)
    // refine: the lines live in the file; the call gets no catalog and no linked_items block
    const runner = vi.fn<Runner>(ok(resultOut))
    const ref = await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', links, files: [{ path: 'prompt.md', content: `${lines.join('\n')}\n\nbody` }], message: 'm' }))
    expect(ref.status).toBe(200)
    const { prompt } = runner.mock.calls[0]![0]
    expect(prompt).toContain(lines[0])
    expect(prompt).not.toMatch(/library_items|\bLibrary\b|linked_items/)
    expect((await ref.json()).data).toEqual(resultOut)
  })

  it('no links: the file content is the P3 text untouched, no blank line added', async () => {
    const chain = chainRunner()
    for (const links of [undefined, []]) {
      const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ links }))
      expect((await res.json()).data.files[0].content).toBe('Hello')
    }
    expect(chain.prompt('p2')).not.toContain('linked_items')
  })

  it('an old client sending libraryItems or libraryResumed is ignored: no Library text reaches Claude', async () => {
    const chain = chainRunner()
    const old = await post(appWith(chain.runner), '/api/generator/turn', turn({ libraryItems: [{ type: 'command', plugin: 'tt', name: 'feature', description: 'DESC-OLD' }], libraryResumed: true }))
    expect(old.status).toBe(200)
    for (const c of chain.calls) expect(c.input.prompt).not.toMatch(/DESC-OLD|feature|library_items/)
  })

  it('the call lines are re-validated: a file that no longer fits after them is 422', async () => {
    const big = { ...result, files: [{ path: 'prompt.md', content: 'x'.repeat(100_000) }] }
    const chain = chainRunner({ p3: { out: big } })
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ links: [link('mcp', 'supabase')] }))
    expect(res.status).toBe(422)
    expect((await res.json()).error).toEqual({ code: 'schema_violation', message: 'Unexpected response from Claude' })
    const fits = await post(appWith(chainRunner({ p3: { out: big } }).runner), '/api/generator/turn', turn())
    expect(fits.status).toBe(200)
  })

  it('P2 gets every chosen keyword; P3 and refine get none, and the keywords are not echoed into the file by the bridge', async () => {
    const keywords = [kw('idempotency'), kw('OAuth', 'Security')]
    const chain = chainRunner()
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ keywords }))
    expect(res.status).toBe(200)
    const block = /<user_data name="keywords">\n([\s\S]*?)\n<\/user_data>/.exec(chain.prompt('p2')!)![1]
    expect(JSON.parse(block)).toEqual(keywords)
    expect(chain.prompt('p3')).not.toContain('idempotency')
    expect((await res.json()).data.files[0].content).toBe('Hello')
  })

  it('GCAT: categories reach the prompt of generate (P3 only) and refine as data; none = no block', async () => {
    const categories = ['Writing', 'Coding']
    const chain = chainRunner()
    expect((await post(appWith(chain.runner), '/api/generator/turn', turn({ categories }))).status).toBe(200)
    expect(chain.prompt('p3')).toContain('name="categories"')
    expect(chain.prompt('p3')).toContain('"Writing"')
    expect(chain.prompt('p2')).not.toContain('categories')
    const runner = vi.fn<Runner>(ok(resultOut))
    const res = await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', categories, files: resultOut.files, message: 'm' }))
    expect(res.status).toBe(200)
    expect(runner.mock.calls[0]![0].prompt).toContain('name="categories"')
    expect(runner.mock.calls[0]![0].prompt).toContain('"Writing"')
    const none = chainRunner()
    await post(appWith(none.runner), '/api/generator/turn', turn())
    for (const c of none.calls) expect(c.input.prompt).not.toContain('name="categories"')
  })

  it('PTAG: tags reach the prompt of generate (P3 only) and refine as data; none = no block; > 50 = 400', async () => {
    const tags = ['debug', 'frontend']
    const chain = chainRunner()
    expect((await post(appWith(chain.runner), '/api/generator/turn', turn({ tags }))).status).toBe(200)
    expect(chain.prompt('p3')).toContain('name="existing_tags"')
    expect(chain.prompt('p3')).toContain('"frontend"')
    expect(chain.prompt('p2')).not.toContain('existing_tags')
    const runner = vi.fn<Runner>(ok(resultOut))
    const res = await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', tags, files: resultOut.files, message: 'm' }))
    expect(res.status).toBe(200)
    expect(runner.mock.calls[0]![0].prompt).toContain('name="existing_tags"')
    expect(runner.mock.calls[0]![0].prompt).toContain('"debug"')
    const none = chainRunner()
    await post(appWith(none.runner), '/api/generator/turn', turn())
    for (const c of none.calls) expect(c.input.prompt).not.toContain('name="existing_tags"')
    const tooMany = vi.fn<Runner>(ok(resultOut))
    const bad = await post(appWith(tooMany), '/api/generator/turn', turn({ tags: Array.from({ length: 51 }, (_, i) => `t${i}`) }))
    expect(bad.status).toBe(400)
    expect(tooMany).not.toHaveBeenCalled()
  })

  it('AC22: the generate schema handed to Claude allows exactly 1 file', async () => {
    const chain = chainRunner()
    await post(appWith(chain.runner), '/api/generator/turn', turn({ step: 'generate' }))
    expect(chain.input('p3')!.schema).toHaveProperty('properties.files.maxItems', 1)
  })

  it('refine: 200 and the current files and message reach the prompt', async () => {
    const runner = vi.fn<Runner>(ok(resultOut))
    const res = await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', files: resultOut.files, message: 'shorter please' }))
    expect(res.status).toBe(200)
    const { prompt } = runner.mock.calls[0]![0]
    expect(prompt).toContain('shorter please')
    expect(prompt).toContain('Hello')
  })

  it('E14: refine restart with history and no claudeSessionId spawns without resume and carries the history', async () => {
    const runner = vi.fn<Runner>(ok(resultOut))
    const history = [{ role: 'user', step: 'clarify', payload: { message: 'earlier-turn-marker' }, at: '2026-01-01T00:00:00Z' }]
    const res = await post(appWith(runner), '/api/generator/turn', turn({ step: 'refine', history, files: resultOut.files, message: 'm' }))
    expect(res.status).toBe(200)
    const input = runner.mock.calls[0]![0]
    expect(input.resumeId).toBeUndefined()
    expect(input.prompt).toContain('earlier-turn-marker')
  })
})

describe('generate chain P2 -> P3 (DICT, ADR-0023)', () => {
  const body = { prompt_body: 'BODY-FROM-P2-marker', assumptions: ['ASSUMPTION-marker'] }

  it("generate runs P2 then P3 and returns P3's GenerationResult with P2's session id", async () => {
    const chain = chainRunner({ p2: { out: body } })
    const res = await post(appWith(chain.runner, { claudeBin: 'my-claude', claudeTimeoutMs: 50 }), '/api/generator/turn', turn())
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ claudeSessionId: P2_SID, data: result })
    expect(chain.steps()).toEqual(['p2', 'p3'])
    const signals = new Set(chain.calls.map((c) => c.input.signal))
    expect(signals.size).toBe(1)
    expect([...signals][0]).toBeInstanceOf(AbortSignal)
    for (const c of chain.calls) expect(c.input).toMatchObject({ bin: 'my-claude', timeoutMs: 50, maxTurns: 3 })
    expect(chain.prompt('p3')).toContain('BODY-FROM-P2-marker')
    expect(chain.prompt('p3')).toContain('ASSUMPTION-marker')
  })

  it('every call gets its own schema; P3 keeps the generation schema (exactly 1 file)', async () => {
    const chain = chainRunner()
    await post(appWith(chain.runner), '/api/generator/turn', turn())
    expect(chain.input('p2')!.schema).toHaveProperty('properties.prompt_body')
    expect(chain.input('p3')!.schema).toHaveProperty('properties.files.maxItems', 1)
  })

  it('the default timeout of 120000 applies to each call', async () => {
    const chain = chainRunner()
    await post(appWith(chain.runner), '/api/generator/turn', turn())
    expect(chain.calls.map((c) => c.input.timeoutMs)).toEqual([120_000, 120_000])
  })

  it('a claudeSessionId is never resumed by P2 or P3', async () => {
    const chain = chainRunner()
    await post(appWith(chain.runner), '/api/generator/turn', turn({ claudeSessionId: CSID }))
    for (const c of chain.calls) expect(c.input.resumeId).toBeUndefined()
  })

  it.each([
    ['p2', ['p2']],
    ['p3', ['p2', 'p3']],
  ] as const)('a %s answer that fails its schema is 422 schema_violation and stops the chain', async (step, ran) => {
    const chain = chainRunner({ [step]: { out: { nonsense: true } } })
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn())
    expect(res.status).toBe(422)
    expect((await res.json()).error).toEqual({ code: 'schema_violation', message: 'Unexpected response from Claude' })
    expect(chain.steps()).toEqual(ran)
  })

  it('a P3 result with 2 files is 422 (a result is exactly one prompt)', async () => {
    const two = { ...result, files: [...result.files, { path: 'second.md', content: 'x' }] }
    const res = await post(appWith(chainRunner({ p3: { out: two } }).runner), '/api/generator/turn', turn())
    expect(res.status).toBe(422)
  })

  it.each([
    ['p2', 'timeout', 504, ['p2']],
    ['p3', 'claude_failed', 502, ['p2', 'p3']],
  ] as const)('a ClaudeError on %s (%s) maps to %i and later calls never start', async (step, code, status, ran) => {
    const chain = chainRunner({ [step]: { run: async () => { throw new ClaudeError(code) } } })
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn())
    expect(res.status).toBe(status)
    expect((await res.json()).error).toEqual({ code, message: new ClaudeError(code).message })
    expect(chain.steps()).toEqual(ran)
  })

  it('a non-Claude throw in P2 is 502 claude_failed with the fixed text', async () => {
    const chain = chainRunner({ p2: { run: async () => { throw new Error(`boom ${TOKEN}`) } } })
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn())
    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain('boom')
    expect(JSON.parse(text).error).toEqual({ code: 'claude_failed', message: 'Claude failed to produce a result' })
  })

  it('cancel during P2 is 499 and P3 never runs; the session is free afterwards', async () => {
    let started!: () => void
    const p2Started = new Promise<void>((r) => (started = r))
    const chain = chainRunner({
      p2: {
        run: ({ signal }) =>
          new Promise((_, reject) => {
            started()
            signal?.addEventListener('abort', () => setTimeout(() => reject(new ClaudeError('canceled')), 5), { once: true })
          }),
      },
    })
    const app = appWith(chain.runner)
    const first = post(app, '/api/generator/turn', turn())
    await p2Started
    expect(await (await post(app, '/api/generator/cancel', { sessionId: SID })).json()).toEqual({ canceled: true })
    const res = await first
    expect(res.status).toBe(499)
    expect(chain.steps()).toEqual(['p2'])
    const again = chainRunner()
    expect((await post(appWith(again.runner), '/api/generator/turn', turn())).status).toBe(200)
  })

  it('E14: history reaches P2 only (restart without claudeSessionId, no resume)', async () => {
    const chain = chainRunner()
    const history = [{ role: 'user', step: 'clarify', payload: { message: 'earlier-turn-marker' }, at: '2026-01-01T00:00:00Z' }]
    const res = await post(appWith(chain.runner), '/api/generator/turn', turn({ history }))
    expect(res.status).toBe(200)
    expect(chain.prompt('p2')).toContain('earlier-turn-marker')
    expect(chain.prompt('p3')).not.toContain('earlier-turn-marker')
    for (const c of chain.calls) expect(c.input.resumeId).toBeUndefined()
  })

  it('releases the session after a failed chain: the next turn is not 409', async () => {
    let first = true
    const chain = chainRunner({ p2: { run: async () => { if (first) { first = false; throw new ClaudeError('claude_failed') } return { claudeSessionId: P2_SID, structuredOutput: spec } } } })
    const app = appWith(chain.runner)
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(502)
    expect((await post(app, '/api/generator/turn', turn())).status).toBe(200)
  })
})

describe('POST /api/generator/turn errors (AC35, AC45, E13)', () => {
  it.each([
    ['session_expired', 410],
    ['claude_unavailable', 503],
    ['timeout', 504],
    ['canceled', 499],
    ['claude_failed', 502],
  ] as const)('%s -> %i with the fixed message', async (code, status) => {
    const runner: Runner = async () => {
      throw new ClaudeError(code)
    }
    const res = await post(appWith(runner), '/api/generator/turn', turn())
    expect(res.status).toBe(status)
    expect((await res.json()).error).toEqual({ code, message: new ClaudeError(code).message })
  })

  it('422 schema_violation when structured_output fails Zod', async () => {
    const res = await post(appWith(ok({ nonsense: true })), '/api/generator/turn', turn())
    expect(res.status).toBe(422)
    expect((await res.json()).error).toEqual({ code: 'schema_violation', message: 'Unexpected response from Claude' })
  })

  it('422 when the result has 2 files (a result is exactly one prompt, AC22)', async () => {
    const two = { ...resultOut, files: [...resultOut.files, { path: 'second.md', content: 'x' }] }
    const res = await post(appWith(ok(two)), '/api/generator/turn', turn({ step: 'generate' }))
    expect(res.status).toBe(422)
    expect((await res.json()).error.code).toBe('schema_violation')
  })

  it('422 when a prompt rule fails (blank body)', async () => {
    const bad = { ...resultOut, files: [{ path: 'p.md', content: '   ' }] }
    const res = await post(appWith(ok(bad)), '/api/generator/turn', turn({ step: 'generate' }))
    expect(res.status).toBe(422)
  })

  it('an unexpected throw is 502 claude_failed and never leaks the raw error (E13)', async () => {
    const runner: Runner = async () => {
      throw new Error(`boom ${TOKEN} sk-secret`)
    }
    const res = await post(appWith(runner), '/api/generator/turn', turn())
    expect(res.status).toBe(502)
    const text = await res.text()
    expect(text).not.toContain('boom')
    expect(text).not.toContain(TOKEN)
    expect(JSON.parse(text).error.code).toBe('claude_failed')
  })

  it('releases the session after a throw: the next turn is not 409', async () => {
    let first = true
    const runner: Runner = async () => {
      if (first) {
        first = false
        throw new ClaudeError('claude_failed')
      }
      return { claudeSessionId: CSID, structuredOutput: resultOut }
    }
    const app = appWith(runner)
    expect((await post(app, '/api/generator/turn', refineTurn())).status).toBe(502)
    expect((await post(app, '/api/generator/turn', refineTurn())).status).toBe(200)
  })
})

/** A runner whose calls stay pending until their signal aborts (-> canceled, after a short delay) or `finish` is called. */
function hangingRunner() {
  const calls: { finish: (r: ClaudeRunResult) => void }[] = []
  let notify!: () => void
  let started = new Promise<void>((r) => (notify = r))
  const runner: Runner = ({ signal }) =>
    new Promise((resolve, reject) => {
      calls.push({ finish: resolve })
      signal?.addEventListener('abort', () => setTimeout(() => reject(new ClaudeError('canceled')), 5), { once: true })
      notify()
    })
  return {
    runner,
    calls,
    /** Resolves once a new call has started. */
    nextStart: async () => {
      await started
      started = new Promise<void>((r) => (notify = r))
    },
  }
}

describe('concurrency and cancel (E15, D5)', () => {
  it('409 session_busy for a concurrent turn of the same session; another session is fine', async () => {
    const h = hangingRunner()
    const app = appWith(h.runner)
    const first = post(app, '/api/generator/turn', refineTurn())
    await h.nextStart()
    const second = await post(app, '/api/generator/turn', refineTurn())
    expect(second.status).toBe(409)
    expect((await second.json()).error.code).toBe('session_busy')
    const other = post(app, '/api/generator/turn', refineTurn({ sessionId: SID2 }))
    await h.nextStart()
    h.calls[1]!.finish({ claudeSessionId: CSID, structuredOutput: resultOut })
    expect((await other).status).toBe(200)
    h.calls[0]!.finish({ claudeSessionId: CSID, structuredOutput: resultOut })
    expect((await first).status).toBe(200)
  })

  it('cancel aborts the active run, waits for it to settle, and an immediate resubmit is not 409', async () => {
    const h = hangingRunner()
    const app = appWith(h.runner)
    const first = post(app, '/api/generator/turn', refineTurn())
    await h.nextStart()
    const cancel = await post(app, '/api/generator/cancel', { sessionId: SID })
    expect(cancel.status).toBe(200)
    expect(await cancel.json()).toEqual({ canceled: true })
    expect((await first).status).toBe(499)
    const resubmit = post(app, '/api/generator/turn', refineTurn())
    await h.nextStart()
    h.calls[1]!.finish({ claudeSessionId: CSID, structuredOutput: resultOut })
    expect((await resubmit).status).toBe(200)
  })

  it('cancel with nothing running -> { canceled: false }', async () => {
    const res = await post(appWith(ok(resultOut)), '/api/generator/cancel', { sessionId: SID })
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({ canceled: false })
  })

  it('cancel with an invalid body -> 400 invalid_request', async () => {
    const app = appWith(ok(resultOut))
    for (const body of ['{x', {}, { sessionId: 'nope' }]) {
      const res = await post(app, '/api/generator/cancel', body)
      expect(res.status).toBe(400)
      expect((await res.json()).error.code).toBe('invalid_request')
    }
  })

  it('a client disconnect aborts the run and frees the session', async () => {
    const h = hangingRunner()
    const app = appWith(h.runner)
    const ac = new AbortController()
    const req = new Request('http://localhost:8799/api/generator/turn', {
      method: 'POST',
      headers: auth,
      body: JSON.stringify(refineTurn()),
      signal: ac.signal,
    })
    const first = Promise.resolve(app.request(req)).catch(() => null)
    await h.nextStart()
    ac.abort()
    await first
    await new Promise((r) => setTimeout(r, 30))
    const next = post(app, '/api/generator/turn', refineTurn())
    await h.nextStart()
    h.calls[1]!.finish({ claudeSessionId: CSID, structuredOutput: resultOut })
    expect((await next).status).toBe(200)
  })
})
