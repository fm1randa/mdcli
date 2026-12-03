import { parseValueFlag, spawn } from './git.js';
import { parseInteger } from '../src/utils/parse.js';

// A browser flake was closed twice on one green rerun (#248, #379). This runs
// the browser phase N times and passes only when every run is green. With
// --cold it first drops Chrome's install from the page cache, so each run pays
// the first launch of a fresh runner instead of reusing the previous run's
// reads; that first launch is where #379 failed. To reproduce a slow runner
// disk as well, wrap the call in an I/O limit, for example
// `sudo systemd-run --scope -p "IOReadBandwidthMax=/dev/sda 10M" -- sudo -u "$USER" env PATH="$PATH" bun scripts/repeat-browser-tests.ts --cold`.
//
// Usage: bun scripts/repeat-browser-tests.ts [--runs N] [--cold] [--chrome-dir DIR] [-- command...]
// The command defaults to `bun run test:browser`.

const DEFAULT_RUNS = 20;
const DEFAULT_COMMAND = ['bun', 'run', 'test:browser'] as const;
const DEFAULT_CHROME_DIR = '/opt/google/chrome';
const FAILURE_TAIL_LINES = 40;

interface Options {
  runs: number;
  cold: boolean;
  chromeDir: string;
  command: string[];
}

function parseOptions(argv: readonly string[]): Options {
  const separator = argv.indexOf('--');
  const flags = separator === -1 ? argv : argv.slice(0, separator);
  const command = separator === -1 ? [...DEFAULT_COMMAND] : argv.slice(separator + 1);
  if (command.length === 0) throw new Error('-- needs a command');
  const runsFlag = parseValueFlag(flags, '--runs', 'a whole number of at least 1');
  const dirFlag = parseValueFlag(runsFlag.rest, '--chrome-dir', 'a directory');
  const cold = dirFlag.rest.includes('--cold');
  const unknown = dirFlag.rest.find((arg) => arg !== '--cold');
  if (unknown !== undefined) throw new Error(`unknown argument: ${unknown}`);
  const runs = runsFlag.value === undefined ? DEFAULT_RUNS : parseInteger(runsFlag.value, 1);
  if (runs === undefined) throw new Error('--runs needs a whole number of at least 1');
  return { runs, cold, chromeDir: dirFlag.value ?? DEFAULT_CHROME_DIR, command };
}

/** Drops every file under `dir` from the page cache (GNU dd's nocache flag, no root needed). */
async function evict(dir: string): Promise<void> {
  const result = await spawn(['find', dir, '-type', 'f', '-exec', 'dd', 'iflag=nocache', 'count=0', 'status=none', 'if={}', ';']);
  if (result.exitCode !== 0) {
    throw new Error(`could not drop ${dir} from the page cache (needs GNU dd on Linux): ${result.stderr.toString().trim()}`);
  }
}

async function main(): Promise<void> {
  try {
    const options = parseOptions(process.argv.slice(2));
    const what = `${options.command.join(' ')}${options.cold ? `, ${options.chromeDir} dropped from the page cache before each run` : ''}`;
    console.log(`repeat: ${options.runs} run(s) of ${what}`);
    let green = 0;
    for (let run = 1; run <= options.runs; run++) {
      if (options.cold) await evict(options.chromeDir);
      const start = performance.now();
      const result = await spawn(options.command);
      const seconds = ((performance.now() - start) / 1000).toFixed(1);
      if (result.exitCode === 0) {
        green++;
        console.log(`run ${run}/${options.runs}: pass (${seconds} s)`);
        continue;
      }
      console.log(`run ${run}/${options.runs}: FAIL, exit ${result.exitCode} (${seconds} s)`);
      const output = `${result.stdout.toString()}${result.stderr.toString()}`.trimEnd().split('\n');
      for (const line of output.slice(-FAILURE_TAIL_LINES)) console.log(`  ${line}`);
    }
    console.log(`repeat: ${green}/${options.runs} green`);
    if (green !== options.runs) process.exitCode = 1;
  } catch (error) {
    console.error(`repeat: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  }
}

if (import.meta.main) await main();
