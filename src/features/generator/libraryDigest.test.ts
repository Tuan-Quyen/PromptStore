import { describe, expect, it } from 'vitest'
import type { LibraryItemInput } from '@shared/library'
import { createLibraryDigest, digestOf } from './libraryDigest'

const A: LibraryItemInput = { type: 'command', plugin: 'tt', name: 'a', description: 'da' }
const B: LibraryItemInput = { type: 'skill', plugin: 'tt', name: 'b', description: null }
const CS = '11111111-1111-4111-8111-111111111111'
const CS2 = '22222222-2222-4222-8222-222222222222'

describe('libraryDigest', () => {
  it('digestOf is order sensitive: the same items in another order differ', () => {
    expect(digestOf([A, B])).not.toBe(digestOf([B, A]))
    expect(digestOf([A, B])).toBe(digestOf([{ ...A }, { ...B }]))
  })

  it('digestOf treats a missing and a null argument_hint alike, and a set one as a change', () => {
    expect(digestOf([A])).toBe(digestOf([{ ...A, argument_hint: null }]))
    expect(digestOf([A])).not.toBe(digestOf([{ ...A, argument_hint: '<x>' }]))
  })

  it('needsLibrary: true without a Claude session id, even after markSent', () => {
    const d = createLibraryDigest()
    expect(d.needsLibrary('s', null, [A])).toBe(true)
    d.markSent('s', CS, [A])
    expect(d.needsLibrary('s', null, [A])).toBe(true)
  })

  it('needsLibrary: true when nothing was sent for this session', () => {
    expect(createLibraryDigest().needsLibrary('s', CS, [A])).toBe(true)
  })

  it('markSent then the same Library on the same Claude session -> false', () => {
    const d = createLibraryDigest()
    d.markSent('s', CS, [A, B])
    expect(d.needsLibrary('s', CS, [A, B])).toBe(false)
  })

  it('a changed Library (added, removed, description, argument_hint only, order) -> true', () => {
    const d = createLibraryDigest()
    d.markSent('s', CS, [A])
    expect(d.needsLibrary('s', CS, [A, B])).toBe(true)
    expect(d.needsLibrary('s', CS, [])).toBe(true)
    expect(d.needsLibrary('s', CS, [{ ...A, description: 'other' }])).toBe(true)
    expect(d.needsLibrary('s', CS, [{ ...A, argument_hint: '<story>' }])).toBe(true)
    d.markSent('s', CS, [A, B])
    expect(d.needsLibrary('s', CS, [B, A])).toBe(true)
  })

  it('a different Claude session id -> true', () => {
    const d = createLibraryDigest()
    d.markSent('s', CS, [A])
    expect(d.needsLibrary('s', CS2, [A])).toBe(true)
  })

  it('forget clears the record', () => {
    const d = createLibraryDigest()
    d.markSent('s', CS, [A])
    d.forget('s')
    expect(d.needsLibrary('s', CS, [A])).toBe(true)
  })

  it('records are per generator session id', () => {
    const d = createLibraryDigest()
    d.markSent('s1', CS, [A])
    expect(d.needsLibrary('s2', CS, [A])).toBe(true)
    expect(d.needsLibrary('s1', CS, [A])).toBe(false)
    d.forget('s2')
    expect(d.needsLibrary('s1', CS, [A])).toBe(false)
  })
})
