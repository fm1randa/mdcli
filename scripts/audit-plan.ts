/**
 * Reads the plan `bun audit fix --dry-run --json` prints and fails when it has a fix to apply:
 * Dependabot does not bump transitive packages, so a fix that fits the declared ranges only lands
 * through the lockfile (#415). Which advisories exist comes from the registry, not from this repo,
 * so `main` can turn red here with no code change; the message says how to take the fix.
 */

const ADVICE = 'correção disponível dentro do range; rode `bun audit fix` e confira o bun.lock';

/** One line per fix the plan would apply (`name from -> to`), then the advice; empty when there is none. */
export function auditPlanFindings(planText: string): string[] {
  const plan: unknown = JSON.parse(planText);
  const fixes = typeof plan === 'object' && plan !== null && 'fixes' in plan ? plan.fixes : undefined;
  if (!Array.isArray(fixes)) throw new Error('o plano de `bun audit fix --dry-run --json` não tem a lista "fixes"');
  if (fixes.length === 0) return [];
  return [...fixes.map(fixLine), ADVICE];
}

function fixLine(fix: unknown): string {
  const fields = new Map<string, unknown>(typeof fix === 'object' && fix !== null ? Object.entries(fix) : []);
  const field = (key: string): string => {
    const value: unknown = fields.get(key);
    return typeof value === 'string' ? value : '?';
  };
  return `${field('name')} ${field('from')} -> ${field('to')}`;
}

/** CLI: the plan is the only argument. Exit 0 with no fix, 1 with a fix or an unreadable plan. */
export function auditPlanMain(argv: readonly string[]): number {
  const [plan, ...rest] = argv;
  if (plan === undefined || rest.length > 0) {
    console.error('uso: bun scripts/audit-plan.ts "<saída de bun audit fix --dry-run --json>"');
    return 1;
  }
  let findings: string[];
  try {
    findings = auditPlanFindings(plan);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    return 1;
  }
  for (const line of findings) console.log(line);
  return findings.length === 0 ? 0 : 1;
}

if (import.meta.main) process.exit(auditPlanMain(process.argv.slice(2)));
