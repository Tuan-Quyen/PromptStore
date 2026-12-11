import { readdirSync, readFileSync, statSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

const root = resolve(import.meta.dirname, '..')

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = resolve(dir, name)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
}

describe('ICON: lucide-react is gone', () => {
  it('no source file imports lucide-react and package.json does not list it', () => {
    const offenders = walk(resolve(root, 'src'))
      .filter((f) => /\.(ts|tsx)$/.test(f))
      .filter((f) => /from\s+['"]lucide-react['"]/.test(readFileSync(f, 'utf8')))
      .map((f) => f.slice(root.length + 1))
    expect(offenders).toEqual([])
    const pkg = JSON.parse(readFileSync(resolve(root, 'package.json'), 'utf8'))
    expect({ ...pkg.dependencies, ...pkg.devDependencies }).not.toHaveProperty('lucide-react')
  })
})
