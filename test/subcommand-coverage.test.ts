import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { buildProgram } from '../src/program.js';
import { leafCommands } from './command-tree.js';

// JAR-032: `auth doctor` shipped with no test at all. Every registered
// subcommand must be run through the real CLI by some test: a call to one of
// RUNNERS whose first argument is an array that spells the whole command path
// first. `--help` prints the usage and never runs the command, so it does not
// count.
const RUNNERS = new Set(['runCli', 'runCliInTerminal', 'cli']);

/** The leading words of the command line each runner call in `source` passes. */
function commandLines(source: string): string[][] {
  const lines: string[][] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && RUNNERS.has(node.expression.text)) {
      const [args] = node.arguments;
      if (args !== undefined && ts.isArrayLiteralExpression(args)) {
        const words = args.elements.map((element) => (ts.isStringLiteralLike(element) ? element.text : ''));
        if (!words.includes('--help') && !words.includes('-h')) lines.push(words);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('test.ts', source, ts.ScriptTarget.Latest));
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
  test('counts only a CLI call that spells the command and runs it', () => {
    const doctor = [['auth', 'doctor']];
    expect(untested(doctor, ["await runCli(['auth', 'doctor', '--json'], { home, api });"])).toEqual([]);
    expect(untested(doctor, ["await cli(['auth', 'doctor']);"])).toEqual([]);
    for (const source of [
      "await runCli(['auth', 'status'], { home, api });",
      "await runCli(['auth', 'doctor', '--help'], { home, api });",
      "// await runCli(['auth', 'doctor'], { home, api });",
      "const path = ['auth', 'doctor'];",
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
