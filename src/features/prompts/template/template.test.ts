import { describe, expect, it } from 'vitest';
import { isValidDefault, isValidName, offsetAfterSetDefault, parseTemplate, placeholder, renderTemplate, setDefault, unfilledVariables } from './template';

describe('parseTemplate', () => {
  it('AC23: returns variables in first-appearance order with defaults', () => {
    expect(parseTemplate('Write {{tone|formal}} email to {{name}}')).toEqual([
      { name: 'tone', default: 'formal' },
      { name: 'name', default: null },
    ]);
  });

  it('AC28: no variables -> empty list', () => {
    expect(parseTemplate('plain text')).toEqual([]);
    expect(parseTemplate('')).toEqual([]);
  });

  it('E1: trims names, empty default is "", splits at the first pipe', () => {
    expect(parseTemplate('{{ name }}')).toEqual([{ name: 'name', default: null }]);
    expect(parseTemplate('{{name|}}')).toEqual([{ name: 'name', default: '' }]);
    expect(parseTemplate('{{a|x|y}}')).toEqual([{ name: 'a', default: 'x|y' }]);
  });

  it('E2: malformed placeholders are not variables', () => {
    expect(parseTemplate('{{name {{}} {{1bad}} {{a b}} {{ }} {name}}')).toEqual([]);
  });

  it('E3: repeated variable yields one entry, first default wins', () => {
    expect(parseTemplate('{{a|one}} {{b}} {{a|two}} {{a}}')).toEqual([
      { name: 'a', default: 'one' },
      { name: 'b', default: null },
    ]);
  });

  it('is repeatable (no shared regex state)', () => {
    const t = '{{a}} {{b}}';
    expect(parseTemplate(t)).toEqual(parseTemplate(t));
  });
});

describe('renderTemplate', () => {
  const t = 'Write {{tone|formal}} email to {{name}}';

  it('AC23: untouched form (defaults, empty name) keeps the unfilled placeholder as source', () => {
    expect(renderTemplate(t, { tone: 'formal', name: '' })).toBe('Write formal email to {{name}}');
  });

  it('AC24: live update with a value', () => {
    expect(renderTemplate(t, { tone: 'formal', name: 'An' })).toBe('Write formal email to An');
  });

  it('missing keys fall back to the default, or stay as source without one', () => {
    expect(renderTemplate(t, {})).toBe('Write formal email to {{name}}');
  });

  it('AC28: no variables -> output equals content', () => {
    expect(renderTemplate('no vars {{ and }} here', {})).toBe('no vars {{ and }} here');
  });

  it('D1: cleared variable with a default renders empty; {{name|}} renders empty', () => {
    expect(renderTemplate('[{{tone|formal}}]', { tone: '' })).toBe('[]');
    expect(renderTemplate('[{{name|}}]', { name: '' })).toBe('[]');
    expect(renderTemplate('[{{name|}}]', {})).toBe('[]');
  });

  it('unfilled occurrence keeps its original spelling', () => {
    expect(renderTemplate('{{ name }} and {{name}}', { name: '' })).toBe('{{ name }} and {{name}}');
  });

  it('E3: all occurrences are replaced, first default wins', () => {
    expect(renderTemplate('{{a|one}} {{a|two}} {{a}}', {})).toBe('one one one');
    expect(renderTemplate('{{a|one}} {{a|two}}', { a: 'z' })).toBe('z z');
  });

  it('E4: values are inserted literally, never re-parsed or treated as replacement patterns', () => {
    expect(renderTemplate('{{a}} {{b}}', { a: '{{b}}', b: 'B' })).toBe('{{b}} B');
    expect(renderTemplate('x {{a}} y', { a: '$& $1 $$ $`' })).toBe('x $& $1 $$ $` y');
  });

  it('E2: malformed placeholders stay literal', () => {
    expect(renderTemplate('{{name {{}} {{1bad}} {{a b}}', { name: 'x' })).toBe('{{name {{}} {{1bad}} {{a b}}');
  });

  it('prototype-like names do not read inherited properties', () => {
    expect(renderTemplate('{{constructor}}', {})).toBe('{{constructor}}');
  });
});

describe('unfilledVariables', () => {
  it('AC25: lists names with empty value and no default', () => {
    expect(unfilledVariables('Write {{tone|formal}} email to {{name}}', { tone: 'formal', name: '' })).toEqual(['name']);
  });

  it('D1: a cleared variable with a default is not unfilled', () => {
    expect(unfilledVariables('{{tone|formal}} {{x|}}', { tone: '', x: '' })).toEqual([]);
  });

  it('is empty once every variable has a value, and for plain text', () => {
    expect(unfilledVariables('{{a}} {{b}}', { a: '1', b: '2' })).toEqual([]);
    expect(unfilledVariables('plain', {})).toEqual([]);
  });
});

describe('isValidName (PTE-AC10)', () => {
  it('accepts letters, digits and _, not starting with a digit', () => {
    for (const ok of ['a', 'A', '_', '_x1', 'city', '__proto__', 'constructor']) expect(isValidName(ok)).toBe(true);
  });

  it('refuses empty, a leading digit, spaces, punctuation and a trailing line break', () => {
    for (const bad of ['', '1bad', 'a b', ' a', 'a ', 'a-b', 'a\n', 'é']) expect(isValidName(bad)).toBe(false);
  });

  it('agrees with parseTemplate on what a name is', () => {
    for (const name of ['a', '1a', 'a b', 'a1', '']) {
      expect(parseTemplate(`{{${name}}}`).length === 1).toBe(isValidName(name));
    }
  });
});

describe('isValidDefault (PTE-AC14, E6)', () => {
  it('refuses } and line breaks', () => {
    for (const bad of ['a}b', '}', 'a\nb', 'a\rb', 'a\r\nb']) expect(isValidDefault(bad)).toBe(false);
  });

  it('accepts empty, spaces, | and { text', () => {
    for (const ok of ['', ' ', 'Da Nang', 'p|q', '{x', '$&']) expect(isValidDefault(ok)).toBe(true);
  });
});

describe('placeholder (PTE-AC7)', () => {
  it('wraps the name', () => {
    expect(placeholder('name')).toBe('{{name}}');
  });
});

describe('setDefault', () => {
  it('AC12: every occurrence gets the default; clearing turns each back', () => {
    const set = setDefault('{{city}} and {{city}}', 'city', 'Hue');
    expect(set).toBe('{{city|Hue}} and {{city|Hue}}');
    expect(setDefault(set, 'city', '')).toBe('{{city}} and {{city}}');
  });

  it('AC13: both occurrences read the new default whatever the old ones were', () => {
    expect(setDefault('{{city|Hue}} and {{city|Hanoi}}', 'city', 'Da Nang')).toBe('{{city|Da Nang}} and {{city|Da Nang}}');
  });

  it('AC15: spacing inside the braces is normalised', () => {
    expect(setDefault('{{ city }} {{city  |x}}', 'city', 'Hue')).toBe('{{city|Hue}} {{city|Hue}}');
  });

  it('E5: an explicit empty default is removed by an empty value', () => {
    expect(setDefault('{{name|}}', 'name', '')).toBe('{{name}}');
  });

  it('E6: a default with | is allowed; an old one with | is replaced whole', () => {
    expect(setDefault('{{a|x|y}}', 'a', 'p|q')).toBe('{{a|p|q}}');
    expect(setDefault('{{a}}', 'a', 'p|q')).toBe('{{a|p|q}}');
    expect(parseTemplate(setDefault('{{a}}', 'a', 'p|q'))).toEqual([{ name: 'a', default: 'p|q' }]);
  });

  it('E3: other names, invalid forms and plain text are untouched', () => {
    const text = '{{b|keep}} {{1a}} {{a b}} {{a {{}} a {a} {{a';
    expect(setDefault(text, 'a', 'z')).toBe(text);
    expect(setDefault('{{a}} {{b}} {{ab}}', 'a', 'z')).toBe('{{a|z}} {{b}} {{ab}}');
  });

  it('a value that fails isValidDefault leaves the content unchanged (AC14)', () => {
    expect(setDefault('{{a}}', 'a', 'x}y')).toBe('{{a}}');
    expect(setDefault('{{a}}', 'a', 'x\ny')).toBe('{{a}}');
  });

  it('$ sequences in the value are literal', () => {
    expect(setDefault('{{a}}', 'a', '$& $1 $$')).toBe('{{a|$& $1 $$}}');
  });

  it('works with __proto__ and constructor names', () => {
    expect(setDefault('{{__proto__}} {{constructor}}', '__proto__', 'x')).toBe('{{__proto__|x}} {{constructor}}');
  });

  it('round-trips through parseTemplate', () => {
    expect(parseTemplate(setDefault('Hi {{a}}', 'a', 'there'))).toEqual([{ name: 'a', default: 'there' }]);
  });
});

// The exact syntax, pinned against the scanner that replaced the single regex (I20).
describe('syntax edge cases', () => {
  it.each([
    ['{{a|{{b}}', [{ name: 'a', default: '{{b' }]],
    ['{{a|{{a|x}}', [{ name: 'a', default: '{{a|x' }]],
    ['{{a|{b}}}', [{ name: 'a', default: '{b' }]],
    ['{{{a}}}', [{ name: 'a', default: null }]],
    ['{{\na\n}}', [{ name: 'a', default: null }]],
    ['{{a|x\ny}}', []],
    ['{{a|x}y}}', []],
    ['{{a|x\n{{b}}', [{ name: 'b', default: null }]],
    ['{{a|x}y}} {{b|z}}', [{ name: 'b', default: 'z' }]],
  ])('parses %j', (content, expected) => {
    expect(parseTemplate(content)).toEqual(expected)
  })

  it('replaces exactly the matched braces and leaves the rest', () => {
    expect(renderTemplate('{{a|{b}}}', {})).toBe('{b}')
    expect(renderTemplate('{{{a}}}', { a: 'x' })).toBe('{x}')
    expect(setDefault('{{{a}}}', 'a', 'z')).toBe('{{{a|z}}}')
  })
})

describe('offsetAfterSetDefault (I71)', () => {
  const content = '{{a}} mid {{a|long}} {{b}}'

  it('shifts an offset by the rewrites before it, so it stays on the same text', () => {
    for (const offset of [0, 5, 7, 20, content.length]) {
      const moved = offsetAfterSetDefault(content, 'a', 'xy', offset)
      expect(setDefault(content, 'a', 'xy').slice(moved)).toBe(setDefault(content.slice(offset), 'a', 'xy'))
    }
  })

  it('puts an offset inside a rewritten placeholder just after its }}', () => {
    expect(offsetAfterSetDefault(content, 'a', 'xy', 2)).toBe('{{a|xy}}'.length)
    expect(offsetAfterSetDefault(content, 'a', 'xy', 12)).toBe('{{a|xy}} mid {{a|xy}}'.length)
  })

  it('leaves an offset inside another variable, or with a refused value, where it is', () => {
    expect(offsetAfterSetDefault('{{b}} {{a}}', 'a', 'xy', 2)).toBe(2)
    expect(offsetAfterSetDefault(content, 'a', 'x}y', 7)).toBe(7)
  })
})
