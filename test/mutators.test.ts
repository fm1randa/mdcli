import { describe, expect, test } from 'bun:test';
import { applyEdit, findMutants, readAccepted } from '../scripts/mutators.js';

/** Each mutant of `code` as the mutated text, by mutator. */
function mutations(code: string, path = 'src/x.ts'): [string, string][] {
  return findMutants(path, code).map((mutant) => [mutant.mutator, applyEdit(code, mutant.edit)]);
}

describe('findMutants', () => {
  // The first rows are mutants the manual sweeps of #399, #413 and #430 found alive on main.
  const CASES: [string, [string, string][]][] = [
    ['value.split(",").map((item) => item.trim())', [['trim', 'value.split(",").map((item) => item)']]],
    ['(registry ??= readRegistry(type))', [['nullish', '(registry = readRegistry(type))']]],
    ['from > to', [['boundary', 'from >= to']]],
    ['a && b', [['logical', 'a || b']]],
    ['a || b', [['logical', 'a && b']]],
    ['if (!valid) refuse();', [['negation', 'if (valid) refuse();']]],
    ['parts.some(isName)', [['quantifier', 'parts.every(isName)']]],
    ['parts?.every(isName)', [['quantifier', 'parts?.some(isName)']]],
    ['name?.trim().length', [['trim', 'name.length']]],
    ['a <= b', [['boundary', 'a < b']]],
    ['a !== b', [['equality', 'a === b']]],
    ['a ?? b', [['nullish', 'a']]],
    ['a - b * c', [['arithmetic', 'a + b * c'], ['arithmetic', 'a - b / c']]],
    ['if (isOpen(x)) go();', [['condition', 'if (!(isOpen(x))) go();']]],
    ['x ? 1 : 2', [['condition', '!(x) ? 1 : 2']]],
    ['!!x', [['negation', '!x']]],
  ];
  for (const [code, expected] of CASES) {
    test(code, () => {
      expect(mutations(code)).toEqual(expected);
    });
  }

  test('skips types, text and comments, and reads a JavaScript rule', () => {
    expect(mutations('type A = B extends C ? 1 : 2; const s = "a && b"; // a > b')).toEqual([]);
    expect(mutations('export default { ok: (a) => a === 1 };', 'eslint-rules/x.js')).toEqual([
      ['equality', 'export default { ok: (a) => a !== 1 };'],
    ]);
  });

  test('puts a mutant on the line of its operator', () => {
    const mutants = findMutants('src/x.ts', 'const ok = first\n  && second\n  && third > 1;');
    expect(mutants.map(({ line, mutator }) => [line, mutator])).toEqual([[3, 'logical'], [2, 'logical'], [3, 'boundary']]);
  });
});

describe('readAccepted', () => {
  const read = (code: string) => readAccepted(code, findMutants('src/x.ts', code));

  test('accepts only the named mutator on the code line below, with its reason', () => {
    const code = '// equivalent-mutant boundary -- equal sides give the same max\n// another comment\nconst m = a > b && c ? a : b;';
    const { open, accepted, problems } = read(code);
    expect(accepted.map(({ mutant, reason }) => [mutant.mutator, reason])).toEqual([['boundary', 'equal sides give the same max']]);
    expect(open.map((mutant) => mutant.mutator)).toEqual(['logical']);
    expect(problems).toEqual([]);
  });

  for (const [what, comment, problem] of [
    ['no reason', '// equivalent-mutant boundary', 'line 1: write // equivalent-mutant'],
    ['an unknown mutator', '// equivalent-mutant anything -- because', 'line 1: write // equivalent-mutant'],
    ['no mutant left to accept', '// equivalent-mutant trim -- because', 'line 1: line 2 has no trim mutant to accept'],
  ]) {
    test(`refuses a comment with ${what}`, () => {
      const { open, problems } = read(`${comment}\nconst m = a > b;`);
      expect(open).toHaveLength(1);
      expect(problems).toHaveLength(1);
      expect(problems[0]).toStartWith(problem);
    });
  }
});
