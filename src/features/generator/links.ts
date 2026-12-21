import { MAX_LINKS } from '@shared/generator'
import type { KeywordPick } from '@shared/dictionary'
import type { LibraryScan, LinkRef } from '@shared/library'

/** An installed item the idea calls for. `disabled`: its plugin is switched off in Claude, so it is never sent. Identity only: no description reaches a turn (ADR-0023). */
export type LinkMatch = { link: LinkRef; disabled: boolean }

const BOUND = '[A-Za-z0-9]'
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')
const wholeWord = (text: string, word: string) => new RegExp(`(?<!${BOUND})${escapeRegExp(word)}(?!${BOUND})`, 'i').test(text)

/** Names are compared with `- _ : .` read as spaces ("code review" finds code-review), whole and ignoring case; one shared word is not enough. */
const spaced = (s: string) => s.replace(/[-_:.]+/g, ' ').replace(/\s+/g, ' ').trim()

/**
 * Links are added without asking, so matching is strict (ADR-0023): a name equal to a chosen keyword matches; a name found whole in the idea matches
 * only when it is two or more words, or belongs to a plugin or an MCP server. A one-word skill (plan, run, fix) is an everyday word and never
 * matches on the idea alone.
 */
export function matchLinks(scan: LibraryScan | undefined, idea: string, keywords: readonly KeywordPick[] = []): LinkMatch[] {
  if (!scan) return []
  const text = spaced(idea)
  const chosen = new Set(keywords.map((k) => spaced(k.keyword).toLowerCase()))
  if (text === '' && chosen.size === 0) return []
  const skills: LinkMatch[] = []
  const plugins: LinkMatch[] = []
  const mcp: LinkMatch[] = []
  const seen = new Set<string>()
  const add = (into: LinkMatch[], link: LinkRef, disabled: boolean) => {
    const name = spaced(link.name)
    if (name === '') return
    const byKeyword = chosen.has(name.toLowerCase())
    const byIdea = (link.type !== 'skill' || name.includes(' ')) && wholeWord(text, name)
    if (!byKeyword && !byIdea) return
    const key = `${link.type}|${link.plugin}|${link.name}`
    if (seen.has(key)) return
    seen.add(key)
    into.push({ link, disabled })
  }
  for (const s of scan.skills) add(skills, { type: 'skill', plugin: '', name: s.name }, false)
  for (const p of scan.plugins) {
    add(plugins, { type: 'plugin', plugin: '', name: p.name }, p.disabled)
    for (const s of p.skills) add(skills, { type: 'skill', plugin: p.name, name: s.name }, p.disabled)
    for (const m of p.mcpServers) add(mcp, { type: 'mcp', plugin: p.name, name: m.name }, p.disabled)
  }
  for (const m of scan.mcpServers) add(mcp, { type: 'mcp', plugin: '', name: m.name }, false)
  return [...skills, ...plugins, ...mcp]
}

/** What a turn may carry: no turned-off item, no repeat, at most MAX_LINKS. */
export function sendableLinks(matches: readonly LinkMatch[]): LinkRef[] {
  const seen = new Set<string>()
  const out: LinkRef[] = []
  for (const { link, disabled } of matches) {
    const key = `${link.type}|${link.plugin}|${link.name}`
    if (disabled || seen.has(key)) continue
    seen.add(key)
    out.push(link)
    if (out.length === MAX_LINKS) break
  }
  return out
}

/** Deletes one exact line from the prompt text. The blank line that separated the call lines from the body goes with the last one. */
export function withoutLine(text: string, line: string): string {
  const lines = text.split('\n')
  const at = lines.indexOf(line)
  if (at < 0) return text
  lines.splice(at, 1)
  if (at === 0 && lines[0] === '') lines.shift()
  return lines.join('\n')
}
