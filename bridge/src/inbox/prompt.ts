import { OUTPUT_ONLY_RULE, section, untrustedData } from '../prompts/generate'

/** Default categories created by ensure_default_categories(); Claude picks one of them. */
export const DEFAULT_CATEGORIES = ['Engineer', 'Research', 'Marketing', 'Video', 'Writing', 'Other'] as const

/**
 * The house style every inbox prompt follows: a reusable prompt the user pastes into a Claude Code session.
 * Kept in one place so the CLI, the seeds and the bridge agree on what "a good prompt" is.
 */
export const PROMPT_STYLE_RULES = [
  'The prompt is pasted into a Claude Code session to get one job done; write it as instructions to that session.',
  'Structure with "## " sections, in this order, skipping any that add nothing: Goal, Context, Task (numbered steps), Constraints, Output.',
  'Goal is one sentence. Every bullet or step is at most 2 lines. No filler, no restating, no motivational text.',
  'Constraints are concrete and checkable (what not to touch, limits, when to ask, never commit unless asked).',
  'Output says exactly what to return (a table, bullets, a file path) so the result is easy to act on.',
  'Parts that change per use become {{snake_case}} placeholders, or {{name|default}} when a sensible default exists; then isTemplate is true.',
  'Ask for evidence: read real files before concluding, label assumptions, no fabricated results.',
  'Write the prompt content in English. Write title and description in the same language as the intent (Vietnamese intent → Vietnamese title/description).',
]

export function buildInboxPrompt(input: { intent: string; category?: string | undefined }): string {
  const blocks = [{ name: 'intent', text: input.intent }]
  if (input.category) blocks.push({ name: 'category_hint', text: input.category })
  const data = untrustedData(blocks)

  return [
    section(
      'Task',
      'Write one reusable prompt for the user\'s prompt library from the intent block. The intent describes a recurring kind of work the user wants a ready-made prompt for.',
    ),
    section('Prompt style', PROMPT_STYLE_RULES.map((r) => `- ${r}`).join('\n')),
    section(
      'Fields',
      [
        '- title: short name of the job, at most 80 characters.',
        '- description: one sentence (at most 200 characters) saying when to use it.',
        `- category: exactly one of ${DEFAULT_CATEGORIES.join(', ')} (use category_hint when given and it fits).`,
        '- isTemplate: true when content holds at least one {{placeholder}}.',
        '- content: the prompt in Markdown, at most 2500 characters.',
      ].join('\n'),
    ),
    section('Data', `${data.notice}\n\n${data.body}`),
    OUTPUT_ONLY_RULE,
  ].join('\n\n')
}
