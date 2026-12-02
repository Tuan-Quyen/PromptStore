import { AuthRetryableFetchError } from '@supabase/supabase-js'
import { describe, expect, it } from 'vitest'
import { classifyError, GENERIC_MESSAGE, NETWORK_MESSAGE, toUserMessage } from './errors'

const pg = (code: string, message = '', extra: Record<string, unknown> = {}) => ({
  code,
  message,
  details: '',
  hint: '',
  ...extra,
})

describe('toUserMessage', () => {
  it('unique violation -> Category already exists (PROM-AC20, E10)', () => {
    const err = pg('23505', 'duplicate key value violates unique constraint "categories_user_name_key"')
    expect(classifyError(err)).toBe('duplicate')
    expect(toUserMessage(err)).toBe('Category already exists')
  })

  it('protect trigger P0001 system_category_protected -> Other cannot be changed (PROM-AC22a)', () => {
    expect(toUserMessage(pg('P0001', 'system_category_protected'))).toBe("Other can't be changed")
    expect(toUserMessage(pg('P0001', 'x', { details: 'system_category_protected' }))).toBe("Other can't be changed")
  })

  it('other P0001 messages are not the protect error', () => {
    expect(classifyError(pg('P0001', 'something else'))).toBe('unknown')
  })

  it('RLS refusal 42501 and HTTP 403 -> permission copy', () => {
    expect(toUserMessage(pg('42501', 'new row violates row-level security policy'))).toBe(
      "You don't have permission to do that.",
    )
    expect(classifyError({ status: 403, message: 'forbidden' })).toBe('forbidden')
  })

  it('401, PGRST301 and expired JWT -> session expired (PROM-AC7 path)', () => {
    for (const err of [{ status: 401, message: 'x' }, pg('PGRST301', 'JWT expired'), pg('', 'JWT expired')]) {
      expect(classifyError(err)).toBe('sessionExpired')
      expect(toUserMessage(err)).toBe('Session expired. Sign in again.')
    }
  })

  it('network failures, as returned by PostgREST or thrown by fetch -> connection copy', () => {
    const cases = [
      pg('', 'TypeError: Failed to fetch'),
      new TypeError('Failed to fetch'),
      new AuthRetryableFetchError('fetch failed', 0),
      { message: 'NetworkError when attempting to fetch resource.' },
    ]
    for (const err of cases) expect(toUserMessage(err)).toBe(NETWORK_MESSAGE)
  })

  it('a Postgres error whose text mentions fetch is not a network error', () => {
    expect(classifyError(pg('23514', 'failed to fetch rows check'))).toBe('unknown')
  })

  it('unknown, null and non-objects fall back to the given copy, else the generic copy', () => {
    expect(toUserMessage(pg('XX000', 'boom'))).toBe(GENERIC_MESSAGE)
    expect(toUserMessage(pg('XX000', 'boom'), "Couldn't rename. Try again.")).toBe("Couldn't rename. Try again.")
    for (const err of [null, undefined, 'text', 42]) expect(toUserMessage(err, 'fb')).toBe('fb')
  })

  it('never leaks raw database text', () => {
    expect(toUserMessage(pg('XX000', 'secret internal detail'))).not.toContain('secret')
  })
})
