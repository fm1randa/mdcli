// Checked by `bun run typecheck`, never run: each @ts-expect-error fails tsc
// as "unused" the day `LazyModules` accepts that specifier, and the last line
// is the positive control that a mapped specifier compiles.
import { requireModule } from '../src/lib/require-module.js';

export function refusesSpawnModules(): unknown[] {
  return [
    // @ts-expect-error a spawner loaded here would skip no-sync-spawn's namespace-import check.
    requireModule('node:child_process'),
    // @ts-expect-error the unprefixed name of the same module.
    requireModule('child_process'),
    // @ts-expect-error Bun.spawn and Bun.spawnSync.
    requireModule('bun'),
    requireModule('cli-table3'),
  ];
}
