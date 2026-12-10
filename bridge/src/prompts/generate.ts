import type { LibraryChoice, PromptSpec, TurnRequest } from '@shared/generator'
import {
  CATEGORIES_NOTICE,
  HISTORY_NOTICE,
  LIBRARY_RESUMED_NOTICE,
  LIMITS,
  OUTPUT_LANGUAGE_RULE,
  OUTPUT_ONLY_RULE,
  TAGS_NOTICE,
  TAGS_RULE,
  categoriesBlock,
  tagsBlock,
  historyBlock,
  libraryBlock,
  section,
  untrustedData,
  type DataBlock,
} from './shared'

/*
 * GSPLIT: step `generate` is three `claude -p` calls, each with its own pure prompt builder:
 *   P1 chon-library-item  -> LibraryChoice   (the only call that sees the Library)
 *   P2 viet-prompt-spec   -> PromptSpec      (writes the prompt body)
 *   P3 dong-goi-ket-qua   -> PromptResult    (name, summary, category, the one file)
 * The rule texts are the old buildGeneratePrompt sentences, each stated once in its owner step. The pieces shared
 * with refine live in ./shared. No I/O, no env.
 */

const PREAMBLE = 'You generate prompt-library content for a developer tool. This turn is step "generate"'

/** Common frame: preamble naming the part, `## Task`, `## Output rules`, `## Data` (notice + blocks), `## Reminder`. */
function frame(part: string, task: string, rules: string, blocks: readonly DataBlock[], result: string): string {
  const data = untrustedData(blocks)
  return [
    `${PREAMBLE}, part ${part}.`,
    section('Task', task),
    section('Output rules', rules),
    section('Data', `${data.notice}\n\n${data.body}`),
    section('Reminder', `Produce the ${result} from the data above, following only the task and output rules. ${OUTPUT_ONLY_RULE}`),
  ].join('\n\n')
}

const lines = (parts: readonly string[]): string => parts.filter(Boolean).join('\n')

// ---------------------------------------------------------------------------------------------
// P1 chon-library-item
// ---------------------------------------------------------------------------------------------

export type ChooseInput = Pick<TurnRequest, 'intent'> & Partial<Pick<TurnRequest, 'libraryItems'>> & { libraryResumed?: boolean }

const CHOOSE_RULES = [
  // L1
  "The library_items block is the user's whole Library (type, plugin, name, description, reference, and for a command its argument_hint: use it to write the item's arguments correctly), not a selection. Read the idea and decide which items, if any, help.",
  // L2, L2b
  'Pick an item only on a clear match: the idea\'s own words (task, domain, artifact) point to it; if several could fit the same job or the idea is very short, use none and say why in "note".',
  // L3
  'When an item covers the main job, add it to "items" with its "reference" text (with arguments per its argument_hint).',
  // L3b: the old prompt let a multi-stage idea use more than one item
  'A multi-stage idea may use one item per stage: add each in the order of the stages.',
  // L6
  'A partial fit is fine if one line narrows it (for example a review command limited to security findings): put that line in that item\'s "narrowing". If nothing fits, use none.',
  // L7, L8
  'Name a used item by writing exactly its "reference" text, character for character. Never invent an item and never reference a command or skill that is not in the block.',
  // L9a
  'If the idea names a command or skill that is not in the block, list it in "missing_items".',
  // L10
  'This block replaces any library_items block sent earlier in the session.',
]

const CHOOSE_OUTPUT = [
  'Output: a LibraryChoice with exactly these keys, none omitted:',
  '- "items": the chosen items, each with exactly these keys; [] when none is chosen.',
  '  - "reference": the item\'s "reference" text.',
  '  - "narrowing": the one line that narrows a partial fit, or null.',
  '  - "item_description": the item\'s description, copied from the block, or null.',
  '- "missing_items": the commands or skills the idea names that are not in the block; an empty array when none.',
  '- "note": why no item was chosen, or null.',
].join('\n')

/** P1 stdin prompt: the idea + the Library -> which item (if any) helps. */
export function buildChoosePrompt(input: ChooseInput): string {
  const library = libraryBlock(input.libraryItems)
  const blocks: DataBlock[] = [{ name: 'intent', text: input.intent }, ...(library ? [library] : [])]
  const task = lines([
    "Task: choose which Library items, if any, help with the user's idea, and return them as a LibraryChoice. You do not write the prompt itself.",
    ...CHOOSE_RULES,
    // L11: a resumed session already holds the block; true even when the Library is empty
    !library && input.libraryResumed ? LIBRARY_RESUMED_NOTICE : '',
  ])
  return frame('1 of 3: chon-library-item', task, CHOOSE_OUTPUT, blocks, 'LibraryChoice')
}

// ---------------------------------------------------------------------------------------------
// P2 viet-prompt-spec
// ---------------------------------------------------------------------------------------------

export type SpecInput = Pick<TurnRequest, 'intent'> & Partial<Pick<TurnRequest, 'history'>> & { choice: LibraryChoice | null }

/** GSPEC: a prompt is a compact spec (what, why, done, limits), never a rewritten process. */
const SPEC_RULES = [
  // G1
  'Output: a single prompt. Never generate a skill, an MCP server configuration or a plugin; a prompt may only mention the Library items in library_choice.',
  // F1
  'Shape: the prompt is a compact spec with short `##` sections named exactly Mục tiêu, Bối cảnh, Yêu cầu, Ràng buộc, Đầu ra; the only other heading is "## Giai đoạn N: <tên>": a multi-stage idea gets one block per stage, headed that way, with the same sections inside (inline labels are fine).',
  // F2
  'The first line is the "reference" of the library_choice item that covers the main job, followed by its "narrowing" line when that is set; in a multi-stage idea each stage block opens with the "reference" of that stage\'s item (and its "narrowing" line), when it has one. Cite only the items in library_choice.',
  // F3
  'Then: Mục tiêu: one sentence, the outcome and why. Bối cảnh: the inputs ({{variables}}) and the facts the idea gives. Yêu cầu: up to 5 bullets that define "done": what the idea states, plus additions with a clear basis in the idea\'s goal, its domain or the chosen Library item\'s description (item_description of each item in library_choice); no generic quality criteria, ordering, grouping, severity ranking, formats or extra deliverables the idea did not ask for. Fewer bullets are fine.',
  // F4
  'Ràng buộc: the limits the idea states plus the obvious scope limit of the task; stop or approval points go here; no invented stop points, failure branches or approval gates. Đầu ra: the form of the deliverable.',
  // F5
  'Omit a section the idea gives nothing for; never fill one with invented content.',
  // F6
  'Specify what, why, done and limits; never how-to steps, checklists, report templates or tool tips when a Library item owns the process.',
  // L4, L5, F7
  "When the prompt opens with a Library item, the sections carry only what the idea adds; never restate or extend what the item itself does (its steps, checks, formats), and never copy an item's description into the requirements.",
  // F8
  'Typically 400-1000 characters (a multi-stage idea up to about 1500).',
  // O6, F9
  'Use {{variable}} placeholders (optionally {{variable|default}}) for the parts the user will fill in later. At most 4 {{variables}}, only for values that change per use; each {{name}} appears once in the prompt (if line 1 has it, Bối cảnh does not list it again), and add "|default" only when the idea gives that value.',
  // O7
  OUTPUT_LANGUAGE_RULE,
]

const SPEC_OUTPUT = [
  'Output: a PromptSpec with exactly these keys:',
  '- "prompt_body": the prompt itself, as plain text (not JSON, no code fence around it).',
  '- "assumptions": the assumptions you made, as an array of short strings; an empty array when none.',
].join('\n')

/** P2 stdin prompt: the idea + P1's choice (+ history after an E14 restart) -> the prompt body and its assumptions. */
export function buildSpecPrompt(input: SpecInput): string {
  const history = historyBlock(input.history)
  const { choice } = input
  const blocks: DataBlock[] = [
    ...(history ? [history] : []),
    { name: 'intent', text: input.intent },
    ...(choice
      ? [
          {
            name: 'library_choice',
            text: JSON.stringify({ items: choice.items, missing_items: choice.missing_items }, null, 2),
          },
        ]
      : []),
  ]
  const task = lines([
    "Task: write a single prompt for the user's idea and return it as a PromptSpec.",
    history ? HISTORY_NOTICE : '',
    // G2, G3
    "The intent block is the user's idea, and the only input you get from the user: do not ask questions. Make sensible assumptions for whatever the idea leaves open; list one in \"assumptions\" only when it changes the output, never in the prompt body as a requirement, constraint or stop point.",
    // L9b
    'The library_choice block is the Library items already chosen for this idea (items: reference, narrowing, item_description) and the commands or skills the idea names that are not in the Library (missing_items). For each missing item, describe that step in plain words and add no stop or failure branch for it.',
  ])
  return frame('2 of 3: viet-prompt-spec', task, [...SPEC_RULES, SPEC_OUTPUT].join('\n'), blocks, 'PromptSpec')
}

// ---------------------------------------------------------------------------------------------
// P3 dong-goi-ket-qua
// ---------------------------------------------------------------------------------------------

export type PackageInput = Partial<Pick<TurnRequest, 'categories' | 'tags'>> & { spec: PromptSpec; choice: LibraryChoice | null }

/** Mirrors `PromptResult` / `checkFiles`. */
function packageRules(): string {
  return [
    'Output: a GenerationResult for a single prompt.',
    `- "name": kebab-case (lowercase letters and digits joined by single hyphens), 1-${LIMITS.name} characters.`,
    `- "summary": 1-${LIMITS.summary} characters, what the result is and how to use it, at most 3 short sentences.`,
    `- "files": exactly 1 entry {path, content}: for example "prompt.md". Its content is the prompt_body verbatim, must not be empty and is at most ${LIMITS.fileContent} characters.`,
    `- Path: a relative POSIX path, at most ${LIMITS.path} characters, every segment only ASCII letters, digits, ".", "_" or "-". No leading "/", no backslash, no drive letter, no empty, "." or ".." segment.`,
    '- A ".json" file must be valid JSON.',
    `- ${OUTPUT_LANGUAGE_RULE}`,
    TAGS_RULE,
  ].join('\n')
}

/** P3 stdin prompt: P2's body + P1's note and missing items (+ categories) -> the PromptResult. */
export function buildPackagePrompt(input: PackageInput): string {
  const { spec, choice } = input
  const categories = categoriesBlock(input.categories)
  const tags = tagsBlock(input.tags)
  const blocks: DataBlock[] = [
    { name: 'prompt_body', text: spec.prompt_body },
    { name: 'assumptions', text: JSON.stringify(spec.assumptions, null, 2) },
    ...(choice ? [{ name: 'library_choice', text: JSON.stringify({ note: choice.note, missing_items: choice.missing_items }, null, 2) }] : []),
    ...(categories ? [categories] : []),
    ...(tags ? [tags] : []),
  ]
  const task = lines([
    'Task: package the prompt_body as a GenerationResult. Never change prompt_body: it is the content of the one file, character for character.',
    // G3b, L2c, L9c
    'Mention every entry of assumptions in the summary. If library_choice has a "note", say the note in the summary. For each name in its "missing_items", say in the summary that it is not in the Library.',
    categories ? CATEGORIES_NOTICE : '',
    tags ? TAGS_NOTICE : '',
  ])
  return frame('3 of 3: dong-goi-ket-qua', task, packageRules(), blocks, 'GenerationResult')
}
