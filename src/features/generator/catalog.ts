import type { QueryClient } from "@tanstack/react-query";
import {
  MAX_CATEGORIES,
  MAX_CATEGORY_NAME,
  MAX_TURN_TAGS,
} from "@shared/generator";
import {
  LIBRARY_MAX_ITEMS,
  refKey,
  type LibraryCatalogItem,
} from "@shared/library";
import {
  list as listCategories,
  type Category,
} from "@/features/categories/api";
import { categoryKeys } from "@/features/categories/keys";
import { listTags } from "@/features/prompts/api";
import { promptKeys } from "@/features/prompts/keys";
import { normalizeTag } from "@/features/prompts/tags";
import { flattenScan, type LibraryRow } from "@/features/library";
import { libraryScanQuery } from "@/features/library/hooks";

/**
 * The scan as the turn's catalog: command and skill entries only (an MCP name has no description and would fail the
 * request), none from a plugin that is turned off (Claude cannot call it), one entry per identity, at most LIBRARY_MAX_ITEMS.
 */
export function toCatalog(
  rows: readonly LibraryRow[] | undefined,
): LibraryCatalogItem[] {
  const seen = new Set<string>();
  const out: LibraryCatalogItem[] = [];
  for (const { type, plugin, name, description, argument_hint, disabled } of rows ?? []) {
    if ((type !== "command" && type !== "skill") || disabled) continue;
    const item: LibraryCatalogItem = { type, plugin, name, description };
    if (argument_hint) item.argument_hint = argument_hint;
    const key = refKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
    if (out.length === LIBRARY_MAX_ITEMS) break;
  }
  return out;
}

/** The scan for a turn: reuses one under 30 s old, waits for a scan in flight, and is `[]` when it fails (the turn still runs). */
export async function loadCatalog(
  client: QueryClient,
): Promise<LibraryCatalogItem[]> {
  try {
    return toCatalog(flattenScan(await client.fetchQuery(libraryScanQuery())));
  } catch {
    return [];
  }
}

/**
 * The user's own category names for a turn: the system "Other" is left out (null already means Other on save),
 * one entry per name (case-insensitive), names the bridge would refuse are skipped, at most MAX_CATEGORIES.
 */
export function toCategoryNames(
  rows: readonly Category[] | undefined,
): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const { name, is_system } of rows ?? []) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (
      is_system ||
      trimmed === "" ||
      trimmed.length > MAX_CATEGORY_NAME ||
      seen.has(key)
    )
      continue;
    seen.add(key);
    out.push(trimmed);
    if (out.length === MAX_CATEGORIES) break;
  }
  return out;
}

/** The user's category names for a turn: `[]` when the list cannot be loaded (the turn still runs, with no suggestion). */
export async function loadCategoryNames(
  client: QueryClient,
): Promise<string[]> {
  try {
    return toCategoryNames(
      await client.fetchQuery({
        queryKey: categoryKeys.list,
        queryFn: listCategories,
        staleTime: 30_000,
      }),
    );
  } catch {
    return [];
  }
}

/**
 * The user's existing tag names for a turn (PTAG), most used first (`listTags` order): names that are not in normal form
 * (the bridge would refuse them) are skipped, one entry per name, at most MAX_TURN_TAGS.
 */
export function toTagNames(
  rows: readonly { tag: string }[] | undefined,
): string[] {
  const out: string[] = [];
  for (const { tag } of rows ?? []) {
    if (normalizeTag(tag) !== tag || out.includes(tag)) continue;
    out.push(tag);
    if (out.length === MAX_TURN_TAGS) break;
  }
  return out;
}

/** The user's tag names for a turn: `[]` when they cannot be loaded (the turn still runs; Claude may still suggest new tags). */
export async function loadTagNames(client: QueryClient): Promise<string[]> {
  try {
    return toTagNames(
      await client.fetchQuery({
        queryKey: promptKeys.tags,
        queryFn: listTags,
        staleTime: 30_000,
      }),
    );
  } catch {
    return [];
  }
}
