/** Minimum length of the bridge token; used by bridge/src/config.ts and vite.config.ts. */
export const BRIDGE_TOKEN_MIN_LENGTH = 32

/** Default bridge port written to a new .data/bridge.json. */
export const BRIDGE_DEFAULT_PORT = 8787

/**
 * Vite dev server port; the default allowed origin of the bridge. Fixed and uncommon on purpose: 5173 is every Vite
 * project's default, so another project on that origin could read this app's localStorage (bridge token, Supabase config).
 * vite.config.ts sets `strictPort`, so the server exits instead of drifting to another port.
 */
export const DEV_SERVER_PORT = 4717

/** The old default dev port; an existing .data/bridge.json holding exactly this default origin is migrated on load. */
export const LEGACY_DEV_SERVER_PORT = 5173
