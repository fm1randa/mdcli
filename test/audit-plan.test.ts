import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { run, type RunResult } from './run.js';

const repoRoot = join(import.meta.dir, '..');
const script = join(repoRoot, 'scripts', 'audit-plan.ts');

// What bun 1.4.2 prints for `bun audit fix --dry-run --json` with nothing to fix.
const cleanPlan = {
  dryRun: true,
  fixed: 0,
  remaining: 0,
  fixes: [],
  blocked: [],
  unfixable: [],
  manifestUnavailable: [],
  unmatched: [],
  unaudited: [],
  vulnerableAfterInstall: [],
};

async function auditPlan(...args: string[]): Promise<RunResult> {
  return run([process.execPath, script, ...args], { cwd: repoRoot });
}

describe('bun scripts/audit-plan.ts', () => {
  test('a plan with no fix passes silently', async () => {
    const result = await auditPlan(JSON.stringify(cleanPlan));
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toBe('');
  });

  test('a fix that fits the ranges fails, naming each package and the way to take it', async () => {
    const plan = {
      ...cleanPlan,
      fixes: [
        { name: 'minimatch', from: '11.0.9', to: '11.0.10' },
        { name: 'cross-spawn', from: '7.1.0', to: '7.1.1' },
      ],
    };
    const result = await auditPlan(JSON.stringify(plan));
    expect(result.exitCode).toBe(1);
    expect(result.stdout.trimEnd().split('\n')).toEqual([
      'minimatch 11.0.9 -> 11.0.10',
      'cross-spawn 7.1.0 -> 7.1.1',
      'correção disponível dentro do range; rode `bun audit fix` e confira o bun.lock',
    ]);
  });

  test('a plan without the fixes list fails instead of passing as clean', async () => {
    const result = await auditPlan(JSON.stringify({ dryRun: true }));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('não tem a lista "fixes"');
  });

  test('output that is not JSON fails', async () => {
    const result = await auditPlan('error: lockfile not found');
    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
  });

  test('a missing plan argument fails with the usage line', async () => {
    const result = await auditPlan();
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('uso: bun scripts/audit-plan.ts');
  });
});
