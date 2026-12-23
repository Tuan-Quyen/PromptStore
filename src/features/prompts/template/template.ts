// Pure template parser/renderer for quick use and the editor (PROM-T11).
// Syntax: {{name}}, {{ name }}, {{name|default}}. The name matches [A-Za-z_][A-Za-z0-9_]* and is
// trimmed; the default is everything after the FIRST "|" up to "}}" (so {{a|x|y}} has default "x|y").
// Anything else (`{{name`, `{{}}`, `{{1bad}}`, `{{a b}}`) is literal text.

export interface TemplateVariable {
  name: string;
  /** null = no "|" in the source; '' = explicit empty default ({{name|}}). */
  default: string | null;
}

interface Occurrence {
  /** `[start, end)` of the whole `{{...}}` in the content. */
  start: number;
  end: number;
  name: string;
  default: string | null;
}

/**
 * Every placeholder, left to right. Linear (I20): where a default run stops is remembered, so many unclosed `{{a|`
 * heads before one stop do not each rescan the same text.
 */
function* scan(content: string): Generator<Occurrence> {
  // Fresh regexes per call: a shared /g regex carries lastIndex state.
  const head = /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(\}\}|\|)/g;
  const stop = /[}\r\n]/g;
  let end = -1;
  let m: RegExpExecArray | null;
  while ((m = head.exec(content))) {
    const name = m[1] as string;
    if (m[2] === '}}') {
      yield { start: m.index, end: head.lastIndex, name, default: null };
      continue;
    }
    const from = head.lastIndex;
    if (from > end) {
      stop.lastIndex = from;
      end = stop.exec(content)?.index ?? content.length;
    }
    if (content.startsWith('}}', end)) {
      head.lastIndex = end + 2;
      yield { start: m.index, end: end + 2, name, default: content.slice(from, end) };
    }
  }
}

const namePattern = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Same name rule as the variable pattern, for quick-add input (PTE-AC10). No trimming: the caller trims. */
export function isValidName(name: string): boolean {
  return namePattern.test(name);
}

/** A default must not break the `{{...}}` form: no "}", no line break (PTE-AC14). `|` is fine (PTE-E6). */
export function isValidDefault(value: string): boolean {
  return !/[}\r\n]/.test(value);
}

/** The text quick-add inserts for `name` (PTE-AC7). */
export function placeholder(name: string): string {
  return `{{${name}}}`;
}

const withDefault = (name: string, value: string) => (value === '' ? `{{${name}}}` : `{{${name}|${value}}}`);

/**
 * Rewrites every valid occurrence of `name` (any spacing, any old default) to `{{name|value}}`, or `{{name}}` when
 * `value` is '' (PTE-AC12, AC13, AC15, E5, E6). Other names and invalid forms are untouched (E3). A value that
 * fails `isValidDefault` leaves the content as is, so it can never gain a broken placeholder (PTE-AC14).
 * The value is concatenated, so `$&` in it is literal.
 */
export function setDefault(content: string, name: string, value: string): string {
  if (!isValidDefault(value)) return content;
  let result = '';
  let last = 0;
  for (const found of scan(content)) {
    if (found.name !== name) continue;
    result += content.slice(last, found.start) + withDefault(name, value);
    last = found.end;
  }
  return result + content.slice(last);
}

/**
 * Where `offset` of `content` lands after `setDefault(content, name, value)`: shifted by the rewrites before it; an
 * offset inside a rewritten placeholder goes just after its `}}` (I71).
 */
export function offsetAfterSetDefault(content: string, name: string, value: string, offset: number): number {
  if (!isValidDefault(value)) return offset;
  const length = withDefault(name, value).length;
  let shift = 0;
  for (const found of scan(content)) {
    if (found.start >= offset) break;
    if (found.name !== name) continue;
    if (offset < found.end) return found.start + shift + length;
    shift += length - (found.end - found.start);
  }
  return offset + shift;
}

/** Variables in first-appearance order, one per name; the first occurrence's default wins (E3). */
export function parseTemplate(content: string): TemplateVariable[] {
  const seen = new Map<string, TemplateVariable>();
  for (const found of scan(content)) {
    if (!seen.has(found.name)) seen.set(found.name, { name: found.name, default: found.default });
  }
  return [...seen.values()];
}

function valueFor(variable: TemplateVariable | undefined, values: Record<string, string>, name: string): string {
  if (Object.hasOwn(values, name)) return values[name] as string;
  return variable?.default ?? '';
}

export type Segment = { text: string; unfilled: boolean };

/**
 * The rendered text split into plain and unfilled parts. Every occurrence is replaced; one keeps its original source
 * text only when its value is '' and the variable has no default (unfilled, AC25); otherwise the value is inserted
 * literally. Single pass: values are never re-parsed and `$&` is not special (E4).
 */
export function renderSegments(content: string, values: Record<string, string>): Segment[] {
  const variables = new Map(parseTemplate(content).map((v) => [v.name, v]));
  const segments: Segment[] = [];
  let plain = '';
  let last = 0;
  const flush = () => {
    if (plain !== '') segments.push({ text: plain, unfilled: false });
    plain = '';
  };
  for (const found of scan(content)) {
    plain += content.slice(last, found.start);
    last = found.end;
    const variable = variables.get(found.name);
    const value = valueFor(variable, values, found.name);
    if (value === '' && variable?.default === null) {
      flush();
      segments.push({ text: content.slice(found.start, found.end), unfilled: true });
    } else {
      plain += value;
    }
  }
  plain += content.slice(last);
  flush();
  return segments;
}

/** What Copy sends: the joined segments, so the preview and Copy cannot differ. */
export function renderTemplate(content: string, values: Record<string, string>): string {
  return renderSegments(content, values)
    .map((segment) => segment.text)
    .join('');
}

/** Names whose value is '' with no default: exactly the placeholders renderTemplate leaves as source text. */
export function unfilledVariables(content: string, values: Record<string, string>): string[] {
  return parseTemplate(content)
    .filter((v) => v.default === null && valueFor(v, values, v.name) === '')
    .map((v) => v.name);
}
