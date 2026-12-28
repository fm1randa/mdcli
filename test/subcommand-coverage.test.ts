import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { buildProgram } from '../src/program.js';
import { leafCommands } from './command-tree.js';

// JAR-032: `auth doctor` shipped with no test at all. Every registered
// subcommand must be run through the real CLI by some test: a call to one of
// RUNNERS whose first argument is an array that spells the whole command path
// first, inside a test that runs. `--help` prints the usage and never runs the
// command, so it does not count.
const RUNNERS = new Set(['runCli', 'runCliInTerminal', 'cli']);

/** Whether the rows given to `.each` are an array that spells at least one: `.each([])` declares no test (JAR-057). */
function hasRow([argument]: readonly (ts.Expression | undefined)[]): boolean {
  const rows = argument !== undefined && ts.isAsExpression(argument) ? argument.expression : argument;
  return rows !== undefined && ts.isArrayLiteralExpression(rows) && rows.elements.some((row) => !ts.isSpreadElement(row) && !ts.isOmittedExpression(row));
}

/** The test or describe a call declares, and whether it is a form that always runs: a plain call or `.each([row, ...])(...)`. */
function declaration(call: ts.CallExpression): { name: string; runs: boolean } | undefined {
  const callee = call.expression;
  const each = ts.isCallExpression(callee) && ts.isPropertyAccessExpression(callee.expression) && callee.expression.name.text === 'each';
  const runner = each ? callee.expression.expression : callee;
  let root: ts.Node = runner;
  while (ts.isPropertyAccessExpression(root) || ts.isElementAccessExpression(root) || ts.isCallExpression(root)) root = root.expression;
  if (!ts.isIdentifier(root) || !['test', 'it', 'describe'].includes(root.text)) return undefined;
  return { name: root.text, runs: runner === root && (!each || hasRow(callee.arguments)) };
}

/**
 * The leading words of the command line each runner call in `source` passes,
 * inside a test that runs (JAR-049): a call in a helper no test calls, or in a
 * `test.skip` or `describe.skip`, runs nothing.
 */
function commandLines(source: string): string[][] {
  const lines: string[][] = [];
  const visit = (node: ts.Node, inTest: boolean): void => {
    const declared = ts.isCallExpression(node) ? declaration(node) : undefined;
    if (declared?.runs === false) return;
    const active = inTest || (declared !== undefined && declared.name !== 'describe');
    if (active && ts.isCallExpression(node) && ts.isIdentifier(node.expression) && RUNNERS.has(node.expression.text)) {
      const [args] = node.arguments;
      if (args !== undefined && ts.isArrayLiteralExpression(args)) {
        const words = args.elements.map((element) => (ts.isStringLiteralLike(element) ? element.text : ''));
        if (!words.includes('--help') && !words.includes('-h')) lines.push(words);
      }
    }
    ts.forEachChild(node, (child) => visit(child, active));
  };
  visit(ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest), false);
  return lines;
}

function untested(paths: readonly string[][], sources: readonly string[]): string[] {
  const lines = sources.flatMap(commandLines);
  return paths
    .filter((path) => !lines.some((words) => path.every((name, index) => words[index] === name)))
    .map((path) => path.join(' '));
}

const PATHS = leafCommands(await buildProgram()).map(({ path }) => path);

describe('subcommand test coverage', () => {
  test('counts only a CLI call that spells the command and runs it, inside a test that runs', () => {
    const doctor = [['auth', 'doctor']];
    const inTest = (body: string): string => `test('x', async () => { ${body} });`;
    const call = "await runCli(['auth', 'doctor', '--json'], { home, api });";
    for (const source of [
      inTest(call),
      inTest("await cli(['auth', 'doctor']);"),
      `describe('d', () => { it.each([1])('x', async () => { ${call} }); });`,
      `test.each([1] as const)('x', async () => { ${call} });`,
    ]) {
      expect(untested(doctor, [source])).toEqual([]);
    }
    for (const source of [
      inTest("await runCli(['auth', 'status'], { home, api });"),
      inTest("await runCli(['auth', 'doctor', '--help'], { home, api });"),
      inTest("/* await runCli(['auth', 'doctor'], { home, api }); */"),
      inTest("const path = ['auth', 'doctor'];"),
      `async function never() { ${call} }`,
      `describe('d', async () => { ${call} });`,
      `test.skip('x', async () => { ${call} });`,
      `test.skipIf(true)('x', async () => { ${call} });`,
      `test.skip.each([1])('x', async () => { ${call} });`,
      `describe.skip('d', () => { ${inTest(call)} });`,
      `test.each([])('x', async () => { ${call} });`,
      `test.each([,])('x', async () => { ${call} });`,
      `test.each([...rows])('x', async () => { ${call} });`,
      `test.each(rows)('x', async () => { ${call} });`,
      `describe.each([])('d', () => { ${inTest(call)} });`,
    ]) {
      expect(untested(doctor, [source])).toEqual(['auth doctor']);
    }
  });

  test('every registered subcommand is run by a test', () => {
    expect(PATHS).toContainEqual(['entries', 'import', 'run']);
    const sources = readdirSync(import.meta.dir)
      .filter((name) => name.endsWith('.test.ts'))
      .map((name) => readFileSync(join(import.meta.dir, name), 'utf8'));
    const missing = untested(PATHS, sources);
    if (missing.length > 0) {
      throw new Error(
        `No test runs: ${missing.join(', ')}. ` +
          "Add one that calls runCli(['<command>', '<subcommand>', ...]) with the whole path written out, and asserts what the command does.",
      );
    }
  });
});
