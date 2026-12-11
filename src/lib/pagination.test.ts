import { describe, expect, it } from 'vitest'
import { PAGE_SIZE, clampPage, pageCount, pageRange, parsePage } from './pagination'

describe('pagination helpers (PAGE)', () => {
  it('page size is 20', () => {
    expect(PAGE_SIZE).toBe(20)
  })

  it.each([
    [1, { from: 0, to: 19 }],
    [2, { from: 20, to: 39 }],
    [5, { from: 80, to: 99 }],
  ])('pageRange(%i) is the 0-based inclusive range', (page, range) => {
    expect(pageRange(page)).toEqual(range)
  })

  it.each([
    [0, 1],
    [1, 1],
    [20, 1],
    [21, 2],
    [40, 2],
    [41, 3],
  ])('pageCount(%i) = %i and is never below 1', (total, count) => {
    expect(pageCount(total)).toBe(count)
  })

  it.each([
    [null, 1],
    ['', 1],
    ['abc', 1],
    ['0', 1],
    ['-3', 1],
    ['2.5', 1],
    ['1e2', 1],
    [' 2', 1],
    ['1', 1],
    ['7', 7],
  ])('parsePage(%j) = %i', (raw, page) => {
    expect(parsePage(raw)).toBe(page)
  })

  it('clampPage keeps the page inside 1..pageCount', () => {
    expect(clampPage(0, 100)).toBe(1)
    expect(clampPage(3, 100)).toBe(3)
    expect(clampPage(9, 100)).toBe(5)
    expect(clampPage(4, 0)).toBe(1)
  })
})
