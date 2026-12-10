import type { QueryClient } from "@tanstack/react-query";
import { MAX_CATEGORIES, MAX_CATEGORY_NAME } from "@shared/generator";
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
import { list } from "@/features/library/api";
import type { LibraryRow } from "@/features/library";
import { queryKeys } from "@/lib/queryKeys";

/**
 * The Library as the turn's catalog: command and skill rows only (a stray `plugin` or legacy `mcp` row would fail the request),
 * one entry per identity, at most LIBRARY_MAX_ITEMS.
 */
export function toCatalog(
  rows: readonly LibraryRow[] | undefined,
): LibraryCatalogItem[] {
  const seen = new Set<string>();
  const out: LibraryCatalogItem[] = [];
  for (const { type, plugin, name, description, argument_hint } of rows ?? []) {
    if (type !== "command" && type !== "skill") continue;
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

/** The whole Library for a turn: waits for a load in flight, and is `[]` when it fails (the turn still runs). */
export async function loadCatalog(
  client: QueryClient,
): Promise<LibraryCatalogItem[]> {
  try {
    return toCatalog(
      await client.fetchQuery({
        queryKey: queryKeys.library,
        queryFn: list,
        staleTime: 30_000,
      }),
    );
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
