Verdict: PASS · r1

# prompt-store-finish — security

> **T2 only.** Owner: **team-security**. PASS = no open blocking finding. Never write secret values.

## Scope
- In scope: `src/components/ExportZipButton.tsx`, `src/lib/export/{layout.ts,zip.ts}`, `src/features/generator/ResultView.tsx` (export wiring), `src/features/prompts/PromptEditor.tsx` (export, Open in Builder, variable chips), `README.md`, `.gitignore`, `.env.example` (names/shape only)
- Trust boundaries: model-produced generator result (name, file paths, contents) -> zip entries and download name; DB rows (title, files) -> zip; template text -> chips; repo files -> public git (secrets)
- Scanners: `npm audit` -> 0 vulnerabilities; `npm audit --omit=dev` -> 0; gitleaks / semgrep not available (not installed, not run); manual regex secret grep over changed files + README -> no secret
- Skipped: `.env` (forbidden by brief); live Supabase (forbidden)

## Checks (passed)
- Zip-slip: every path goes through `shared/generator/safePath.ts:isSafePath` via `checkFiles` before zipping; rejects `../x`, `a/../b`, `/abs`, `a\b`, `C:x`, `C:/x`, `./a`, `a//b`, `a/`, `''`, non-ASCII (tests `shared/generator/files.test.ts`, `qa.files.test.ts`)
- Skill prefix `<name>/`: name is a slug (`layout.ts:slugify`, `[a-z0-9-]`, empty -> kind) or Zod `KEBAB_CASE` result name (`schemas.ts:64`, parsed in `machine.ts`)
- Download filename `${name}.zip`: same slug/kebab constraint; no path chars
- Bad JSON / missing main file / unsafe path -> toast, no download, no fetch (`ExportZipButton.tsx:exportZip`; `qa.export.test.ts`)
- Object URL revoked in `finally`, also when click throws (`zip.test.ts`, `qa.export.test.ts`)
- XSS: no `dangerouslySetInnerHTML`/`innerHTML` in `src/`; chips render `{v.name}` as text (`PromptEditor.tsx:350`); toasts are text
- Open in Builder: `row.id` comes from the loaded DB row (uuid), route `/prompts/:id/build`; no open redirect
- README: no secret values; covers disable sign-up, manual admin user, anon-not-service_role, BRIDGE_TOKEN generation and server-only, never commit `.env`, allowed origin
- AC52: `git check-ignore -v .env .env.local .env.production` -> ignored by `.gitignore:5/8/6`; `.env.example` un-ignored by `!.env.example`; all `.env.example` assignments blank

## Findings
| ID | Severity | Where | Class | Test or repro of the attack | Fix direction | Status |
|---|---|---|---|---|---|---|
| new | minor | `src/lib/export/zip.ts:6` | prototype pollution / integrity | `node --input-type=module -e "import{strToU8,zipSync,unzipSync}from'./node_modules/fflate/esm/browser.js';const d={};for(const[p,c]of Object.entries(Object.fromEntries([['__proto__','abc'],['b.md','y']])))d[p]=strToU8(c);console.log(Object.keys(unzipSync(zipSync(d))))"` -> `['b.md','0/','1/','2/']` (file dropped, junk folders) | Build `data` with `Object.create(null)` or `Object.fromEntries` | open |
| new | minor | `.env.example:40` | secrets hygiene | `grep -nE "^# Example: BRIDGE_TOKEN=[0-9a-f]{64}$" .env.example` matches a random-looking 64-hex token | Use an obvious placeholder (e.g. `<64 hex chars>`) so it is never reused as a real token | open |
