/** Rows per page on the Prompts and Library lists. */
export const PAGE_SIZE = 20

/** 0-based inclusive row range for Supabase `.range(from, to)`; `page` is 1-based. */
export function pageRange(page: number): { from: number; to: number } {
  return { from: (page - 1) * PAGE_SIZE, to: page * PAGE_SIZE - 1 }
}

/** Number of pages for `total` rows; at least 1 so an empty list still has a page 1. */
export function pageCount(total: number): number {
  return Math.max(1, Math.ceil(total / PAGE_SIZE))
}

/** Keeps `page` inside 1..pageCount(total). */
export function clampPage(page: number, total: number): number {
  return Math.min(Math.max(1, page), pageCount(total))
}

/** Reads a `?page=` value: a plain positive integer, anything else is page 1. */
export function parsePage(raw: string | null): number {
  if (raw === null || !/^[1-9]\d*$/.test(raw)) return 1
  const n = Number(raw)
  return Number.isSafeInteger(n) ? n : 1
}
