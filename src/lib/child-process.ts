// The one place src/ and bin/ start a child process (JAR-032):
// local/no-raw-spawn and local/no-sync-spawn refuse a spawn anywhere else.
import { execSync, spawn, spawnSync } from 'node:child_process';
import { $ } from 'bun';

export interface InheritedShellResult {
  error: Error | undefined;
  status: number | null;
  signal: string | null;
}

/** The command string may contain arguments (`code --wait`), so it runs through a shell. */
export function runInheritedShell(command: string): InheritedShellResult {
  const result = spawnSync(command, { shell: true, stdio: 'inherit' });
  return {
    error: result.error,
    status: result.status,
    signal: result.signal,
  };
}

export function readCommandStdout(command: string): string {
  return execSync(command, { encoding: 'utf-8' });
}

/** Runs `command` with each item as one argument and returns its stdout; rejects when it is missing or exits non-zero. */
export async function readProgramStdout(command: readonly string[]): Promise<string> {
  return $`${command}`.text();
}

/** Starts a silent child that outlives the CLI; a failure to start is ignored. */
export function startDetached(program: string, args: readonly string[]): void {
  const child = spawn(program, args, { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

/** Runs a child that prints to the CLI's own stdout and stderr. Resolves to its exit code, 1 when it did not start or a signal ended it. */
export function runForeground(program: string, args: readonly string[]): Promise<number> {
  return new Promise((resolve) => {
    const child = spawn(program, args, { stdio: ['ignore', 'inherit', 'inherit'] });
    child.on('error', () => resolve(1));
    child.on('exit', (code) => resolve(code ?? 1));
  });
}
