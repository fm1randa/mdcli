import { parseInteger } from '../src/utils/parse.js';
import { diffAgainst, git, gitQuiet, parseValueFlag, parseValueFlags, repoRoot, resolveBase, revisionExists } from './git.js';
import { decideGate } from './fails-on-main-exemption.js';
import { changesProduct } from './new-tests-fail-on-main.js';
import { checkProva, hasBlastRadius, unlistedAccepted } from './prova.js';
import { decideDocs, describeDocs } from './docs-gate.js';
import { classifyRisk, type RiskReason, type RiskReport } from './risk.js';
import { mergeSurfaces, writeSurface, writeSurfaceAt, type WriteSurface } from './write-surface.js';

export interface CommitInput {
  sha: string;
  subject: string;
  body: string;
  diff: string;
  nameStatus: string;
  writeSurface: WriteSurface;
  /** The equivalent mutants the diff accepts and the body does not list (JAR-050). */
  unlistedMutants: string[];
}

interface GateDecision {
  gate: string;
  fired: boolean;
  detail: string;
}

export interface Gate {
  name: string;
  decide(commit: CommitInput): GateDecision;
}

interface CommitReplay {
  sha: string;
  subject: string;
  decisions: GateDecision[];
}

export interface ReplayReport {
  commits: CommitReplay[];
  fired: number;
  skipped: number;
}

function riskDetail(reasons: readonly RiskReason[]): string {
  return reasons.map((reason) => `${reason.path} (${reason.topic}): ${reason.detail}`).join('; ');
}

function classifyCommit(commit: CommitInput): RiskReport {
  return classifyRisk(commit.diff, {
    writeModules: commit.writeSurface.modules,
    writeFunctions: commit.writeSurface.functions,
  });
}

const RISK_GATE: Gate = {
  name: 'risk',
  decide(commit) {
    const report = classifyCommit(commit);
    if (!report.risky) {
      return {
        gate: 'risk',
        fired: false,
        detail: 'safe: no authentication, session, credential, data write or security surface change',
      };
    }
    return { gate: 'risk', fired: true, detail: riskDetail(report.reasons) };
  },
};

const FAILS_ON_MAIN_GATE: Gate = {
  name: 'fails-on-main',
  decide(commit) {
    const decision = decideGate(changesProduct(commit.diff), commit.subject, commit.body, commit.diff);
    if (decision.kind === 'not-required') {
      return {
        gate: 'fails-on-main',
        fired: false,
        detail: 'not required: the diff does not change src/ or bin/',
      };
    }
    if (decision.kind === 'exempt') {
      return {
        gate: 'fails-on-main',
        fired: false,
        detail: `exempt from the ${decision.source}: ${decision.reason}`,
      };
    }
    if (decision.kind === 'invalid-exemption') {
      return { gate: 'fails-on-main', fired: true, detail: `required: ${decision.reason}` };
    }
    const refused = decision.titleRefusals.length > 0 ? ` (title refused: ${decision.titleRefusals.join('; ')})` : '';
    return {
      gate: 'fails-on-main',
      fired: true,
      detail: `required: the diff changes src/ or bin/ and no exemption applies${refused}`,
    };
  },
};

function missingProva(check: ReturnType<typeof checkProva>): string[] {
  const missing: string[] = [];
  if (!check.status.present) missing.push('the "## Prova" section');
  if (!check.status.web) missing.push('a "Web:" line');
  if (!check.status.before) missing.push('a filled "### Antes (main)" block');
  if (!check.status.after) missing.push('a filled "### Depois (branch)" block');
  for (const path of check.unsourced) missing.push(`a "Web:" line naming the source of ${path}`);
  return missing;
}

const PROVA_GATE: Gate = {
  name: 'prova',
  decide(commit) {
    const check = checkProva(commit.body, commit.diff);
    const { risky } = classifyCommit(commit);
    if (!check.required && !risky && commit.unlistedMutants.length === 0) {
      return { gate: 'prova', fired: false, detail: 'not required: no src/ behavior change and no risk' };
    }
    const missing = check.required && !check.ok ? missingProva(check) : [];
    if (risky && !hasBlastRadius(commit.body)) missing.push('a filled "Raio de impacto" section (risky)');
    for (const entry of commit.unlistedMutants) missing.push(`the accepted mutant ${entry}`);
    if (missing.length > 0) {
      return { gate: 'prova', fired: true, detail: `required and missing ${missing.join(', ')}` };
    }
    return { gate: 'prova', fired: true, detail: 'required: the body fills what the diff needs' };
  },
};

const DOCS_GATE: Gate = {
  name: 'docs',
  decide(commit) {
    const decision = decideDocs(commit.subject, commit.body, commit.diff);
    const fired = decision.kind !== 'release' && decision.kind !== 'no-visible-text';
    return { gate: 'docs', fired, detail: describeDocs(decision) };
  },
};

/** The registry a new gate joins, with its own decide() over a commit. */
const GATES: readonly Gate[] = [RISK_GATE, FAILS_ON_MAIN_GATE, PROVA_GATE, DOCS_GATE];

export function replayGates(commits: readonly CommitInput[], gates: readonly Gate[] = GATES): ReplayReport {
  const replayed = commits.map((commit) => ({
    sha: commit.sha,
    subject: commit.subject,
    decisions: gates.map((gate) => gate.decide(commit)),
  }));
  const decisions = replayed.flatMap((commit) => commit.decisions);
  const fired = decisions.filter((decision) => decision.fired).length;
  return { commits: replayed, fired, skipped: decisions.length - fired };
}

async function defaultRevision(root: string): Promise<string> {
  const base = (await resolveBase(root)) ?? ((await revisionExists('HEAD', root)) ? 'HEAD' : undefined);
  if (base === undefined) throw new Error('no origin/main, main or HEAD revision found');
  return base;
}

/**
 * The last `count` commits on the trunk line, each with the diff against its
 * first parent. A squash merge has one parent; `--first-parent` keeps the
 * replay on the commits that actually landed on the trunk.
 */
export async function readCommits(rev: string, count: number, root: string): Promise<CommitInput[]> {
  const shas = (await git(['log', '--first-parent', '-n', String(count), '--format=%H', rev], root))
    .split('\n')
    .filter((line) => line !== '');
  const currentSurface = writeSurface(root);
  const commits: CommitInput[] = [];
  for (const sha of shas) {
    const parent = await gitQuiet(['rev-parse', '--verify', '--quiet', `${sha}^`], root);
    if (parent === undefined) continue;
    const surface = mergeSurfaces(currentSurface, await writeSurfaceAt(parent, root));
    const body = await git(['log', '-1', '--format=%b', sha], root);
    const diff = await diffAgainst(parent, { head: sha, cwd: root });
    commits.push({
      sha,
      subject: (await git(['log', '-1', '--format=%s', sha], root)).trim(),
      body,
      diff,
      unlistedMutants: await unlistedAccepted(body, diff, sha, root),
      nameStatus: await diffAgainst(parent, { head: sha, flags: ['--name-status'], cwd: root }),
      writeSurface: surface,
    });
  }
  return commits;
}

interface Options {
  rev?: string;
  commits: number;
  gates: string[];
  json: boolean;
}

const DEFAULT_COMMITS = 10;

function parseOptions(argv: string[]): Options {
  const rev = parseValueFlag(argv, '--rev', 'a revision');
  const commits = parseValueFlag(rev.rest, '--commits', 'a whole number of at least 1');
  const gates = parseValueFlags(commits.rest, '--gate', 'a name');
  const options: Options = { rev: rev.value, commits: DEFAULT_COMMITS, gates: gates.values, json: false };
  if (commits.value !== undefined) {
    const count = parseInteger(commits.value, 1);
    if (count === undefined) throw new Error('--commits needs a whole number of at least 1');
    options.commits = count;
  }
  for (const arg of gates.rest) {
    if (arg === '--json') options.json = true;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

function selectGates(names: readonly string[]): Gate[] {
  if (names.length === 0) return [...GATES];
  const selected: Gate[] = [];
  for (const name of names) {
    const gate = GATES.find((candidate) => candidate.name === name);
    if (gate === undefined) {
      throw new Error(`unknown gate: ${name} (known: ${GATES.map((candidate) => candidate.name).join(', ')})`);
    }
    if (!selected.includes(gate)) selected.push(gate);
  }
  return selected;
}

function format(report: ReplayReport, rev: string): string {
  const lines = [`replay-gates: ${report.commits.length} commits from ${rev}`];
  for (const commit of report.commits) {
    lines.push(`${commit.sha.slice(0, 7)} ${commit.subject}`);
    for (const decision of commit.decisions) {
      lines.push(`  ${decision.gate}: ${decision.fired ? 'FIRED' : 'skipped'} (${decision.detail})`);
    }
  }
  lines.push(`replay-gates: ${report.fired} fired, ${report.skipped} skipped`);
  return lines.join('\n');
}

async function main(): Promise<void> {
  try {
    const options = parseOptions(process.argv.slice(2));
    const root = await repoRoot();
    const rev = options.rev ?? (await defaultRevision(root));
    const report = replayGates(await readCommits(rev, options.commits, root), selectGates(options.gates));
    console.log(options.json ? JSON.stringify({ rev, ...report }, null, 2) : format(report, rev));
  } catch (error) {
    console.error(`replay-gates: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
