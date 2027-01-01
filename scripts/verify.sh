#!/usr/bin/env bash
# Verificação completa do mdcli: install, readme sync, typecheck, lint, knip,
# audit, testes e exercício real da CLI (sem tocar a API real nem a config
# do usuário).
# Uso: scripts/verify.sh   — sai com código != 0 em qualquer falha.
set -uo pipefail
cd "$(dirname "$0")/.."

# The private-data guard keys low-entropy numeric terms so the public hash set
# is not a brute-forceable fingerprint (#221). The key lives outside the
# repository; CI passes it as a secret.
if [ -z "${MDCLI_PRIVATE_TERMS_KEY:-}" ] && [ -f "${HOME:-}/.mdcli-team/private-terms.key" ]; then
  MDCLI_PRIVATE_TERMS_KEY=$(cat "${HOME}/.mdcli-team/private-terms.key")
  export MDCLI_PRIVATE_TERMS_KEY
fi
if [ -z "${MDCLI_PRIVATE_TERMS_KEY:-}" ]; then
  echo "aviso: MDCLI_PRIVATE_TERMS_KEY ausente; termos numéricos de baixa entropia não serão verificados"
fi

# Same result on any terminal: the caller's environment must not change what
# the CLI prints. In GitHub CI TERM is unset; claude.ai containers set
# TERM=linux (which makes @inquirer/prompts draw ">" instead of "❯") and may
# force color, which puts ANSI codes in the output the checks below grep.
# Same list as TERMINAL_VARS in test/helpers.ts. TERM=dumb is what turns
# chalk's colors off; NO_COLOR (which chalk ignores) is for other tools.
unset TERM COLORTERM FORCE_COLOR CLICOLOR CLICOLOR_FORCE NO_COLOR TERM_PROGRAM
export NO_COLOR=1 TERM=dumb

FAILED=()

# A millisecond clock for measuring step durations. Bash 5+ uses EPOCHREALTIME
# (no subprocess); macOS bash 3.2 falls back to SECONDS — whole seconds since
# the shell started. Only ever subtracted to time a step, never a wall clock.
now_ms() {
  if [ -n "${EPOCHREALTIME:-}" ]; then
    printf '%s' $(( ${EPOCHREALTIME/./} / 1000 ))
  else
    printf '%s' $(( SECONDS * 1000 ))
  fi
}
fmt_s() { printf '%d.%03d' $(( $1 / 1000 )) $(( $1 % 1000 )); }

RUN_START_MS=$(now_ms)
step() {
  local name="$1"; shift
  echo "::: $name"
  local t0; t0=$(now_ms)
  if "$@"; then echo "✓ $name"; else echo "✗ $name"; FAILED+=("$name"); fi
  printf '⏱ %s: %ss\n' "$name" "$(fmt_s $(( $(now_ms) - t0 )))"
}

# Steps that do not depend on each other run together: each one's output is
# buffered and reported once it finishes, so the log stays readable.
PAR_NAMES=(); PAR_PIDS=(); PAR_LOGS=(); PAR_MS=()
start_step() {
  local name="$1"; shift
  local log; log=$(mktemp)
  PAR_NAMES+=("$name"); PAR_LOGS+=("$log")
  (
    t0=$(now_ms)
    "$@" >"$log" 2>&1
    rc=$?
    printf '%s' $(( $(now_ms) - t0 )) >"$log.ms"
    exit $rc
  ) &
  PAR_PIDS+=("$!")
  echo "::: $name (em paralelo)"
}
wait_steps() {
  local i name pid ms
  for i in "${!PAR_PIDS[@]}"; do
    name=${PAR_NAMES[$i]}; pid=${PAR_PIDS[$i]}
    if wait "$pid"; then
      echo "✓ $name"
    else
      echo "✗ $name"; FAILED+=("$name"); sed 's/^/  /' "${PAR_LOGS[$i]}"
    fi
    ms=$(cat "${PAR_LOGS[$i]}.ms" 2>/dev/null || echo 0)
    printf '⏱ %s: %ss\n' "$name" "$(fmt_s "$ms")"
    rm -f "${PAR_LOGS[$i]}" "${PAR_LOGS[$i]}.ms"
  done
}

if ! command -v bun >/dev/null 2>&1; then
  pin=$(sed -n 's/^[[:space:]]*"packageManager":[[:space:]]*"\([^"]*\)".*/\1/p' package.json | head -n 1)
  echo "bun não está no PATH. package.json pede ${pin:-packageManager}."
  exit 1
fi
bun scripts/bun-pin.ts || exit 1

step "install"   bun install --frozen-lockfile
# README.en.md translates README.md: its top comment records the git blob hash
# of the README.md it matches (readme-blob). Computed in Bun, like
# `git hash-object README.md`, since CI checks out without history.
readme_sync() {
  bun -e '
    const readme = new Uint8Array(await Bun.file("README.md").arrayBuffer());
    const hasher = new Bun.CryptoHasher("sha1");
    hasher.update(`blob ${readme.length}\0`);
    hasher.update(readme);
    const actual = hasher.digest("hex");
    const head = (await Bun.file("README.en.md").text()).split("\n", 1)[0];
    const recorded = head.match(/readme-blob: ([0-9a-f]{40})/)?.[1];
    if (recorded === actual) process.exit(0);
    console.log(recorded
      ? `README.md mudou (blob ${actual}) e o README.en.md ainda traduz o blob ${recorded}.`
      : "README.en.md: falta \"readme-blob: <hash>\" no comentário da linha 1.");
    console.log("Sincronize o README.en.md com o README.md e atualize no comentário da linha 1 o SHA base e o readme-blob (git hash-object README.md).");
    process.exit(1);
  '
}
step "readme sync" readme_sync

# Review notes (AGENTS.md item 19) live in the working tree only: a tracked
# REVIEW-*.md turns a local finding into a stale, leaked document.
review_notes_not_tracked() {
  local tracked
  tracked=$(git ls-files 'REVIEW-*.md')
  if [ -n "$tracked" ]; then
    echo "REVIEW-*.md must not be committed: $tracked"
    echo "Remove them from the index with git rm --cached; .gitignore already ignores them."
    return 1
  fi
}
step "review notes not tracked" review_notes_not_tracked
# The gates' default base (origin/main, else main, else empty to skip) has
# one owner, scripts/git.ts, so the shell and the gates cannot disagree (#286).
gate_base() { bun scripts/git.ts --print-base; }
# The private-data guard is derived from the migration: when a PR maintains
# the guard, every value the diff removes must already have a hash or a reason,
# so a sweep cannot close one finding at a time. The script skips an ordinary
# PR; the test replays the #177 range.
private_terms_corpus() {
  local base
  base=$(gate_base) || return 1
  if [ -z "$base" ]; then echo "sem origin/main nem main: corpus da guarda ignorado"; return 0; fi
  bun scripts/private-terms-corpus.ts --base "$base"
}
step "private-terms corpus" private_terms_corpus
# A squash-merge copies the PR body into the commit, and a pushed message only
# changes with a force-push (issue #216): scan both before they leave.
private_messages() {
  local base
  base=$(gate_base) || return 1
  if [ -z "$base" ]; then echo "sem origin/main nem main: comparação de mensagens ignorada"; return 0; fi
  bun scripts/check-private-messages.ts --base "$base"
}
step "private messages" private_messages
# A copied eslint-disable is a suppression, not a fix (#187): fail when an
# added directive has no reason after "--"; a removal elsewhere never excuses
# it. A shallow checkout without a base ref skips the comparison instead of
# failing on something it cannot see.
eslint_disables() {
  local base
  base=$(gate_base) || return 1
  if [ -z "$base" ]; then echo "sem origin/main nem main: comparação de eslint-disable ignorada"; return 0; fi
  bun scripts/check-eslint-disables.ts --base "$base"
}
start_step "eslint disables" eslint_disables
start_step "typecheck" bun run typecheck
start_step "lint"      bun run lint
start_step "knip"      bun run knip
# The unit tests run at most 4 workers; the typed lint rule tests share one
# ESLint and its TypeScript program in a single --no-isolate worker (#401).
start_step "test unit"  bun run test:unit
start_step "test rules" bun run test:rules
# Audit: high/critical in runtime dependencies fails. In dev, any advisory
# whose fix fits the declared ranges fails too: Dependabot does not bump
# transitive packages, so only the lockfile can take the fix (#415). A dev
# advisory with no fix inside the ranges only warns.
# `bun audit --prod` (honored by bun 1.4.2 though absent from --help) audits
# only the "dependencies" graph.
audit_deps() {
  bun audit --prod --audit-level=high || return 1
  local plan
  plan=$(bun audit fix --dry-run --json) || { echo "bun audit fix --dry-run falhou"; return 1; }
  bun scripts/audit-plan.ts "$plan" || return 1
  bun audit --audit-level=high >/dev/null 2>&1 \
    || echo "⚠ audit: vulnerabilidade high/critical em devDependencies sem correção no range (aviso, não reprova); rode \`bun audit\`"
  return 0
}
step "audit"     audit_deps

# --- E2E da CLI -------------------------------------------------------------
SANDBOX=$(mktemp -d)
export MDCLI_CONFIG_DIR="$SANDBOX"
MOCK_PID=""     # pid of the background job (may be a wrapper script around bun)
MOCK_SERVER_PID="" # pid reported by the mock server itself
# Only stop the processes this run started, so parallel verify runs (other
# clones or agents) on the same machine keep their own mock alive.
cleanup() {
  local pid
  for pid in "$MOCK_SERVER_PID" "$MOCK_PID"; do
    [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null && kill "$pid" 2>/dev/null
  done
  # Reap the killed job here, with stderr closed: otherwise bash reports it
  # on its own stderr as it exits ("Terminated: 15" on macOS, #415).
  [ -n "$MOCK_PID" ] && wait "$MOCK_PID" 2>/dev/null
  rm -rf "$SANDBOX"
}
trap cleanup EXIT
CLI=(bun bin/cli.ts --lang en)

expect_ok() {   # expect_ok <regex> <args...>
  local re="$1"; shift
  local out; out=$("${CLI[@]}" "$@" </dev/null 2>&1) || { echo "saída: $out"; return 1; }
  grep -Eq "$re" <<<"$out" || { echo "esperava /$re/ em: $out"; return 1; }
}
expect_ok_without() { # expect_ok_without <regex> <absent regex> <args...>
  local re="$1" absent="$2"; shift 2
  local out; out=$("${CLI[@]}" "$@" </dev/null 2>&1) || { echo "saída: $out"; return 1; }
  grep -Eq "$re" <<<"$out" || { echo "esperava /$re/ em: $out"; return 1; }
  if grep -Eq "$absent" <<<"$out"; then echo "não esperava /$absent/ em: $out"; return 1; fi
}
expect_ok_ptbr() { # expect_ok_ptbr <regex> <args...> — runs without --lang to assert pt-BR output
  local re="$1"; shift
  local out; out=$(env -u MDCLI_LANG bun bin/cli.ts "$@" </dev/null 2>&1) || { echo "saída: $out"; return 1; }
  grep -Eq "$re" <<<"$out" || { echo "esperava /$re/ em: $out"; return 1; }
}
expect_json() { # expect_json <js condition on d> <args...> — d = JSON parsed from stdout
  local cond="$1"; shift
  local out; out=$("${CLI[@]}" "$@" </dev/null) || { echo "saída: $out"; return 1; }
  OUT="$out" COND="$cond" bun -e 'const d = JSON.parse(process.env.OUT); if (!eval(process.env.COND)) process.exit(1);' \
    || { echo "esperava ($cond) em: $out"; return 1; }
}
expect_fail() { # expect_fail <regex> <args...>
  local re="$1"; shift
  local out
  if out=$("${CLI[@]}" "$@" </dev/null 2>&1); then echo "deveria falhar: $out"; return 1; fi
  grep -Eq "$re" <<<"$out" || { echo "esperava /$re/ em: $out"; return 1; }
}

expect_json_error() { # expect_json_error <regex on .error> <args...> — fails, empty stdout, stderr = {"error": ...}
  local re="$1"; shift
  local out err
  if out=$("${CLI[@]}" "$@" 2>"$SANDBOX/stderr" </dev/null); then echo "deveria falhar: $out"; return 1; fi
  err=$(cat "$SANDBOX/stderr")
  [ -z "$out" ] || { echo "stdout deveria estar vazio: $out"; return 1; }
  ERR="$err" RE="$re" bun -e 'const d = JSON.parse(process.env.ERR); if (!new RegExp(process.env.RE).test(d.error)) process.exit(1);' \
    || { echo "esperava erro JSON /$re/ no stderr: $err"; return 1; }
}

# --version must match package.json exactly (single source of truth).
PKG_VERSION=$(bun -e 'console.log((await Bun.file("package.json").json()).version)')
step "cli --version"        expect_ok "^${PKG_VERSION//./\\.}\$" --version
step "cli --help"           expect_ok 'accounts' --help
for c in auth accounts categories tags rules settings entries cards sync; do
  step "cli $c --help"      expect_ok 'Usage' "$c" --help
done
step "cli sync list --help" expect_ok 'Usage' sync list --help
step "cli sync run --help"  expect_ok 'Usage' sync run --help
step "cli entries import --help" expect_ok 'Usage' entries import --help
step "cli entries import list --help" expect_ok 'Usage' entries import list --help
step "cli entries import run --help" expect_ok 'Usage' entries import run --help
step "cli comando inválido" expect_fail 'unknown command' nope
step "cli auth status"      expect_ok 'Authenticated: No' auth status
# Default language is pt-BR: a few steps without --lang must show pt-BR output.
step "cli pt-BR --help"     expect_ok_ptbr 'Uso:' --help
step "cli pt-BR auth status" expect_ok_ptbr 'Autenticado:' auth status
step "cli sem login"        expect_fail 'Not authenticated' accounts list
# #407: without credentials --regime accrual says so too, instead of reading as the accrual view being off.
step "cli entries summary --regime accrual sem login" expect_fail 'Not authenticated' entries summary -a 204 --regime accrual

# One JSON line per request, so the sync list step can see the method.
# Unset, the mock does not write this file. Older steps do not read it.
export MDCLI_MOCK_LOG="$SANDBOX/mock-requests.log"
: >"$MDCLI_MOCK_LOG"
PORT_FILE="$SANDBOX/port"
bun scripts/mock-api.ts >"$PORT_FILE" 2>/dev/null </dev/null &
MOCK_PID=$!
for _ in $(seq 50); do [ "$(wc -l <"$PORT_FILE")" -ge 2 ] && break; sleep 0.1; done
MOCK_SERVER_PID=$(sed -n 2p "$PORT_FILE")
export MDCLI_API_URL="http://127.0.0.1:$(head -1 "$PORT_FILE")/api"
cat >"$SANDBOX/mdcli.config.json" <<JSON
{"auth":{"apiKey":"verify-key","uid":"verify-uid"},"authMethod":"manual"}
JSON
# Reads connections and the account registry. No --yes. A PUT or POST fails the step.
sync_list() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" sync list </dev/null 2>&1) || { echo "output: $out"; return 1; }
  grep -Eq 'Conta Teste' <<<"$out" || { echo "expected Conta Teste in: $out"; return 1; }
  grep -Eq 'No account' <<<"$out" || { echo "expected an unlinked account in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  [ -n "$fresh" ] || { echo "the mock did not log sync list"; return 1; }
  if grep -Ev '"method":"GET"' <<<"$fresh" | grep -q .; then
    echo "sync list must not write: $fresh"
    return 1
  fi
  grep -Eq '/api/v1/integracao/connections' <<<"$fresh" \
    || { echo "missing GET of connections: $fresh"; return 1; }
}
step "cli accounts list (mock)"        expect_ok 'Conta Teste' accounts list
step "cli sync list (mock)"            sync_list
# The mock turns the connection UPDATING after the PUT and UPDATED on the next
# status check. The CLI waits (statusCheckWindow) and prints the final status;
# a second PUT would spend the daily limit, so the run must keep it at one.
sync_run() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" sync run 201 --yes </dev/null 2>&1) || { echo "output: $out"; return 1; }
  grep -Eq 'Sync finished: connection 501 UPDATED\.' <<<"$out" \
    || { echo "expected the final status in: $out"; return 1; }
  grep -Eq 'Still UPDATING after' <<<"$out" \
    || { echo "expected the wait progress in: $out"; return 1; }
  grep -Eq 'no final status' <<<"$out" && { echo "unexpected timeout in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  [ "$(grep -Fc '"method":"PUT","path":"/api/v1/integracao/connection/update/501"' <<<"$fresh")" = 1 ] \
    || { echo "expected exactly one Sync PUT: $fresh"; return 1; }
  [ "$(grep -Fc '"method":"GET","path":"/api/v1/integracao/connections"' <<<"$fresh")" -ge 3 ] \
    || { echo "expected the status checks after the PUT: $fresh"; return 1; }
  local writes
  writes=$(grep -Ev '"method":"GET"' <<<"$fresh" | grep -Fxv '{"method":"PUT","path":"/api/v1/integracao/connection/update/501"}')
  [ -z "$writes" ] || { echo "sync run made another write: $writes"; return 1; }
}
step "cli sync run (mock)"             sync_run
# The import steps only read. The one POST allowed is the AI category
# suggestion (smartmatch/ai); a commit POST, a Sync PUT, or any other write
# fails the step. The commit bodies are asserted by the test suite.
reads_and_ai_only() {
  local writes
  writes=$(grep -Ev '"method":"GET"' <<<"$1" | grep -Fxv '{"method":"POST","path":"/api/v1/smartmatch/ai"}')
  if [ -n "$writes" ]; then
    echo "$2 must not write: $writes"
    return 1
  fi
}
# A --since inside the 90-day window whatever day verify runs on.
IMPORT_SINCE=$(bun -e 'import { localDay } from "./test/helpers.ts"; console.log(localDay(-30))')
# Without --since and without a connection summary (the mock has none, like a real GET): the statement
# since the account's last statement date (the mock sets it 3 days ago), and the AI for the category. No --yes.
LAST_STATEMENT=$(bun -e 'import { localDay } from "./test/helpers.ts"; console.log(localDay(-3))')
import_list() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" entries import list -a 201 </dev/null 2>&1) || { echo "output: $out"; return 1; }
  grep -Eq 'Padaria Ficticia' <<<"$out" || { echo "expected the statement in: $out"; return 1; }
  grep -Eq 'aaaaaaaa' <<<"$out" || { echo "expected the prefix in: $out"; return 1; }
  grep -Eq 'Alimentação \(AI\)' <<<"$out" || { echo "expected the AI category in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  [ -n "$fresh" ] || { echo "the mock did not log import list"; return 1; }
  grep -Fq "\"path\":\"/api/v1/integracao/account/301/transactions\",\"query\":\"start=$LAST_STATEMENT\"" <<<"$fresh" \
    || { echo "without --since, import list must load the statement since $LAST_STATEMENT: $fresh"; return 1; }
  grep -Eq '/v2/lancamentos' <<<"$fresh" \
    || { echo "missing GET of candidates: $fresh"; return 1; }
  grep -Eq '/api/v1/smartmatch/ai' <<<"$fresh" \
    || { echo "missing the AI POST: $fresh"; return 1; }
  reads_and_ai_only "$fresh" "entries import list"
}
step "cli entries import list (mock)"  import_list
step "cli entries import list --search-* (mock)" expect_ok 'Candidates' entries import list -a 201 --search-from 2026-01-01 --search-to 2026-12-31
# Rehearses an Import with --ids over the full statement (--since). No --yes.
import_run_dry() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" entries import run -a 201 --since "$IMPORT_SINCE" --ids aaaaaaaa -c 10 --dry-run </dev/null 2>&1) \
    || { echo "output: $out"; return 1; }
  grep -Eq 'aaaaaaaa' <<<"$out" || { echo "expected the prefix in: $out"; return 1; }
  grep -Eq 'Dry run' <<<"$out" || { echo "expected the dry-run notice in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  grep -Eq '/api/v1/integracao/account/301/transactions' <<<"$fresh" \
    || { echo "missing GET of transactions: $fresh"; return 1; }
  # One read of the session state, with the uid like the web, for every preference the run needs.
  [ "$(grep -Fc '"path":"/api/v1/frontend/sessao","query":"uid=verify-uid"' <<<"$fresh")" = 1 ] \
    && [ "$(grep -Fc '/api/v1/frontend/sessao' <<<"$fresh")" = 1 ] \
    || { echo "expected one GET of the session state with uid=verify-uid: $fresh"; return 1; }
  reads_and_ai_only "$fresh" "entries import run --dry-run"
}
step "cli entries import run --dry-run (mock)" import_run_dry
# The --overwrite flag turns sobrescrever on for the run only, without writing it back: the --json
# overwrite says where each toggle came from (a flag vs the saved preference).
import_run_overwrite_dry() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" entries import run -a 201 --since "$IMPORT_SINCE" --ids aaaaaaaa -c 10 --dry-run --overwrite --json </dev/null) \
    || { echo "output: $out"; return 1; }
  OUT="$out" bun -e 'const d = JSON.parse(process.env.OUT); const o = d.overwrite; if (o.value !== true || o.valueSource !== "flag" || o.description !== true || o.descriptionSource !== "preferences") process.exit(1)' \
    || { echo "expected --overwrite to set sobrescrever from a flag in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  reads_and_ai_only "$fresh" "entries import run --dry-run --overwrite"
}
step "cli entries import run --dry-run --overwrite (mock)" import_run_overwrite_dry
# Rehearses an Import from a --plan file over the statement since the last statement date (no --since). No --yes.
import_run_plan_dry() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local plan="$SANDBOX/import-plan.json"
  cat >"$plan" <<'JSON'
{"transactions":[{"id":"aaaaaaaa","action":"import","category":10,"description":"Plano ensaiado"}]}
JSON
  local out
  out=$("${CLI[@]}" entries import run -a 201 --plan "$plan" --dry-run </dev/null 2>&1) \
    || { echo "output: $out"; return 1; }
  grep -Eq 'Plano ensaiado' <<<"$out" || { echo "expected the plan description in: $out"; return 1; }
  grep -Eq 'Dry run' <<<"$out" || { echo "expected the dry-run notice in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  reads_and_ai_only "$fresh" "entries import run --plan --dry-run"
}
step "cli entries import run --plan --dry-run (mock)" import_run_plan_dry
# The --json contract is one type: what `import list --json` writes is a `--plan` file as is,
# for each action the list emits: import (Padaria), conciliate (Mercado, linked to Entry 4321)
# and skip (Cafe, duplicate of Entry 77, and Feira, recorded by a reconciled group, #554).
# At 255dceb the list wrote conciliateWith and the plan only read entry, so this failed.
import_list_roundtrip() {
  local log="$MDCLI_MOCK_LOG"
  local plan="$SANDBOX/import-list-plan.json"
  "${CLI[@]}" entries import list -a 201 --since "$IMPORT_SINCE" --json >"$plan" </dev/null \
    || { echo "entries import list --json failed"; return 1; }
  # Only the run's requests, so the start it sent is the plan's since and not the list's.
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" entries import run -a 201 --plan "$plan" --dry-run --json </dev/null) \
    || { echo "entries import run --plan rejected the list output: $out"; return 1; }
  OUT="$out" bun -e '
    const d = JSON.parse(process.env.OUT);
    const i = d.imported[0];
    const c = d.conciliated[0];
    const skipped = d.skipped.map((s) => `${s.prefix} ${s.reason}`).join();
    if (d.dryRun !== true) process.exit(1);
    if (d.imported.length !== 1 || i.description !== "Padaria Ficticia" || i.categoryId !== 10 || i.value !== -12.34) process.exit(1);
    if (d.conciliated.length !== 1 || c.prefix !== "bbbbbbbb" || c.entryId !== 4321) process.exit(1);
    if (skipped !== "cccccccc plan,ffffffff plan") process.exit(1);
  ' || { echo "expected the listed import, conciliation and skip in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  grep -Fq "\"path\":\"/api/v1/integracao/account/301/transactions\",\"query\":\"start=$IMPORT_SINCE\"" <<<"$fresh" \
    || { echo "the --plan run must load the statement since the plan's since ($IMPORT_SINCE): $fresh"; return 1; }
  reads_and_ai_only "$fresh" "entries import list --json > --plan"
}
step "cli entries import list --json is a --plan (mock)" import_list_roundtrip
# A plan's "search" is the window the run asks candidates for, and --search-to overrides its own side (#406).
# A conciliate whose entry is not a candidate is refused, naming the window the run used (the mock
# statement's 2026-10-01..2026-10-20, ±2 days).
import_run_plan_search() {
  local log="$MDCLI_MOCK_LOG"
  local plan="$SANDBOX/import-plan-search.json"
  local from to flag_to
  from=$(bun -e 'import { localDay } from "./test/helpers.ts"; console.log(localDay(-40))')
  to=$(bun -e 'import { localDay } from "./test/helpers.ts"; console.log(localDay(-35))')
  flag_to=$(bun -e 'import { localDay } from "./test/helpers.ts"; console.log(localDay(-30))')
  printf '{"search":{"from":"%s","to":"%s"},"transactions":[{"id":"aaaaaaaa","action":"skip"}]}\n' "$from" "$to" >"$plan"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  "${CLI[@]}" entries import run -a 201 --plan "$plan" --dry-run --json </dev/null >/dev/null \
    || { echo "entries import run --plan with search failed"; return 1; }
  "${CLI[@]}" entries import run -a 201 --plan "$plan" --search-to "$flag_to" --dry-run --json </dev/null >/dev/null \
    || { echo "entries import run --plan with search and --search-to failed"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  grep -Fq "inicio=$from&fim=$to&" <<<"$fresh" \
    || { echo "the --plan run must ask candidates in the plan's search ($from..$to): $fresh"; return 1; }
  grep -Fq "inicio=$from&fim=$flag_to&" <<<"$fresh" \
    || { echo "--search-to must override the plan's search end ($from..$flag_to): $fresh"; return 1; }
  reads_and_ai_only "$fresh" "entries import run --plan with search"
  printf '{"transactions":[{"id":"aaaaaaaa","action":"conciliate","entry":999999}]}\n' >"$plan"
  local out
  if out=$("${CLI[@]}" entries import run -a 201 --plan "$plan" --dry-run </dev/null 2>&1); then
    echo "a conciliate with an entry outside the window must be refused: $out"
    return 1
  fi
  grep -Fq 'This run searched candidates from 2026-09-29 to 2026-10-22.' <<<"$out" \
    || { echo "expected the refusal to name the search window in: $out"; return 1; }
}
step "cli entries import run --plan search window (mock)" import_run_plan_search
# Rehearses an Import chosen in $EDITOR. A fake editor checks the line the file
# opened with (the AI category included) and rewrites the description. The
# temporary file must be gone afterwards.
import_run_edit_dry() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local editor="$SANDBOX/fake-editor.sh"
  cat >"$editor" <<SH
#!/bin/sh
echo "\$1" > "$SANDBOX/edit-path"
grep -qx 'import aaaaaaaa 2026-10-07 -12.34 Alimentação | Padaria Ficticia' "\$1" || exit 9
echo 'import aaaaaaaa 2026-10-07 -12,34 10 | Padaria editada' > "\$1"
SH
  local out
  out=$(EDITOR="sh $editor" "${CLI[@]}" entries import run -a 201 --edit --dry-run --json </dev/null 2>&1) \
    || { echo "output: $out"; return 1; }
  bun -e 'const d = JSON.parse(process.argv[1]); const i = d.imported[0]; if (d.dryRun !== true || d.imported.length !== 1 || i.description !== "Padaria editada" || i.categoryId !== 10) process.exit(1)' "$out" \
    || { echo "expected the edited dry run in: $out"; return 1; }
  local path
  path=$(cat "$SANDBOX/edit-path")
  [ ! -e "$path" ] || { echo "the --edit file was left on disk: $path"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  reads_and_ai_only "$fresh" "entries import run --edit --dry-run"
}
step "cli entries import run --edit --dry-run (mock)" import_run_edit_dry
# The web's balances (#67): the mock sums Conta Teste's seeded entries up to --at
# (the -45 scheduled for 2027-01-10 only in the projected one); the stale
# bank statement (250.50) is only bankBalance.
step "cli accounts list --at balances (mock)" expect_json 'd.find((a) => a.id === 201).balance === -1512.5 && d.find((a) => a.id === 201).projectedBalance === -1557.5 && d.find((a) => a.id === 201).bankBalance === 250.5 && d.find((a) => a.id === 202).balance === null' accounts list --json --at 2027-01-31
step "cli accounts list --json (mock)" bash -c '"$@" accounts list --json </dev/null | bun -e "const d=JSON.parse(await Bun.stdin.text()); if(!JSON.stringify(d).includes(\"Conta Teste\")) process.exit(1)"' _ "${CLI[@]}"
# Writes (POST/PUT/DELETE) go through the same request() path as reads; the
# mock checks the JSON payload, echoes it back and answers DELETE with 204.
step "cli accounts create (mock)"        expect_ok 'Type: Poupança' accounts create --name Reserva --type Poupança --balance 100
step "cli accounts create --json (mock)" expect_json 'd.id === 2001 && d.nome === "Reserva" && d.tipoNovo === 122 && d.saldoInicial === 100' accounts create --name Reserva --type Poupança --balance 100 --json
step "cli accounts create form (mock)"   expect_json 'd.dataSaldoInicial === "2026-01-31" && d.saldoInicial === -100 && d.liquidez === 0' accounts create --name Reserva --type Poupança --balance 100 --debtor --balance-date 2026-01-31 --liquidity fixed --json
step "cli accounts update --close (mock)" expect_json 'd.status === false && d.encerrada === true && d.exibirBP === false' accounts update 201 --inactive --close --hide-net-worth --json
step "cli accounts update (mock)"        expect_ok 'Account "Conta Teste PF" updated' accounts update 201 --name "Conta Teste PF" --inactive
step "cli accounts update --json (mock)" expect_json 'd.id === 201 && d.nome === "Conta Teste PF" && d.status === false' accounts update 201 --name "Conta Teste PF" --inactive --json
step "cli accounts delete (mock)"        expect_ok 'Account 201 deleted' accounts delete 201 --dangerously-skip-confirmation
step "cli accounts delete --json (mock)" expect_json 'd.deleted === true && d.id === 201' accounts delete 201 --dangerously-skip-confirmation --json
step "cli accounts delete inexistente (mock)" expect_fail 'DELETE /v1/cadastros/contas/9999\): 404' accounts delete 9999 --dangerously-skip-confirmation

# Card / invoice / entries writes — regressions #12/#17 (card dates) and #10/#15
# (installment/transfer update). Mock only; never the real API.
# Fill rules (#373): read from GET /v1/regras, in the web order (expense, income,
# transfer, inactive), with the transfer destination and the card plastic named.
# The command only reads: every request it makes is a GET, /v1/regras among them.
rules_list_read_only() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" rules list </dev/null 2>&1) || { echo "output: $out"; return 1; }
  grep -Fq 'Conta Teste → Poupança Teste' <<<"$out" || { echo "expected the transfer accounts in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  grep -Fq '"method":"GET","path":"/api/v1/regras"' <<<"$fresh" || { echo "missing GET of /v1/regras: $fresh"; return 1; }
  if grep -Ev '"method":"GET"' <<<"$fresh" | grep -q .; then
    echo "rules list must not write: $fresh"
    return 1
  fi
}
step "cli rules list (mock)"        rules_list_read_only
step "cli rules list --json (mock)" expect_json 'd.map((r) => r.id).join() === "71,74,72,73,75" && d[3].destinationAccountName === "Poupança Teste" && d[1].plasticName === "Adicional" && d[0].keywords.join("|") === "mercado teste|supermercado" && d[0].tagNames[0] === "Trabalho"' rules list --json
# Rule edits (#450): PUT /v1/regras/{id} with the whole rule, as the web sends it. The mock
# answers 400 to a partial body or a descricaoImportacao that is not a boolean, so a pass
# proves the CLI resent every field; a keyword with a comma is refused before any write.
step "cli rules update --account (mock)" expect_json 'd.id === 71 && d.accountId === 204 && d.accountName === "Poupança Teste" && d.active === true && d.importDescription === true' rules update 71 --account "Poupança Teste" --json
step "cli rules update --inactive (mock)" expect_json 'd.id === 74 && d.active === false && d.plasticId === 63' rules update 74 --inactive --json
step "cli rules update keyword comma (mock)" expect_fail 'has a comma' rules update 71 --keyword "a,b"
# Usage settings (#418): read from the session state (usuario.conta.config, #429), as the web does,
# never from a GET /v1/usuarios/configuracoes the web does not make, and only read.
settings_read_only() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$("${CLI[@]}" settings </dev/null 2>&1) || { echo "output: $out"; return 1; }
  grep -Eq 'subcategoriasObr +│ false' <<<"$out" || { echo "expected subcategoriasObr in: $out"; return 1; }
  local fresh
  fresh=$(tail -n +"$((before + 1))" "$log")
  grep -Fq '"method":"GET","path":"/api/v1/frontend/sessao"' <<<"$fresh" || { echo "missing GET of /v1/frontend/sessao: $fresh"; return 1; }
  if grep -Fq '/usuarios/configuracoes' <<<"$fresh"; then
    echo "settings must come from the session, not /v1/usuarios/configuracoes: $fresh"
    return 1
  fi
  if grep -Ev '"method":"GET"' <<<"$fresh" | grep -q .; then
    echo "settings must not write: $fresh"
    return 1
  fi
}
step "cli settings (mock)"        settings_read_only
step "cli settings --json (mock)" expect_json 'd.contatosO === false && d.subcategoriasObr === false && d.moeda === 1' settings --json
step "cli entries create campos das configurações --dry-run (mock)" expect_json 'd.ndocumento === "NF-7" && d.contato === 5 && d.centro === 6 && d.forma === 8 && d.projeto === 7 && d.dataCompetencia === "2025-12-31"' entries create -a 201 -d Feira -v 30 -c 11 -D 2026-01-05 --document NF-7 --contact 5 --cost-center 6 --payment-method 8 --project 7 --accrual-date 2025-12-31 --dry-run
step "cli entries create --accrual-date em cartão recusado (mock)" expect_fail 'accrual-date does not apply to a credit card' entries create -a 202 -d Voo -v 10 -c 10 -D 2026-01-05 --accrual-date 2025-12-31
step "cli categories list --json parent (mock)" expect_json 'd.find((c) => c.id === 11).parent === 10 && d.find((c) => c.id === 10).parent === null' categories list --json
step "cli categories update --parent (mock)" expect_json 'd.id === 40 && d.pai === 10 && d.nome === "Alimentação/Outros"' categories update 40 --parent Alimentação --yes --json
step "cli categories update --parent com filhas recusado (mock)" expect_fail 'has subcategories' categories update 10 --parent 40 --yes
step "cli cards list (mock)"                 expect_ok 'Cartão Teste' cards list
step "cli cards invoice (mock)"              expect_ok 'Mercado' cards invoice -a 202 --month 2026-01
# Bill total (-87.50) must ignore the payment (+100) listed among the items.
step "cli cards invoice total (mock)"        expect_ok 'Total: -R\$.*87,50' cards invoice -a 202 --month 2026-01
step "cli cards invoice --json (mock)"       expect_json 'Array.isArray(d) && d[0]?.description === "Mercado"' cards invoice -a 202 --month 2026-01 --json
step "cli cards invoice primeiraFatura (mock)" expect_ok 'Mercado' cards invoice -a 203
# Maintenance 2026-10-21: --month on a card without proximoVencimento assumed
# day 10; it now takes primeiraFatura's day (16 in the mock).
step "cli cards invoice --month sem vencimento (mock)" expect_ok 'Cartão Teste Sem Vencimento - 2026-02-16' cards invoice -a 203 --month 2026-02
# Real use 2026-10-19: --month on a card with a date-only proximoVencimento
# (2026-11-16) asked for the 15th in UTC-3; months 00/13 reached the API.
in_sao_paulo() { TZ=America/Sao_Paulo "$@"; }
step "cli cards invoice --month vencimento local (mock)" in_sao_paulo expect_ok 'Cartão Teste Dois - 2026-11-16 \(1 entries\)' cards invoice -a 205 --month 2026-11
step "cli cards invoice --month 2026-13 recusado (mock)" expect_fail 'Invalid invoice month "2026-13"' cards invoice -a 205 --month 2026-13
step "cli cards invoice --month 2026-00 recusado (mock)" expect_fail 'Invalid invoice month "2026-00"' cards invoice -a 205 --month 2026-00
step "cli entries create --invoice 2026-13 recusado (mock)" expect_fail 'Invalid invoice month "2026-13"' entries create -a 205 -d X -v 1 -c 10 --invoice 2026-13
# Same item, same date in both commands (real use, 2026-10-19): date is the due
# date, as in entries list; the purchase date is purchaseDate; dueDate stays.
step "cli cards invoice --json date = vencimento (mock)" in_sao_paulo expect_json 'd.length === 1 && d[0].id === 123456 && d[0].date === "2026-11-16" && d[0].dueDate === "2026-11-16" && d[0].purchaseDate === "2025-11-19" && d[0].competenceDate === "2025-11-19"' cards invoice -a 205 --month 2026-11 --json
# Invoice summary (resumo) in text mode; --json stays a bare array.
step "cli cards invoice resumo pago (mock)" expect_ok 'Paid +R\$.*100,00' cards invoice -a 202 --month 2026-01
step "cli cards invoice resumo anterior (mock)"  expect_ok 'Previous invoice +-R\$.*100,00' cards invoice -a 202 --month 2026-01
step "cli cards invoice resumo não conciliado (mock)" expect_ok 'Unreconciled +-R\$.*87,50' cards invoice -a 202 --month 2026-01
step "cli cards invoice resumo fechamento (mock)" expect_ok 'Closing date +2026-01-08' cards invoice -a 202 --month 2026-01
step "cli cards invoice resumo limite (mock)"     in_sao_paulo expect_ok 'Limit +R\$.*5\.000,00' cards invoice -a 205 --month 2026-11
step "cli cards invoice resumo disponível (mock)" in_sao_paulo expect_ok 'Available +R\$.*4\.876,55' cards invoice -a 205 --month 2026-11
step "cli cards invoice coluna da compra (mock)" in_sao_paulo expect_ok '2025-11-19 +│ Item Parcelado' cards invoice -a 205 --month 2026-11
step "cli cards invoice --json segue array (mock)" expect_json 'Array.isArray(d) && d.length === 2 && d.every((e) => !("resumo" in e) && !("Paid" in e))' cards invoice -a 202 --month 2026-01 --json
step "cli cards invoice --json --summary (mock)" expect_json 'd.invoice.total === -87.5 && d.invoice.unreconciled === -87.5 && d.invoice.paid === 100 && d.invoice.closingDate === "2026-01-08" && Array.isArray(d.entries) && d.entries.length === 2' cards invoice -a 202 --month 2026-01 --json --summary
step "cli cards invoice --summary sem itens (mock)" expect_ok_without 'Unreconciled +-R\$.*87,50' 'Mercado' cards invoice -a 202 --month 2026-01 --summary
step "cli cards invoice conta que não é cartão (mock)" expect_fail 'Account 204 is not a credit card' cards invoice -a 204
step "cli cards invoice --month inválido com --json (mock)" expect_json_error 'Invalid invoice month "2026-13"' cards invoice -a 205 --month 2026-13 --json
step "cli entries list cartão mesma data do invoice (mock)" in_sao_paulo expect_json 'd.length === 1 && d[0].id === 123456 && d[0].date === "2026-11-16" && d[0].competenceDate === "2025-11-19"' entries list -a 205 -f 2026-11-01 -t 2026-11-30 --json
step "cli cards list --json campos do cartão (mock)" expect_json 'd.some((c) => c.id === 205 && c.limit === 5000 && c.dueDay === 16 && c.nextDueDate === "2026-11-16" && c.nextClosingDate === "2026-11-05" && c.closingDaysBeforeDue === 11 && c.paymentAccountId === 201) && d.every((c) => !("balance" in c))' cards list --json
step "cli cards future (mock)"               expect_ok 'Notebook' cards future -a 202
# Bare-array API: remaining derived from "3/6" → 4 (old code always returned []).
step "cli cards future --json (mock)"        expect_json 'Array.isArray(d) && d.length === 1 && d[0]?.installment === "3/6" && d[0]?.remaining === 4' cards future -a 202 --json
# Issue #324: a Pix that pays a card invoice (Conta Teste Pix 208, Cartão Teste Pagamento 207 in
# mock-invoice-payment.ts) is an import candidate only once the invoice is closed, as in the web. The
# step closes the invoice, sees the scheduled payment become the Pix's candidate, and reopens it, so
# the mock leaves the step as it found it. The only writes are the close and the reopen POSTs.
pix_candidates() {
  "${CLI[@]}" entries import list -a 208 --since "$IMPORT_SINCE" --json </dev/null \
    | bun -e 'const d = JSON.parse(await Bun.stdin.text()); console.log(JSON.stringify(d.transactions.map((r) => [r.candidates.map((c) => c.id), r.entry])))'
}
invoice_close_roundtrip() {
  local log="$MDCLI_MOCK_LOG"
  local before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  local out
  out=$(pix_candidates) || { echo "import list failed before the close"; return 1; }
  [ "$out" = '[[[],null]]' ] || { echo "the open invoice's payment must not be a candidate: $out"; return 1; }
  out=$("${CLI[@]}" cards invoice close -a 207 --dry-run </dev/null 2>&1) || { echo "close --dry-run: $out"; return 1; }
  grep -Fq 'Dry run, nothing written: Close the invoice of Cartão Teste Pagamento (207) due 2026-03-16' <<<"$out" \
    || { echo "expected the close plan in: $out"; return 1; }
  [ -z "$(tail -n +"$((before + 1))" "$log" | grep -Ev '"method":"GET"')" ] || { echo "close --dry-run wrote"; return 1; }
  out=$("${CLI[@]}" cards invoice close -a 207 --dangerously-skip-confirmation </dev/null 2>&1) || { echo "close: $out"; return 1; }
  out=$(pix_candidates) || { echo "import list failed after the close"; return 1; }
  [ "$out" = '[[[7001],7001]]' ] || { echo "the closed invoice's payment must be the Pix's candidate: $out"; return 1; }
  out=$("${CLI[@]}" cards invoice reopen -a 207 --dangerously-skip-confirmation </dev/null 2>&1) || { echo "reopen: $out"; return 1; }
  out=$(pix_candidates) || { echo "import list failed after the reopen"; return 1; }
  [ "$out" = '[[[],null]]' ] || { echo "the reopened invoice's payment must not be a candidate: $out"; return 1; }
  local writes
  writes=$(tail -n +"$((before + 1))" "$log" | grep -Ev '"method":"GET"' | grep -Fxv '{"method":"POST","path":"/api/v1/smartmatch/ai"}')
  [ "$writes" = $'{"method":"POST","path":"/api/v1/cartoes/207/pagar"}\n{"method":"POST","path":"/api/v1/cartoes/207/reabrir"}' ] \
    || { echo "expected exactly the close and the reopen: $writes"; return 1; }
}
step "cli cards invoice close/reopen e candidato do Pix (mock)" invoice_close_roundtrip
# Issue #454: with the invoice open, the same Pix is imported as the card's payment. The mock's importar
# refuses a transfer body the web would not send (mock-import-commit.ts). An incoming one writes nothing.
import_invoice_payment() {
  local plan="$SANDBOX/payment-plan.json" out
  local log="$MDCLI_MOCK_LOG"
  local before
  before=$(wc -l <"$log")
  echo '{"transactions":[{"id":"ffffffff","action":"import","value":300,"category":"31","transferAccount":207}]}' >"$plan"
  if out=$("${CLI[@]}" entries import run -a 208 --since "$IMPORT_SINCE" --plan "$plan" --yes </dev/null 2>&1); then
    echo "expected money in from a card to be refused: $out"; return 1
  fi
  grep -Fq 'only writes an invoice payment' <<<"$out" || { echo "expected the card refusal in: $out"; return 1; }
  reads_and_ai_only "$(tail -n +"$((before + 1))" "$log")" "entries import run from a card" || return 1
  echo '{"transactions":[{"id":"ffffffff","action":"import","category":"31","transferAccount":207}]}' >"$plan"
  out=$("${CLI[@]}" entries import run -a 208 --since "$IMPORT_SINCE" --plan "$plan" --yes </dev/null 2>&1) \
    || { echo "import of the invoice payment: $out"; return 1; }
  grep -Fq 'Pagamento de cartão -> 207' <<<"$out" || { echo "expected the payment in: $out"; return 1; }
  tail -n +"$((before + 1))" "$log" | grep -Fq '"path":"/api/v1/lancamentos/importar"' || { echo "nothing was imported"; return 1; }
}
step "cli entries import run pagamento de fatura (mock)" import_invoice_payment
step "cli cards invoice ainda lê a fatura (mock)" expect_ok 'Cartão Teste Pagamento - 2026-03-16 \(2 entries\)' cards invoice -a 207
# Card create: dataCompetencia=purchase, dataPrevista=invoice due, not reconciled.
step "cli entries create cartão (mock)"      expect_ok 'ID: 91[0-9]{2}' entries create -a 202 -d Voo -v 10 -c 10 -D 2026-01-05
step "cli entries create cartão --json (mock)" expect_json 'd.id === 9102 && d.occurrenceId === "1234567A2026-01-05" && d.dataCompetencia === "2026-01-05" && d.dataPrevista === "2026-01-16" && d.conciliado === false && d.status === "confirmado"' entries create -a 202 -d Voo -v 10 -c 10 -D 2026-01-05 --json
# Real use 2026-10-16: the POST answers an occurrence ID for card purchases
# (the CLI swaps in the entry ID from the invoice) and the statement list
# leaves card purchases out (the CLI reads them from the invoices).
# Seeded invoice has Mercado + Pagamento (tipo p); create adds two Voo purchases.
step "cli entries list cartão (mock)" expect_json 'd.length === 4 && d.every((e) => e.accountId === 202 && e.date === "2026-01-16") && d.filter((e) => e.description === "Voo" && e.competenceDate === "2026-01-05").length === 2 && d.some((e) => e.description === "Pagamento cartão")' entries list -a 202 -f 2026-01-01 -t 2026-01-31 --json
step "cli entries list cartão -k (mock)" expect_json 'd.length === 1 && d[0].id === 1' entries list -a 202 -f 2026-01-01 -t 2026-01-31 -k merc --json
# Pagamento (tipo p, +100) must not become Income; bill purchases stay as expenses.
step "cli entries summary cartão sem pagamento (mock)" expect_json 'd.skippedPayments === 1 && d.total.income === 0 && d.total.expenses < 0' entries summary -a 202 -f 2026-01-01 -t 2026-01-31 --json
step "cli entries update lançamento de cartão (mock)" expect_json 'd.id === 9102 && d.descricao === "Voo editado"' entries update 9102 -d "Voo editado" --json
step "cli entries update id de ocorrência (mock)" expect_fail 'series occurrence ID, not an entry ID' entries update 1234567A2026-01-05 -d X
# Create shapes deduced from the web bundle (real use 2026-10-16): transfer
# naming contaOrigem/contaDestino, parcelada series with parcelas, scheduled.
step "cli entries create transferência --json (mock)" expect_json 'd.conta === 201 && d.contaT === 204 && d.valor === -500 && d.valorT === 500 && d.status === "conciliado"' entries create -a 201 -T transfer --to-account 204 -d Reserva -v 500 -D 2026-01-05 --json
step "cli entries create pagamento de fatura --dry-run (mock)" expect_json 'd.contaOrigem === 201 && d.contaDestino === 205 && d.categoria === 31 && d.dataPrevistaDestino === "2026-12-16" && d.dataCompetencia === "2026-11-10"' entries create -a 201 -T transfer --to-account 205 -d Fatura -v 500 -D 2026-11-10 --dry-run
step "cli entries create pagamento de fatura (mock)" expect_json 'd.conta === 201 && d.contaT === 205' entries create -a 201 -T transfer --to-account 205 -d Fatura -v 500 -D 2026-11-10 --json
step "cli entries create transferência saindo de cartão (mock)" expect_fail 'Transfers out of a credit card' entries create -a 205 -T transfer --to-account 201 -d Fatura -v 500
step "cli entries create transferência sem destino (mock)" expect_fail 'needs a destination account' entries create -a 201 -T transfer -d Reserva -v 500
step "cli entries create parcelada --json (mock)" expect_json 'd.parcela === "1/3" && d.valor === -33.34' entries create -a 201 -d Geladeira -v 100 -c 10 -i 3 -D 2026-01-31 --json
step "cli entries create parcelada texto (mock)" expect_ok 'Installments: 1x .*33,34 \+ 2x .*33,33 \(monthly, every 1\)' entries create -a 201 -d Geladeira -v 100 -c 10 -i 3 -D 2026-01-31
step "cli entries create fixa --frequency + --times (mock)" expect_ok 'Recurrence: monthly, every 2, 6 times' entries create -a 201 -d Academia -v 90 -c 10 -r monthly --frequency 2 --times 6
step "cli entries create agendado --json (mock)" expect_json 'd.status === "agendado" && d.dataEfetiva === null && d.valorEfetivo === null' entries create -a 201 -d IPVA -v 800 -c 10 -p -D 2031-11-05 --json
# Real use 2026-10-19: -p is Confirmado off (no effective date or value); the
# API calls that pendente up to today and agendado after it (md.js). The old
# confirmed-not-reconciled state is --confirmed; --scheduled is an alias of -p.
step "cli entries create -p hoje = pendente (mock)" expect_json 'd.status === "pendente" && d.conciliado === false && d.dataEfetiva === null && d.valorEfetivo === null' entries create -a 201 -d Farmácia -v 42.9 -c 10 -p --json
step "cli entries create -p hoje texto (mock)" expect_ok 'Status: Pending' entries create -a 201 -d Farmácia -v 42.9 -c 10 -p
step "cli entries create --scheduled = -p (mock)" expect_json 'd.status === "pendente" && d.dataEfetiva === null' entries create -a 201 -d Farmácia -v 42.9 -c 10 --scheduled --json
step "cli entries create --confirmed (mock)" expect_json 'd.status === "confirmado" && d.conciliado === false && d.dataEfetiva === "2026-01-05" && d.valorEfetivo === -30' entries create -a 201 -d Feira -v 30 -c 10 --confirmed -D 2026-01-05 --json
step "cli entries create -p --confirmed recusado (mock)" expect_fail 'either --pending or --confirmed' entries create -a 201 -d Feira -v 30 -c 10 -p --confirmed
step "cli entries create cartão -p não concilia (mock)" expect_json 'd.conciliado === false && d.status === "confirmado" && d.dataEfetiva === null && typeof d.occurrenceId === "string"' entries create -a 202 -d Hotel -v 99 -c 10 -D 2026-01-06 -p --json
# Inactive categories (Real use 2026-10-16): a shared name picks the active
# one; an explicit ID (or a name with no active match) is refused.
step "cli entries create categoria ativa por nome (mock)" expect_json 'd.categoria === 42' entries create -a 201 -d Aluguel -v 10 -c moradia -D 2026-01-05 --json
step "cli entries create categoria inativa (mock)" expect_fail 'The category "Moradia" \(41\) is inactive' entries create -a 201 -d Aluguel -v 10 -c 41 -D 2026-01-05
step "cli entries update categoria inativa (mock)" expect_fail 'is inactive' entries update 70 -c 41
# Categories (#170): --move-to refuses an inactive destination and an
# ambiguous name, before any DELETE (the active+inactive pair is covered by tests).
step "cli categories delete --move-to inativa (mock)" expect_fail 'The category "Moradia" \(41\) is inactive' categories delete 11 --move-to 41 --dangerously-skip-confirmation
step "cli categories delete --move-to nome ambíguo (mock)" expect_fail 'belongs to more than one category' categories delete 11 --move-to casa --dangerously-skip-confirmation
# Real use 2026-10-27: the web app only lists categories of the entry's type
# (md.js filterCats) and signs the value from the type (Tt); a mismatch is
# refused before the API, and the chosen type sets the sign and estorno.
step "cli entries create tipo e categoria divergentes (mock)" expect_fail 'is an expense, but the entry type is income' entries create -a 201 -d X -v 1700 -c 10 -T income
step "cli entries update tipo e categoria divergentes (mock)" expect_fail 'is an expense, but the entry type is income' entries update 70 -T income
step "cli entries update estorno: tipo manda no sinal e no estorno (mock)" expect_json 'd.tipo === "r" && d.valor === 1700 && d.valorEfetivo === 1700 && d.estorno === false' entries update 71 -T income -c 20 -v 1700 --json
step "cli entries update -p volta a pendente (mock)" expect_json 'd.status === "pendente" && d.conciliado === false && d.dataEfetiva === null' entries update 70 -p --json
step "cli entries update -p texto (mock)" expect_ok 'Status: Pending' entries update 70 -p
step "cli entries update --unreconcile (mock)" expect_json 'd.status === "confirmado" && d.conciliado === false && d.dataEfetiva === "2026-01-14"' entries update 70 --unreconcile --json
step "cli entries update --unreconcile não conciliado (mock)" expect_fail 'Entry 80 is not reconciled' entries update 80 --unreconcile
step "cli entries update parcela (mock)"     expect_ok 'Entry updated' entries update 60 -d "Notebook (2/6)"
step "cli entries update parcela --json (mock)" expect_json 'd.id === 60 && d.descricao === "Notebook (2/6)"' entries update 60 -d "Notebook (2/6)" --json
step "cli entries update transferência (mock)" expect_ok 'Entry updated' entries update 50 -d "Poupança mensal" -v 1200
step "cli entries update transferência --json (mock)" expect_json 'd.id === 50 && d.descricao === "Poupança mensal" && d.dataEfetiva === "2026-01-15"' entries update 50 -d "Poupança mensal" -v 1200 --json
# Recurring series (#65): a scheduled occurrence stays scheduled, --scope maps
# to todos (the mock keeps it in the series only with todos: true) and editing
# without --scope warns on stderr.
step "cli entries update agendado mantém status (mock)" expect_json 'd.status === "agendado" && d.agendaId === null && d.dataEfetiva === null && d.scope === "this"' entries update 80 -D 2027-01-25 --json
step "cli entries update agendado avisa no stderr (mock)" expect_ok 'only this occurrence will be changed' entries update 80 -D 2027-01-25
step "cli entries update --scope following (mock)" expect_json 'd.status === "agendado" && d.agendaId === 77 && d.parcela === "fixa" && d.scope === "following"' entries update 80 -D 2027-01-25 --scope following --json
step "cli entries update --scope following texto (mock)" expect_ok 'Status: Scheduled' entries update 80 -D 2027-01-25 --scope following
step "cli entries update --confirmed confirma (mock)" expect_json 'd.status === "confirmado" && d.conciliado === false' entries update 80 --confirmed --scope this --json
step "cli entries update --scope fora de série (mock)" expect_fail 'not part of a recurring series' entries update 70 -d X --scope following
# update --account (#123): the Assinatura Teste fixed series moves to another account from
# this occurrence on; into a card the invoice is picked from the entry's date;
# a transfer moves origin/destination and refuses cards, as entries create.
step "cli entries update --account série (mock)" expect_json 'd.conta === 204 && d.agendaId === 77 && d.parcela === "fixa" && d.scope === "following"' entries update 80 --account 204 --scope following --json
step "cli entries update --account texto (mock)" expect_ok 'Account: 204' entries update 80 --account 204 --scope following
# Into a card the invoice is the web form's (from proximoVencimento, closing
# fechamento days before) and the plastic is the new card's holder, or null.
step "cli entries update --account cartão (mock)" expect_json 'd.conta === 205 && d.dataCompetencia === "2026-11-10" && d.dataPrevista === "2026-12-16" && d.dataEfetiva === null && d.plastico === 62' entries update 70 --account 205 -D 2026-11-10 --json
step "cli entries update echoes dataEfetiva (mock)" expect_json 'd.dataEfetiva === "2026-01-14" && d.dataPrevista === "2026-01-12"' entries update 70 -d "Café quente" --json
step "cli entries update --account cartão data passada (mock)" expect_json 'd.conta === 205 && d.dataCompetencia === "2026-01-14" && d.dataPrevista === "2026-11-16"' entries update 70 --account 205 --json
step "cli entries update --account cartão sem plástico (mock)" expect_json 'd.conta === 202 && d.plastico === null' entries update 70 --account 202 --json
step "cli entries update --account inexistente (mock)" expect_fail 'No account matches "Inexistente"' entries update 70 --account Inexistente
step "cli entries update --to-account fora de transferência (mock)" expect_fail 'to-account only applies to transfers' entries update 70 --to-account 204
step "cli entries update transferência --account/--to-account (mock)" expect_json 'd.conta === 204 && d.contaT === 201' entries update 52 --account 204 --to-account 201 --json
step "cli entries update transferência mesma conta (mock)" expect_fail 'origin and destination would both be account 204' entries update 52 --account 204
step "cli entries update transferência com cartão (mock)" expect_fail 'does not change the accounts of a transfer to or from a credit card' entries update 50 --to-account 204
# entries list: the API refuses end dates past 2031-12-31 (#65), so the CLI
# checks first; under --json any error is {"error": ...} on stderr, exit 1.
step "cli entries list --json (mock)" expect_json 'Array.isArray(d) && d.some((e) => e.id === 70 && e.description === "Café")' entries list -a 201 -f 2026-01-01 -t 2026-01-31 --json
step "cli entries list --no-invoices (mock)" expect_ok 'Entries' entries list -a 201 -f 2026-01-01 -t 2026-01-31 --no-invoices
step "cli entries list total com sinal (mock)" expect_ok 'Total:' entries list -a 201 -f 2026-01-01 -t 2026-01-31
# Real use 2026-10-16: --repetition -> tipoRepeticao (1 single, 2 installment,
# 4 fixed), the extra list fields and entries show.
step "cli entries list --repetition (mock)" expect_json 'd.length === 1 && d[0].id === 60 && d[0].repetition === "installment" && d[0].tagIds[0] === 501 && d[0].documentNumber === "NF-1"' entries list -a 201 -f 2026-01-01 -t 2026-01-31 --repetition installment --json
step "cli entries list --csv campos extras (mock)" expect_ok 'transfer_account,tags,notes,document_number' entries list -a 201 -f 2026-01-01 -t 2026-01-31 --csv
step "cli entries list --csv nomes de tag (mock)" expect_ok ',Trabalho,parcelado,NF-1' entries list -a 201 -f 2026-01-01 -t 2026-01-31 --csv
step "cli entries summary --repetition (mock)" expect_json 'd.total.count === 1 && d.skippedTransfers === 1' entries summary -a 201 -f 2026-01-01 -t 2026-01-31 -R single --json
# #283: --regime sends the web reports' regime (ca/co); the mock dates a co entry by dataCompetencia.
# Seed 73 is paid 2026-04-05 for work on 2026-03-28: cash puts it in April, accrual in March.
step "cli entries summary --regime cash (mock)" expect_json 'd.regime === "cash" && d.rows.map((r) => r.key + ":" + r.count).join() === "2026-03:1,2026-04:1"' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --by month --regime cash --json
step "cli entries summary --regime accrual (mock)" expect_json 'd.regime === "accrual" && d.rows.map((r) => r.key + ":" + r.count).join() === "2026-03:2" && d.total.expenses === -100' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --by month --regime accrual --json
step "cli entries summary sem --regime (mock)" expect_json 'd.regime === null && d.total.count === 2' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --json
step "cli entries summary --regime --csv (mock)" expect_ok '^month,entries,income,expenses,net' entries summary -a 204 -f 2026-03-01 -t 2026-03-31 --by month --regime accrual --csv
step "cli entries summary --regime inválido (mock)" expect_fail 'Invalid regime "x"' entries summary -a 204 --regime x
# #531: a parent category sums its subcategories; own is its own value and the total counts each entry once.
step "cli entries summary categoria pai soma subcategorias (mock)" expect_json 'd.rows.map((r) => [r.key, r.parent, r.net, r.own.net].join(":")).join() === "10::-100:-80,11:10:-20:-20" && d.total.count === 2 && d.total.net === -100' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --by category --json
step "cli entries summary --by category --csv (mock)" expect_ok '^Alimentação/Mercado,1,0,-20,-20,1,0,-20,-20,Alimentação' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --csv
# #543: the web's Evolução por Categoria. Seeds 73 (category 10) and 74 (its subcategory 11) are both of March in accrual;
# cards 206 and 207 have purchases made the month before their invoice is due. Average = total / months of the period.
step "cli entries summary --by category-month (mock)" expect_json 'd.regime === "cash" && d.months.join() === "2026-03,2026-04,2026-05" && d.expenses.rows.map((r) => [r.key, r.parent, Object.values(r.months).join("/"), r.average, r.total, r.own.total].join(":")).join() === "10::-20/-80/0:-33.33:-100:-80,11:10:-20/0/0:-6.67:-20:-20" && d.expenses.total.total === -100 && d.income.rows.length === 0' entries summary -a 204 -f 2026-03-01 -t 2026-05-31 --by category-month --json
step "cli entries summary --by category-month --regime accrual (mock)" expect_json 'd.regime === "accrual" && Object.values(d.expenses.total.months).join() === "-100,0,0"' entries summary -a 204 -f 2026-03-01 -t 2026-05-31 --by category-month --regime accrual --json
step "cli entries summary --by category-month cartão em caixa (mock)" expect_json 'Object.values(d.expenses.total.months).join() === "0,-65,-345"' entries summary -a 206,207 -f 2026-01-01 -t 2026-03-31 --by category-month --json
step "cli entries summary --by category-month cartão em competência (mock)" expect_json 'Object.values(d.expenses.total.months).join() === "-20,-90,-300"' entries summary -a 206,207 -f 2026-01-01 -t 2026-03-31 --by category-month --regime accrual --json
step "cli entries summary --by category-month --csv (mock)" expect_ok '^expense,11,Alimentação/Mercado,10,Alimentação,-20,0,-10,-20,-20,0,-10,-20' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --by category-month --csv
step "cli entries summary --by category-month tabela pt-BR (mock)" expect_ok_ptbr 'Média = Total ÷ 2 meses' entries summary -a 204 -f 2026-03-01 -t 2026-04-30 --by category-month
step "cli entries summary --by category-month --include-transfers (mock)" expect_fail 'does not apply to --by category-month' entries summary --by category-month --include-transfers
# #407: the mock's session has the accrual view on, so the budget sends regime co on both of its reads.
budget_accrual() {
  local log="$MDCLI_MOCK_LOG" before=0
  [ -f "$log" ] && before=$(wc -l <"$log")
  expect_json 'd.regime === "accrual"' budget --month 2026-11 --regime accrual --json || return 1
  local fresh; fresh=$(tail -n +"$((before + 1))" "$log")
  [ "$(grep -Ec '"path":"/api/v2/lancamentos/metasorcamento","query":"[^"]*regime=co' <<<"$fresh")" = 2 ] \
    || { echo "expected two budget reads with regime=co: $fresh"; return 1; }
}
step "cli budget --regime accrual (mock)" budget_accrual
# #407: a session state the API cannot give (here a 404 under a wrong base path) is reported as that
# HTTP error, in summary and budget, never as the accrual view being off.
session_unreadable() { MDCLI_API_URL="${MDCLI_API_URL%/api}/off-api" "$@"; }
step "cli entries summary --regime accrual sessão ilegível (mock)" session_unreadable expect_fail 'GET /v1/frontend/sessao\?uid=verify-uid\): 404' entries summary -a 204 --regime accrual
step "cli budget --regime accrual sessão ilegível --json (mock)" session_unreadable expect_json_error 'GET /v1/frontend/sessao\?uid=verify-uid\): 404' budget --month 2026-11 --regime accrual --json
# #532: the balance starts from the accounts' real one and carries the scheduled entries (-45 of the seeded
# series) and the projected invoice (-180) once; the pending -60 of December counts only with --pending.
step "cli cashflow --by month (mock)" expect_json 'd.by === "month" && d.rows.map((r) => r.net).join() === "0,-225,500" && d.rows.every((r, i) => Math.abs(r.balance - r.net - (i ? d.rows[i - 1].balance : d.openingBalance)) < 0.005) && d.closingBalance === d.rows[2].balance' cashflow --from 2026-12-01 --to 2027-02-28 --json
cashflow_opening() {
  local balance; balance=$("${CLI[@]}" accounts list --at 2026-11-30 --json </dev/null | bun -e 'const d = JSON.parse(await Bun.stdin.text()); console.log(d.reduce((sum, a) => sum + (a.balance ?? 0), 0));') || return 1
  expect_json "d.openingBalance !== 0 && d.openingBalance === $balance" cashflow --from 2026-12-01 --to 2027-02-28 --json
}
step "cli cashflow parte do saldo de accounts list (mock)" cashflow_opening
step "cli cashflow --pending (mock)" expect_json 'd.pending === true && d.rows.map((r) => r.net).join() === "-60,-225,500"' cashflow --from 2026-12-01 --to 2027-02-28 --pending --json
step "cli cashflow tabela pt-BR (mock)" expect_ok_ptbr 'Saldo anterior' cashflow --month 2027-01
step "cli cashflow --by inválido (mock)" expect_fail 'Invalid --by "week"' cashflow --by week
step "cli entries show (mock)" expect_ok 'Repetition: Installment \(2/6\)' entries show 60
step "cli entries show --json (mock)" expect_json 'd.id === 60 && d.notes === "parcelado" && d.seriesId === 99 && d.competenceDate === "2026-01-10"' entries show 60 --json
step "cli entries show 60 --raw (mock)" expect_json 'd.dataEfetiva === "2026-01-10" && Object.hasOwn(d, "transferencia") === false' entries show 60 --raw
step "cli entries show --raw (mock)" expect_json 'd.agendaId === 77 && d.parcela === "fixa" && Object.hasOwn(d, "dataEfetiva") === false' entries show 80 --raw
step "cli entries show inexistente (mock)" expect_fail 'GET /v1/lancamentos/9999\): 404' entries show 9999
step "cli entries list --to > 2031 (mock)" expect_fail 'is past 2031-12-31' entries list -a 201 -f 2026-11-01 -t 2035-12-31
step "cli entries list --to > 2031 --json (mock)" expect_json_error 'is past 2031-12-31' entries list -a 201 -f 2026-11-01 -t 2035-12-31 --json
step "cli erro da API em --json (mock)" expect_json_error 'GET /v1/lancamentos/9999\): 404' entries delete 9999 --dangerously-skip-confirmation --json
# Maintenance 2026-10-19: Number("") is 0, so -v "" created an R$ 0 entry and
# delete "" reached the API with id 0. Strict parsing refuses both.
step "cli entries create -v vazio recusado (mock)" expect_fail 'Invalid value ""' entries create -a 201 -d X -v "" -c 10
step "cli entries create -v 1e3 recusado (mock)" expect_fail 'Invalid value "1e3"' entries create -a 201 -d X -v 1e3 -c 10
step "cli entries create -v 1,50 (mock)" expect_json 'd.valor === -1.5' entries create -a 201 -d Pão -v 1,50 -c 10 -D 2026-01-05 --json
step "cli entries delete id vazio recusado (mock)" expect_fail 'Invalid entry ID' entries delete "" --dangerously-skip-confirmation
step "cli accounts delete 0x10 recusado (mock)" expect_fail 'Invalid account ID' accounts delete 0x10 --dangerously-skip-confirmation
# Maintenance 2026-10-19: money is signed everywhere (create/update/delete
# showed expenses without the minus) and tag resolution is shared.
step "cli entries create valor com sinal (mock)" expect_ok 'Value: -R\$.*30,00' entries create -a 201 -d Feira -v 30 -c 10 -D 2026-01-05
step "cli entries create tag inexistente (mock)" expect_fail 'No tag matches "nope"' entries create -a 201 -d Feira -v 30 -c 10 -g nope
step "cli entries delete (mock)"             expect_ok 'Entry 70 deleted' entries delete 70 --dangerously-skip-confirmation
step "cli entries delete --json (mock)"      expect_json 'd.deleted === true && d.id === 70' entries delete 70 --dangerously-skip-confirmation --json
step "cli entries delete inexistente (mock)" expect_fail 'GET /v1/lancamentos/9999\): 404' entries delete 9999 --dangerously-skip-confirmation
# Delete with scope (#65): ?todos=true|false only for a series occurrence;
# the mock answers 400 to any other todos.
step "cli entries delete --scope following (mock)" expect_json 'd.deleted === true && d.id === 80 && d.scope === "following"' entries delete 80 --scope following --dangerously-skip-confirmation --json
step "cli budget set --dry-run (mock)" expect_ok 'Would set the goal of "Outros"' budget set --category 40 --value -50 --month 2026-11 --dry-run
step "cli budget set (mock)" expect_json 'd.saved === true && d.categoryId === 40 && d.meta === -50 && d.months[0] === "2026-11"' budget set --category 40 --value -50 --month 2026-11 --dangerously-skip-confirmation --json
step "cli budget read after set (mock)" expect_json 'd.budgets.expense.categories.some((c) => c.category.id === 40 && c.figures.goal === -50)' budget --month 2026-11 --json
step "cli budget set pai abaixo das filhas (mock)" expect_fail 'Alimentação' budget set --category 10 --value -10 --month 2026-11 --dangerously-skip-confirmation
step "cli budget remove (mock)" expect_json 'd.saved === true && d.meta === 0 && d.categoryId === 40' budget remove --category 40 --month 2026-11 --dangerously-skip-confirmation --json
step "cli budget read after remove (mock)" expect_json 'd.budgets.expense.categories.every((c) => c.category.id !== 40)' budget --month 2026-11 --json
step "cli entries delete série sem --scope avisa (mock)" expect_ok 'only this occurrence will be deleted' entries delete 80 --dangerously-skip-confirmation
step "cli entries delete --scope fora de série (mock)" expect_fail 'not part of a recurring series' entries delete 70 --scope following --dangerously-skip-confirmation

# Self-update of a global install, fully offline: a fake global layout like the
# one `bun install -g github:fm1randa/mdcli` creates, the mock answering the
# GitHub "latest release" endpoint (v2099.1.1) and a recorder in place of `bun`.
GLOBAL="$SANDBOX/bun/install/global"
GCLI="$GLOBAL/node_modules/mdcli/bin/cli.ts"
mkdir -p "$GLOBAL/node_modules/mdcli"
cp -r bin src package.json "$GLOBAL/node_modules/mdcli/"
ln -s "$PWD/node_modules" "$GLOBAL/node_modules/mdcli/node_modules"
echo '"mdcli": ["mdcli@github:fm1randa/mdcli#v2026.10.13", {}, "fm1randa-mdcli-abc1234", "sha512-x"],' >"$GLOBAL/bun.lock"
printf '#!/bin/sh\necho "$@" >> "%s"\n' "$SANDBOX/update-args" >"$SANDBOX/fake-bun"; chmod +x "$SANDBOX/fake-bun"
RELEASE_URL() { echo "http://127.0.0.1:$(head -1 "$PORT_FILE")/github/repos/fm1randa/mdcli/releases/latest"; }
gcli() { env -u CI MDCLI_UPDATE_CHECK_URL="$(RELEASE_URL)" MDCLI_UPDATE_BUN="$SANDBOX/fake-bun" "$@"; }
set_global_version() { V="$1" F="$GLOBAL/node_modules/mdcli/package.json" bun -e 'const f=process.env.F; const p=await Bun.file(f).json(); p.version=process.env.V; await Bun.write(f, JSON.stringify(p))'; }
reset_update() { rm -f "$SANDBOX/update-check.json" "$SANDBOX/update-args"; set_global_version "$PKG_VERSION"; }
self_update() {
  reset_update
  local out
  out=$(gcli bun "$GCLI" accounts list --json 2>"$SANDBOX/update-err" </dev/null) || return 1
  OUT="$out" bun -e 'JSON.parse(process.env.OUT)' || { echo "stdout não é JSON: $out"; return 1; }
  [ ! -s "$SANDBOX/update-err" ] || { echo "stderr inesperado: $(cat "$SANDBOX/update-err")"; return 1; }
  # The background child installs the tag over the current package and never
  # runs `remove -g` first, so the binary is never missing (#341).
  for _ in $(seq 50); do [ "$(sed -n '1p' "$SANDBOX/update-args" 2>/dev/null)" = 'install -g github:fm1randa/mdcli#v2099.1.1' ] && break; sleep 0.1; done
  [ "$(cat "$SANDBOX/update-args" 2>/dev/null)" = 'install -g github:fm1randa/mdcli#v2099.1.1' ] \
    || { echo "update-args: $(cat "$SANDBOX/update-args" 2>/dev/null)"; return 1; }
  # Within 24h of that check the next run must not check again.
  rm -f "$SANDBOX/update-args"
  gcli bun "$GCLI" --version >/dev/null 2>&1 </dev/null
  sleep 0.3; [ ! -e "$SANDBOX/update-args" ] || { echo "verificou de novo antes de 24h"; return 1; }
}
update_notice() {
  # The background install replaced the package: the next run says so once, on stderr.
  set_global_version 2099.1.1
  local out err
  out=$(gcli bun "$GCLI" --version 2>"$SANDBOX/update-err" </dev/null) || return 1
  [ "$out" = "2099.1.1" ] || { echo "stdout: $out"; return 1; }
  err=$(cat "$SANDBOX/update-err")
  [ "$err" = "mdcli atualizado de $PKG_VERSION para 2099.1.1" ] || { echo "stderr: $err"; return 1; }
  err=$(gcli bun "$GCLI" --version 2>&1 >/dev/null </dev/null)
  [ -z "$err" ] || { echo "aviso repetido: $err"; return 1; }
}
opt_out() { # opt_out env|config
  reset_update
  local err
  if [ "$1" = env ]; then
    err=$(MDCLI_NO_AUTO_UPDATE=1 gcli bun "$GCLI" --version 2>&1 >/dev/null </dev/null)
  else
    echo '{"autoUpdate": false}' >"$SANDBOX/mdcli.config.json"
    err=$(gcli bun "$GCLI" --version 2>&1 >/dev/null </dev/null)
    rm -f "$SANDBOX/mdcli.config.json"
  fi
  sleep 0.3; [ -z "$err" ] && [ ! -e "$SANDBOX/update-args" ] || { echo "opt-out ignorado: $err"; return 1; }
}
manual_update() {
  reset_update
  local out
  out=$(gcli bun "$GCLI" update 2>&1 </dev/null) || { echo "saída: $out"; return 1; }
  grep -q "mdcli atualizado de $PKG_VERSION para 2099.1.1" <<<"$out" || { echo "saída: $out"; return 1; }
  grep -qx 'install -g github:fm1randa/mdcli#v2099.1.1' "$SANDBOX/update-args" \
    || { echo "install: $(cat "$SANDBOX/update-args" 2>/dev/null)"; return 1; }
}
step "cli auto-update (instalação global, mock)" self_update
step "cli aviso de atualização no stderr" update_notice
step "cli auto-update desligado (MDCLI_NO_AUTO_UPDATE=1)" opt_out env
step "cli auto-update desligado (config autoUpdate=false)" opt_out config
step "cli update manual (mock)" manual_update
step "cli update fora de instalação global" expect_fail 'mdcli is not installed globally' update

wait_steps

# Chrome runs alone, after the batch, as it did at the end of `bun run test`.
step "test browser" bun run test:browser

# The guard reads every versioned file (about 2.3 MB). Inside the parallel batch
# above it took 6-10 s and blew Bun's 5 s default timeout in review rounds; run
# it alone here instead (#218).
step "private terms" bun scripts/private-terms-cli.ts

# Mutates the src/ and eslint-rules/ lines the branch changes and fails when no
# test notices (#493). Alone and last: it runs the tests that reach them, up to
# its own time budget, without the mock and the config the CLI steps exported.
mutants() {
  local base
  base=$(gate_base) || return 1
  if [ -z "$base" ]; then echo "sem origin/main nem main: teste de mutação ignorado"; return 0; fi
  env -u MDCLI_CONFIG_DIR -u MDCLI_API_URL -u MDCLI_MOCK_LOG bun scripts/mutants.ts --base "$base"
}
step "mutants" mutants

echo
printf '⏱ total: %ss\n' "$(fmt_s $(( $(now_ms) - RUN_START_MS )))"
if [ ${#FAILED[@]} -gt 0 ]; then
  echo "VERIFICAÇÃO FALHOU: ${FAILED[*]}"; exit 1
fi
echo "VERIFICAÇÃO OK"
