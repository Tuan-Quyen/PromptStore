import { afterEach, describe, expect, it, vi } from 'vitest'
import { LIBRARY_MAX_FILE_BYTES } from '@shared/library'
import type { Built } from '@shared/libraryFiles'
import { buildCandidates, wantedFor, type SourceType } from './addSources'
import { readPicked } from './dropFiles'
import { skillFile, zip } from './skillArchive.testkit'

const candidatesFromFiles = async (type: SourceType, files: File[]) => buildCandidates(type, await readPicked(files, wantedFor(type)))

function picked(path: string, text = '', size?: number): File {
  const f = new File([text], path.split('/').pop() ?? path)
  if (path.includes('/')) Object.defineProperty(f, 'webkitRelativePath', { value: path })
  if (size !== undefined) Object.defineProperty(f, 'size', { value: size })
  return f
}

const fm = (name: string | null, description: string) => `---\n${name ? `name: ${name}\n` : ''}description: ${description}\n---\nbody`

const summary = (b: Built[]) =>
  b.map((x) => (x.ok ? `${x.item.type}:${x.item.plugin}:${x.item.name}` : `invalid:${x.name}:${x.reason}`))

afterEach(() => vi.restoreAllMocks())

describe('Skill (LMAN-AC27, AC28, AC29, E7)', () => {
  it('builds one row per dropped .md file and refuses other files with "Only .md files"', async () => {
    const out = await candidatesFromFiles('skill', [
      picked('one.md', fm('one', 'First')),
      picked('two.md', fm('two', 'Second')),
      picked('three.md', fm('three', 'Third')),
      picked('notes.txt', 'x'),
    ])
    expect(summary(out)).toEqual(['skill::one', 'skill::two', 'skill::three', 'invalid:notes.txt:Only .md files'])
  })

  it('reads every .md of a dropped folder', async () => {
    const out = await candidatesFromFiles('skill', [picked('s/a.md', fm('a', 'A')), picked('s/b.md', fm('b', 'B')), picked('s/logo.png')])
    expect(summary(out)).toEqual(['skill::a', 'skill::b'])
  })

  it('names a file without frontmatter by its file name, a folder SKILL.md by its folder, a lone SKILL.md invalid', async () => {
    const out = await candidatesFromFiles('skill', [picked('pdf-tools.md', 'just text'), picked('pdf/SKILL.md', 'no fm')])
    expect(summary(out)).toEqual(['skill::pdf-tools', 'skill::pdf'])
    const lone = await candidatesFromFiles('skill', [picked('SKILL.md', 'no fm')])
    expect(summary(lone)).toEqual(['invalid:SKILL.md:Needs a name: add `name:` to the frontmatter'])
    const first = out[0]
    expect(first?.ok && first.item.description).toBeNull()
  })

  it('shows bad names, broken frontmatter and oversized files as invalid rows next to good ones (AC29)', async () => {
    const out = await candidatesFromFiles('skill', [
      picked('bad.md', fm('bad name!', 'x')),
      picked('broken.md', '---\nname: x\nno end'),
      picked('big.md', 'x', LIBRARY_MAX_FILE_BYTES + 1),
      picked('good.md', fm('good', 'ok')),
    ])
    expect(summary(out).sort()).toEqual(
      [
        'invalid:bad name!:Name isn\'t valid',
        "invalid:broken:Can't read the frontmatter",
        'invalid:big.md:File too large (max 100 KB)',
        'skill::good',
      ].sort(),
    )
  })

  it('a renamed file is a new name (E7)', async () => {
    const out = await candidatesFromFiles('skill', [picked('renamed.md', fm(null, 'same body'))])
    expect(summary(out)).toEqual(['skill::renamed'])
  })
})

const pluginFiles = (root: string, name = 'technical-team') => [
  picked(`${root}/.claude-plugin/plugin.json`, JSON.stringify({ name })),
  picked(`${root}/commands/feature.md`, fm(null, 'Build a feature')),
  picked(`${root}/skills/review/SKILL.md`, fm('review', 'Review code')),
  picked(`${root}/README.md`, '# readme'),
  picked(`${root}/agents/a.md`, 'x'),
]

describe('Plugin (LMAN-AC32, AC33, AC34)', () => {
  it('lists the commands and skills of a dropped plugin folder under the plugin name', async () => {
    const out = await candidatesFromFiles('plugin', pluginFiles('whatever-folder'))
    expect(summary(out)).toEqual(['command:technical-team:feature', 'skill:technical-team:review'])
  })

  it('uses the folder name without plugin.json, or when its name is not valid', async () => {
    const noJson = pluginFiles('my-plugin').slice(1)
    expect(summary(await candidatesFromFiles('plugin', noJson))[0]).toBe('command:my-plugin:feature')
    const bad = [picked('my-plugin/.claude-plugin/plugin.json', '{"name":"bad name!"}'), ...noJson]
    expect(summary(await candidatesFromFiles('plugin', bad))[0]).toBe('command:my-plugin:feature')
    const broken = [picked('my-plugin/.claude-plugin/plugin.json', '{nope'), ...noJson]
    expect(summary(await candidatesFromFiles('plugin', broken))[0]).toBe('command:my-plugin:feature')
  })

  it('says "Nothing to add in this folder" for a folder without commands or skills', async () => {
    const out = await candidatesFromFiles('plugin', [picked('empty/README.md', 'x'), picked('empty/src/a.ts', 'x')])
    expect(summary(out)).toEqual(['invalid:empty:Nothing to add in this folder'])
  })

  it('asks for a folder when loose files are dropped', async () => {
    const out = await candidatesFromFiles('plugin', [picked('feature.md', 'x')])
    expect(summary(out)).toEqual(['invalid:feature.md:Drop a plugin folder'])
  })

  it('reads two dropped folders as two plugins', async () => {
    const out = await candidatesFromFiles('plugin', [...pluginFiles('a', 'alpha'), ...pluginFiles('b', 'beta')])
    expect(summary(out).filter((s) => s.startsWith('command'))).toEqual(['command:alpha:feature', 'command:beta:feature'])
  })

  it('shows an oversized command as invalid and keeps the rest', async () => {
    const out = await candidatesFromFiles('plugin', [picked('p/commands/big.md', 'x', LIBRARY_MAX_FILE_BYTES + 1), picked('p/commands/ok.md', 'x')])
    expect(summary(out)).toEqual(['command:p:ok', 'invalid:big.md:File too large (max 100 KB)'])
  })
})

describe('MCP files are never read (ADR-0019)', () => {
  it('an .mcp.json inside a plugin folder yields no item and is not read', async () => {
    const files = [picked('p/commands/go.md', fm(null, 'Go')), picked('p/.mcp.json', '{"mcpServers":{"db":{"command":"npx"}}}')]
    expect(summary(await candidatesFromFiles('plugin', files))).toEqual(['command:p:go'])
  })

  it('a folder holding only an .mcp.json has nothing to add', async () => {
    const out = await candidatesFromFiles('plugin', [picked('p/.mcp.json', '{"mcpServers":{"db":{"command":"npx"}}}')])
    expect(summary(out)).toEqual(['invalid:p:Nothing to add in this folder'])
  })
})

describe('.skill archive (LSKILL)', () => {
  it('a .skill file becomes one skill candidate named from SKILL.md', async () => {
    const bytes = zip([
      { name: 'demo-skill/SKILL.md', data: fm('demo-skill', 'Does things') },
      { name: 'demo-skill/references/a.md', data: 'ref' },
    ])
    const out = await candidatesFromFiles('skill', [skillFile('demo-skill.skill', bytes)])
    expect(summary(out)).toEqual(['skill::demo-skill'])
  })

  it('names from the folder without frontmatter name; a bad archive is one invalid row; .md still works beside it', async () => {
    const out = await candidatesFromFiles('skill', [
      skillFile('f.skill', zip([{ name: 'folder-name/SKILL.md', data: 'no fm' }])),
      skillFile('bad.skill', Buffer.from('nope')),
      picked('one.md', fm('one', 'First')),
    ])
    expect(summary(out)).toEqual([
      'skill::folder-name',
      'skill::one',
      expect.stringMatching(/^invalid:bad\.skill:.*not a valid/i),
    ])
  })

  it('a .skill is not a plugin file', async () => {
    const out = await candidatesFromFiles('plugin', [skillFile('demo.skill', zip([{ name: 'd/SKILL.md', data: 'x' }]))])
    expect(summary(out)).toEqual(['invalid:demo.skill:Drop a plugin folder'])
  })
})
