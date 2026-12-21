import type { PromptSpec, TurnRequest } from '@shared/generator'
import {
  CATEGORIES_NOTICE,
  HISTORY_NOTICE,
  KEYWORDS_NOTICE,
  LIMITS,
  LINKED_ITEMS_NOTICE,
  OUTPUT_LANGUAGE_RULE,
  OUTPUT_ONLY_RULE,
  SUMMARY_LANGUAGE_RULE,
  TAGS_NOTICE,
  TAGS_RULE,
  categoriesBlock,
  tagsBlock,
  historyBlock,
  keywordsBlock,
  linkedItemsBlock,
  section,
  untrustedData,
  type DataBlock,
} from './shared'

/*
 * Step `generate` is two `claude -p` calls (DICT, ADR-0023; P1 and the Library block are gone), each with its own
 * pure prompt builder:
 *   P2 viet-prompt-spec   -> PromptSpec      (writes the prompt body in English)
 *   P3 dong-goi-ket-qua   -> PromptResult    (name, summary, category, the one file)
 * The bridge itself prepends the call lines of the linked items to the file after P3 (routes/generator.ts).
 * The pieces shared with refine live in ./shared. No I/O, no env.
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
// P2 viet-prompt-spec
// ---------------------------------------------------------------------------------------------

export type SpecInput = Pick<TurnRequest, 'intent'> & Partial<Pick<TurnRequest, 'history' | 'keywords' | 'links'>>

/** GSPEC: a prompt is a compact spec (what, why, done, limits), never a rewritten process. */
const SPEC_RULES = [
  // G1
  'Output: a single prompt. Never generate a skill, an MCP server configuration or a plugin.',
  // F1
  'Shape: the prompt is a compact spec with short `##` sections named exactly Goal, Context, Requirements, Constraints, Done when; the only other headings are "## Stage N: <name>" and a last "## Keywords" (only as the keywords rule says): a multi-stage idea gets one block per stage, headed that way, with the same sections inside (inline labels are fine).',
  // F3
  'Then: Goal: one sentence, the outcome and why. Context: the inputs ({{variables}}) and the facts the idea gives. Requirements: up to 7 bullets for an idea that builds something, 5 otherwise, each a checkable outcome that defines "done", written for a builder agent: rewrite the idea\'s vague or everyday wording into the precise professional terms a senior practitioner of the idea\'s domain would use (the chosen keywords first, plus standard terms of that domain) and fix misspelled terms; precise terms describe the asked work, they never add work. Map every vague or misspelled word of the idea to its expert concept; none may stay vague or be dropped. One bullet may cover several mapped words. When the idea names a stack, engine or platform, state each Requirement with that stack\'s own built-in tools and components by their exact names (the stack\'s own built-in tools and components for the work the idea asks for, and only those), as a senior of that stack would: they are how the asked work is done, so they are not unasked technology; still no third-party packages, services or extras the idea did not ask for. Cover what the idea states, plus what the people who use the result forget to say but need in daily use (correct or delete a mistake, data is still there after closing; the owner changes their own content only when someone runs it for others (a shop, a class, a salon), never for a personal or family tool used by the person who asked), only where it fits the idea; the Requirements cover the person\'s task to its natural end, not only the first half: what happens after the main result (done, paid, sent, finished, reviewed); no generic quality criteria, ordering, grouping, severity ranking, formats or extra deliverables the idea did not ask for. Fewer bullets are fine. A named stack or an expert task (review, audit, debug) keeps its own stack and invents no behaviour the idea does not state.',
  // T16
  'Sample content: when the idea needs content to show, give realistic sample content big enough to use for real from day one, not a token handful; never ask for a small number.',
  'Nothing unasked: no sign-up or accounts, offline mode, several languages, notifications, payments, or named framework, platform, API style or architecture, unless the idea asks for it or plainly cannot work without it; and no locks, forced order, levels to unlock, limits, quotas or gates the idea does not ask for. When something must be private to an owner, ask for the lightest protection, and never make the other people who use it sign up.',
  'When the idea builds something people read or use, add a Constraint: its interface and sample content are in the language the idea is written in (name that language), unless the idea says otherwise.',
  'When the idea builds software and names no technology, add a Constraint: the builder picks the simplest technology, the result opens in a normal browser (phone or computer), starts with as few steps as possible, and comes with plain-word instructions to open it. Not for an idea that is not software, nor one that names its technology.',
  // F4
  'Constraints: the limits the idea states plus the obvious scope limit of the task; stop or approval points go here; no invented stop points, failure branches or approval gates. Done when: the checks that show the deliverable is finished, and its form.',
  // F5
  'Omit a section the idea gives nothing for; never fill one with invented content.',
  // F6
  'Specify what, why, done and limits; never how-to steps, checklists, report templates or tool tips, except the Keywords section.',
  // F8
  'Typically 600-1500 characters (a multi-stage idea up to about 2000).',
  // O6, F9
  'Use {{variable}} placeholders (optionally {{variable|default}}) for the parts the user will fill in later. At most 4 {{variables}}, only for values that change per use; each {{name}} appears once in the prompt, and add "|default" only when the idea gives that value. A build idea has no {{variables}} at all: the person pastes it as it is; names and content (shop name, prices, opening hours) are realistic samples the owner changes in the result.',
  // O7
  OUTPUT_LANGUAGE_RULE,
]

const SPEC_OUTPUT = [
  'Output: a PromptSpec with exactly these keys:',
  '- "prompt_body": the prompt itself, as plain text (not JSON, no code fence around it).',
  '- "assumptions": the assumptions you made, as an array of short strings; an empty array when none.',
].join('\n')

/** P2 stdin prompt: the idea (+ chosen keywords, matched call lines, history after an E14 restart) -> the prompt body and its assumptions. */
export function buildSpecPrompt(input: SpecInput): string {
  const history = historyBlock(input.history)
  const keywords = keywordsBlock(input.keywords)
  const linked = linkedItemsBlock(input.links)
  const blocks: DataBlock[] = [
    ...(history ? [history] : []),
    { name: 'intent', text: input.intent },
    ...(keywords ? [keywords] : []),
    ...(linked ? [linked] : []),
  ]
  const task = lines([
    "Task: write a single prompt for the user's idea and return it as a PromptSpec.",
    history ? HISTORY_NOTICE : '',
    // G2, G3
    "The intent block is the user's idea, and the only input you get from the user: do not ask questions. Make sensible assumptions for whatever the idea leaves open; list one in \"assumptions\" only when it changes the output, never in the prompt body as a requirement, constraint or stop point.",
    keywords ? KEYWORDS_NOTICE : '',
    linked ? LINKED_ITEMS_NOTICE : '',
  ])
  return frame('1 of 2: viet-prompt-spec', task, [...SPEC_RULES, SPEC_OUTPUT].join('\n'), blocks, 'PromptSpec')
}

// ---------------------------------------------------------------------------------------------
// P3 dong-goi-ket-qua
// ---------------------------------------------------------------------------------------------

/** `intent` is only read for the language of the summary; always sent by the route. */
export type PackageInput = Partial<Pick<TurnRequest, 'categories' | 'tags' | 'intent'>> & { spec: PromptSpec }

/** Mirrors `PromptResult` / `checkFiles`. */
function packageRules(withIntent: boolean): string {
  return [
    'Output: a GenerationResult for a single prompt.',
    `- "name": kebab-case (lowercase letters and digits joined by single hyphens), 1-${LIMITS.name} characters.`,
    `- "summary": 1-${LIMITS.summary} characters, what the result is and how to use it, at most 3 short sentences.`,
    `- "files": exactly 1 entry {path, content}: for example "prompt.md". Its content is the prompt_body verbatim, must not be empty and is at most ${LIMITS.fileContent} characters.`,
    `- Path: a relative POSIX path, at most ${LIMITS.path} characters, every segment only ASCII letters, digits, ".", "_" or "-". No leading "/", no backslash, no drive letter, no empty, "." or ".." segment.`,
    '- A ".json" file must be valid JSON.',
    `- ${OUTPUT_LANGUAGE_RULE}`,
    ...(withIntent ? [`- ${SUMMARY_LANGUAGE_RULE}`] : []),
    TAGS_RULE,
  ].join('\n')
}

/** P3 stdin prompt: P2's body (+ the idea for the summary's language, categories, tags) -> the PromptResult. */
export function buildPackagePrompt(input: PackageInput): string {
  const { spec } = input
  const categories = categoriesBlock(input.categories)
  const tags = tagsBlock(input.tags)
  const blocks: DataBlock[] = [
    ...(input.intent ? [{ name: 'intent', text: input.intent }] : []),
    { name: 'prompt_body', text: spec.prompt_body },
    { name: 'assumptions', text: JSON.stringify(spec.assumptions, null, 2) },
    ...(categories ? [categories] : []),
    ...(tags ? [tags] : []),
  ]
  const task = lines([
    'Task: package the prompt_body as a GenerationResult. Never change prompt_body: it is the content of the one file, character for character.',
    // G3b
    'Mention every entry of assumptions in the summary.',
    categories ? CATEGORIES_NOTICE : '',
    tags ? TAGS_NOTICE : '',
  ])
  return frame('2 of 2: dong-goi-ket-qua', task, packageRules(Boolean(input.intent)), blocks, 'GenerationResult')
}
