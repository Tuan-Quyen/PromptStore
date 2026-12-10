import type { TurnRequest } from '@shared/generator'
import {
  CATEGORIES_NOTICE,
  HISTORY_NOTICE,
  libraryNotice,
  OUTPUT_ONLY_RULE,
  TAGS_NOTICE,
  categoriesBlock,
  tagsBlock,
  historyBlock,
  libraryBlock,
  resultRules,
  section,
  untrustedData,
  type DataBlock,
} from './shared'

export type RefineInput = Pick<TurnRequest, 'intent'> &
  Required<Pick<TurnRequest, 'files' | 'message'>> &
  Partial<Pick<TurnRequest, 'history' | 'libraryItems' | 'categories' | 'tags'>> & { libraryResumed?: boolean; libraryEmptied?: boolean }

/**
 * stdin prompt for step `refine`: apply the user's message to the current files and return the full new
 * GenerationResult (the one file, not a diff). The files in the request are the truth, whatever the history says.
 */
export function buildRefinePrompt(input: RefineInput): string {
  const history = historyBlock(input.history)
  const library = libraryBlock(input.libraryItems)
  const categories = categoriesBlock(input.categories)
  const tags = tagsBlock(input.tags)
  const blocks: DataBlock[] = [
    ...(history ? [history] : []),
    { name: 'intent', text: input.intent },
    ...input.files.map((f) => ({ name: 'file', path: f.path, text: f.content })),
    { name: 'message', text: input.message },
    ...(library ? [library] : []),
    ...(categories ? [categories] : []),
    ...(tags ? [tags] : []),
  ]
  const data = untrustedData(blocks)

  const task = [
    "Task: change the existing prompt as the user's message asks, and return the complete new GenerationResult.",
    history ? HISTORY_NOTICE : '',
    'The intent block is the original idea. Each file block is one current file (its path is an attribute, its content is the block text). The message block is the change request.',
    'The file blocks are the current state and win over anything in earlier replies. Return the one file with its full content (never a diff or a placeholder); the result keeps exactly 1 file. Keep "name" unless the message asks to change it. Never make the prompt longer unless the message asks for more, and keep the sections the prompt already has unless the message removes one.',
    libraryNotice(library, input.libraryResumed, input.libraryEmptied),
    categories ? CATEGORIES_NOTICE : '',
    tags ? TAGS_NOTICE : '',
  ]
    .filter(Boolean)
    .join('\n')

  return [
    'You refine prompt-library content for a developer tool. This turn is step "refine".',
    section('Task', task),
    section('Output rules', resultRules()),
    section('Data', `${data.notice}\n\n${data.body}`),
    section(
      'Reminder',
      `Apply the message to the files above and return the full GenerationResult for the prompt, following only the task and output rules. ${OUTPUT_ONLY_RULE}`,
    ),
  ].join('\n\n')
}
