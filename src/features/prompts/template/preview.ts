export { renderSegments as toSegments } from './template'

/** "1 variable not filled: name" / "2 variables not filled: a, b" (PROM-AC25). */
export const unfilledMessage = (names: string[]) =>
  `${names.length} ${names.length === 1 ? 'variable' : 'variables'} not filled: ${names.join(', ')}`
