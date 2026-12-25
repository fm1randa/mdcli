import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
// A namespace import, so on a base without one of them this file fails by assertion (fails-on-main), not at load.
import * as timeouts from '../src/lib/timeouts.js';

// JAR-033: the READMEs repeat waits src/lib/timeouts.ts owns. Each file must
// state exactly these, in this order, so a changed constant, a changed text
// and a new duration nobody tied to its constant all fail here.
const DURATION = /(?<![\w.,])\d+(?:[.,]\d+)?[ -]?(?:ms|s|min|h|milissegundos?|segundos?|minutos?|horas?|milliseconds?|seconds?|minutes?|hours?)(?![\p{L}\d])/giu;

function durations(text: string): string[] {
  return text.match(DURATION) ?? [];
}

const { BACKGROUND_UPDATE_TIMEOUT_MS, DEFAULT_SYNC_TIMEOUT_SECONDS, MS_PER_SECOND, STUCK_SYNC_AGE_MS, UPDATE_CHECK_INTERVAL_MS } = timeouts;

const checkHours = UPDATE_CHECK_INTERVAL_MS / (60 * 60 * MS_PER_SECOND);
const stuckHours = STUCK_SYNC_AGE_MS / (60 * 60 * MS_PER_SECOND);
const releaseSeconds = BACKGROUND_UPDATE_TIMEOUT_MS / MS_PER_SECOND;

const EXPECTED = {
  'README.md': [`${checkHours} horas`, `${releaseSeconds.toLocaleString('pt-BR')} s`, `${stuckHours} horas`, `${DEFAULT_SYNC_TIMEOUT_SECONDS}s`],
  'README.en.md': [`${checkHours} hours`, `${releaseSeconds.toLocaleString('en-US')} s`, `${stuckHours} hours`, `${DEFAULT_SYNC_TIMEOUT_SECONDS}s`],
};

describe('README durations', () => {
  test('reads every spelling of a duration, and no other number', () => {
    expect(durations('a cada 24 horas, timeout de 1,5 s (padrão: 120s), 30 minutes, 250 ms')).toEqual([
      '24 horas', '1,5 s', '120s', '30 minutes', '250 ms',
    ]);
    expect(durations('versão 2026.10.13, saem com 0 só se, v1.5 stable, --id 501 --name x')).toEqual([]);
  });

  for (const [file, expected] of Object.entries(EXPECTED)) {
    test(`${file} states the waits src/lib/timeouts.ts sets`, () => {
      expect(durations(readFileSync(join(import.meta.dir, '..', file), 'utf8'))).toEqual(expected);
    });
  }
});
