// Pure template parser/renderer for quick use and the editor (PROM-T11).
// Syntax: {{name}}, {{ name }}, {{name|default}}. The name matches [A-Za-z_][A-Za-z0-9_]* and is
// trimmed; the default is everything after the FIRST "|" up to "}}" (so {{a|x|y}} has default "x|y").
// Anything else (`{{name`, `{{}}`, `{{1bad}}`, `{{a b}}`) is literal text.

export interface TemplateVariable {
  name: string;
  /** null = no "|" in the source; '' = explicit empty default ({{name|}}). */
  default: string | null;
}

// Fresh regex per call: a shared /g regex carries lastIndex state.
const variablePattern = () => /\{\{\s*([A-Za-z_][A-Za-z0-9_]*)\s*(?:\|([^}\r\n]*))?\}\}/g;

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

/**
 * Rewrites every valid occurrence of `name` (any spacing, any old default) to `{{name|value}}`, or `{{name}}` when
 * `value` is '' (PTE-AC12, AC13, AC15, E5, E6). Other names and invalid forms are untouched (E3). A value that
 * fails `isValidDefault` leaves the content as is, so it can never gain a broken placeholder (PTE-AC14).
 * One pass with a replacer function: `$&` in a value is literal.
 */
export function setDefault(content: string, name: string, value: string): string {
  if (!isValidDefault(value)) return content;
  return content.replace(variablePattern(), (source, found: string) =>
    found === name ? (value === '' ? `{{${name}}}` : `{{${name}|${value}}}`) : source,
  );
}

/** Variables in first-appearance order, one per name; the first occurrence's default wins (E3). */
export function parseTemplate(content: string): TemplateVariable[] {
  const seen = new Map<string, TemplateVariable>();
  for (const m of content.matchAll(variablePattern())) {
    const name = m[1] as string;
    if (!seen.has(name)) seen.set(name, { name, default: m[2] ?? null });
  }
  return [...seen.values()];
}

function valueFor(variable: TemplateVariable | undefined, values: Record<string, string>, name: string): string {
  if (Object.hasOwn(values, name)) return values[name] as string;
  return variable?.default ?? '';
}

/**
 * Replaces every occurrence. An occurrence keeps its original source text only when its value is ''
 * and the variable has no default (unfilled, AC25); otherwise the value is inserted literally.
 * Single pass with a replacer function: values are never re-parsed and `$&` is not special (E4).
 */
export function renderTemplate(content: string, values: Record<string, string>): string {
  const variables = new Map(parseTemplate(content).map((v) => [v.name, v]));
  return content.replace(variablePattern(), (source, name: string) => {
    const variable = variables.get(name);
    const value = valueFor(variable, values, name);
    return value === '' && variable?.default === null ? source : value;
  });
}

/** Names whose value is '' with no default: exactly the placeholders renderTemplate leaves as source text. */
export function unfilledVariables(content: string, values: Record<string, string>): string[] {
  return parseTemplate(content)
    .filter((v) => v.default === null && valueFor(v, values, v.name) === '')
    .map((v) => v.name);
}
