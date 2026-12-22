import { describe, expect, test } from 'bun:test';
// A namespace import: on a base without these exports each test fails by itself
// instead of the file failing to load, which fails-on-main does not count.
import * as rules from '../src/lib/rules.js';
import type { Rule } from '../src/types/index.js';

const DESCRIPTION = 'Mercado';
const LONGEST = 'a'.repeat(999);

describe('rule keywords: keywordsNome and keywordsOf (JAR-037, JAR-038)', () => {
  const trips: Array<[name: string, typed: string[], nome: string, listed: string[]]> = [
    ['one keyword', ['atacado'], 'atacado', ['atacado']],
    ['several, in order', ['b', 'a', 'c'], 'b,a,c', ['b', 'a', 'c']],
    ['spaces around, tabs and a no-break space', ['  atacado ', '\tfeira\n', '\u00a0loja\u00a0'], 'atacado,feira,loja', ['atacado', 'feira', 'loja']],
    ['spaces inside', ['mercado  da  vila'], 'mercado  da  vila', ['mercado  da  vila']],
    ['a repeated keyword', ['feira', 'feira'], 'feira,feira', ['feira', 'feira']],
    ['other separators', ['a;b', 'a|b', 'a/b', '"a"'], 'a;b,a|b,a/b,"a"', ['a;b', 'a|b', 'a/b', '"a"']],
    ['the description in another case', ['mercado', 'MERCADO'], 'mercado,MERCADO', ['mercado', 'MERCADO']],
    ['the description inside a longer keyword', ['Mercado teste'], 'Mercado teste', ['Mercado teste']],
    ['the longest nome the web accepts', [LONGEST], LONGEST, [LONGEST]],
    ['the description alone, hidden', ['Mercado'], 'Mercado', []],
    ['the description with spaces among others, hidden', ['feira', ' Mercado ', 'loja'], 'feira,Mercado,loja', ['feira', 'loja']],
  ];

  for (const [name, typed, nome, listed] of trips) {
    test(`round trip: ${name}`, () => {
      const saved = { nome: rules.keywordsNome(typed), descricao: DESCRIPTION };
      expect(saved.nome).toBe(nome);
      expect(rules.keywordsOf(saved)).toEqual(listed);
      expect(rules.hasHiddenKeyword(saved)).toBe(listed.length < typed.length);
    });
  }

  test('refuses an empty keyword, a comma and a nome of 1000 characters with an Error', () => {
    expect(() => rules.keywordsNome(['a', ' '])).toThrow('A palavra-chave não pode ser vazia.');
    expect(() => rules.keywordsNome(['a,b'])).toThrow('A palavra-chave "a,b" tem vírgula');
    expect(() => rules.keywordsNome(['a'.repeat(500), 'b'.repeat(499)])).toThrow('menos de 1000 caracteres');
  });
});

describe('moveRule (JAR-038)', () => {
  const rule: Rule = { id: 74, nome: 'padaria teste', descricao: 'Padaria', tipoLancamento: 'd', status: true, descricaoImportacao: false, categoria: 10, conta: 202, tags: [], plastico: 63 };
  const plastics = [{ id: 63, conta: 202, tipo: 'A', nome: 'Adicional Teste', status: true }];

  test('keeps the plastic only on the card it belongs to', () => {
    expect(rules.moveRule(rule, 202, plastics)).toEqual({ ...rule, conta: 202, plastico: 63 });
    expect(rules.moveRule(rule, 201, plastics)).toEqual({ ...rule, conta: 201, plastico: null });
    expect(rules.moveRule(rule, 202, [])).toEqual({ ...rule, conta: 202, plastico: null });
  });
});
