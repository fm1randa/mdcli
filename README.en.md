<!-- traduzido de README.md @ dcba4be (base: dcba4be930f2a7cc60fa7656e25aa100b8e671b6; readme-blob: c428ea4c7d5c1cb020071b5f38c092f1009ebfbd); ao atualizar o README.md, sincronize este arquivo e atualize o SHA e o readme-blob (git hash-object README.md) -->
[Português (Brasil)](README.md) · **English**

> The Portuguese [README.md](README.md) is the reference version; this English translation may lag behind it.

# mdcli

Unofficial CLI client for [Meu Dinheiro](https://meudinheiroweb.com.br) - a Brazilian personal finance app.

### Language

The default language is **pt-BR** (Brazilian Portuguese). To use English, pass `--lang en` or set `MDCLI_LANG=en`. The `MDCLI_LANG` variable accepts `pt`, `pt-BR`, `pt_BR`, `en`, and `en-US` (case-insensitive). `--lang` takes precedence over the environment variable. Invalid values produce a clear error with the list of accepted values.

## Installation

> Requires [Bun](https://bun.sh). mdcli runs TypeScript directly and relies on Bun-only APIs, so it does not run under plain Node.js.

### Global

```bash
bun install -g github:fm1randa/mdcli
```

#### Automatic updates

A global install keeps itself on the latest **release** (a `vYYYY.M.D` tag with a GitHub Release). Commits merged to `main` without a release are not installed.

At most once every 24 hours, mdcli asks GitHub for the latest release (`api.github.com/repos/fm1randa/mdcli/releases/latest`, 1.5 s timeout, no token) and compares it with the installed version (the `package.json` of the install). If the release is newer, it installs the new one over the current one (`bun install -g github:fm1randa/mdcli#<tag>`) in a background process, without removing the previous one first, so the `mdcli` command does not disappear during the update; the new version is used from the next run on, which prints one line to stderr, e.g. `mdcli atualizado de 2026.10.13 para 2026.10.20`. stdout is never touched, so `--json` and `--csv` output stays clean.

The check is skipped when running from a source checkout, when `CI` is set, and when offline; a failed check or update never fails the command. The last check time is stored in `update-check.json` inside the config directory (`MDCLI_CONFIG_DIR`, default `~/.config/mdcli`).

To update right away (in the foreground, reporting the result; works even with automatic updates off):

```bash
mdcli update
```

If an update fails (with a message on `mdcli update`, or silently on the automatic update), the previous version stays installed. To retry, run `mdcli update`, or install a specific release with:

```bash
bun install -g github:fm1randa/mdcli#vYYYY.M.D
```

To turn automatic updates off, either set the environment variable:

```bash
export MDCLI_NO_AUTO_UPDATE=1
```

or add `"autoUpdate": false` to `~/.config/mdcli/mdcli.config.json`.

### From Source

```bash
gh repo clone fm1randa/mdcli
cd mdcli
bun install
bun dev --help
```

### Optional: 1Password CLI

For automatic login when browser session extraction fails, install the [1Password CLI](https://developer.1password.com/docs/cli/get-started/):

```bash
# macOS
brew install 1password-cli

# Linux
# See https://developer.1password.com/docs/cli/get-started/#install
```

Create a 1Password item with the following fields:
- `username` - your login email
- `password` - your password
- `otp` - one-time password (configured as TOTP)

### Optional: 2Captcha API Key

If the login page shows a reCAPTCHA challenge, you can configure a [2Captcha](https://2captcha.com/) API key to automatically solve it:

```bash
mdcli auth login --captcha-key <your-2captcha-api-key>
```

The API key is saved to config and reused for future logins.

## Authentication

The API authenticates each request with two headers, `Mdapikey` and `Mduid`, plus a bearer token when one is available. Every login method below ends up saving these values to `~/.config/mdcli/mdcli.config.json`.

### Default flow

```bash
mdcli auth login
```

Without flags, the CLI first tries the method that worked last time (a Chrome session on first run). If that fails and you're in an interactive terminal, it offers the other methods. Outside a terminal (scripts, CI) it exits with an error listing the explicit flags instead of waiting for input.

### Browser session

If you're already logged into Meu Dinheiro in a browser, the CLI can reuse that session:

```bash
mdcli auth login --session chrome
mdcli auth login --session edge
mdcli auth login --session firefox
```

On macOS, reading a browser profile requires **Full Disk Access** for the terminal app you run `mdcli` from (System Settings → Privacy & Security → Full Disk Access). Restart the terminal after enabling it.

### Manual entry

Copy the headers from your browser's DevTools: open the **Network** tab, pick any request to `/api/`, and look under **Request Headers**.

```bash
mdcli auth login --manual
```

You'll be asked for `Mdapikey`, `Mduid`, and the bearer token (the `Authorization` value without `Bearer `). This method doesn't automate a browser, so it works even where the others are blocked.

### 1Password

```bash
mdcli auth login --item "My Meu Dinheiro"
```

The item name is saved and reused on later logins. If you run `mdcli auth login` without `--item` and no item is saved yet, you'll be prompted for the name, with `MeuDinheiroWeb` as the default.

### Browser login

Opens Chrome or Edge (whichever is installed) so you can log in by hand:

```bash
mdcli auth login --browser
```

The login page is protected by Cloudflare, which may reject logins from an automated browser. If you see "Falha na verificação", use `--session` or `--manual` instead.

### Troubleshooting

```bash
mdcli auth doctor
```

Checks whether the Chrome, Edge, and Firefox profiles are present and readable, whether the 1Password CLI is installed, and whether you're currently authenticated.

When the API rejects the saved credentials, the CLI retries with the method you last logged in with. For manual and browser logins it asks you to run `mdcli auth login` again.

### Check Status

```bash
mdcli auth status
```

Shows your authentication status including the method used (Browser session, 1Password, etc.).

### Logout

```bash
# Remove the stored session
mdcli auth logout

# Also clear the saved 1Password item and 2Captcha key
mdcli auth logout --all
```

## Usage

### Identifying accounts, categories, and tags

`--account`, `--category`, and `--tag` accept three forms, tried in this order:

1. **Numeric ID** — e.g. `--account 201`.
2. **Alias** — a short name you've mapped to an ID via `mdcli accounts alias add`. Stored locally in `~/.config/mdcli/mdcli.config.json`.
3. **Exact name** — the entity's real name as shown by `mdcli accounts list`, matched case-insensitively.

Aliases win over names when both match the same string, so your shortcuts always take priority. All three forms are checked against the API's current list, with the same rule for accounts, categories, and tags:

- An ID or alias the list does not have is refused (`No account matches "999". See: mdcli accounts list`).
- A name that two or more active entities share is refused with their IDs, so you can pick one (`The name "Mercado" belongs to more than one tag (504, 505): use the ID.`). When only one of the namesakes is active, it wins.
- When writing (creating or updating an entry, `--parent`, `--move-to`, budget, import), an inactive entity is refused, like the web app, which only offers active ones. Filters (`entries list -a/-c/-g`, `--exclude-category`) accept it, since old entries keep it.

```bash
# Authenticate (extracts session from Chrome by default)
mdcli auth login

# Or use 1Password
mdcli auth login --item "My Meu Dinheiro"

# List the accounts with the web's balances: confirmed and projected on the last
# day of the current month, like the "Saldos de caixa" and "Saldos das contas"
# panels. The "Bank statement" column is the balance of the bank's last
# statement, which can be out of date. Cards, investment portfolios, inactive
# (not closed) accounts, accounts in a currency other than the one picked in the
# web and accounts restricted to the user have no balance.
mdcli accounts list --active

# Balances at the end of another day
mdcli accounts list --at 2026-10-16

# --json: balance (confirmed), projectedBalance, balanceDate, bankBalance and
# bankBalanceDate (last statement); balance is null without a web balance.
# Up to v2026.10.25-2, balance was the last statement's balance.
mdcli accounts list --json

# List the account types accepted by --type
mdcli accounts types

# Create an account (--type accepts the ID or the name from "accounts types")
mdcli accounts create --name "Conta Teste" --type "Conta Corrente" --bank teste --balance 0

# Fields of the web "Nova conta" form: initial balance date (default:
# yesterday, like the web), Credor/Devedor (a negative --balance is debtor too)
# and "Considerar saldo" (available, future or fixed; default: the type's,
# else available; not for cards)
mdcli accounts create --name "Empréstimo" --type "Conta Corrente" --balance 500 --debtor --balance-date 2026-10-01 --liquidity future

# --currency picks the currency by ID (default: the user's default currency, as
# in the web); also on update. Figures show the symbol of each account's currency
mdcli accounts create --name "Conta em outra moeda" --type "Conta Corrente" --currency <id>

# Update an account (only the fields you pass are changed)
mdcli accounts update 201 --name "Conta Teste PF"

# --balance keeps the current sign (like the web's Credor/Devedor), except a
# negative value, which is debtor; --debtor or --creditor alone only flip the
# sign of the initial balance
mdcli accounts update 201 --balance 123.45 --balance-date 2026-01-01
mdcli accounts update 201 --debtor

# Leave the account out of net worth, or include it again
mdcli accounts update 201 --hide-net-worth
mdcli accounts update 201 --show-net-worth

# Archive (deactivate) or reactivate an account; --close also closes it
mdcli accounts update 201 --inactive
mdcli accounts update 201 --inactive --close
mdcli accounts update 201 --active

# Delete an account (asks for confirmation)
mdcli accounts delete 201

# --dangerously-skip-confirmation skips the confirmation (for scripts); works on every delete
mdcli accounts delete 201 --dangerously-skip-confirmation

# With "Senha para exclusão de cadastros" on in the settings, deleting an account,
# category or tag asks for the Meu Dinheiro password instead of y/N, as the web does,
# and deletes only when the API accepts it; --dangerously-skip-confirmation does not
# skip the password. Without a terminal, the password is the first line of stdin
# (never an argument):
printf '%s\n' "$SENHA" | mdcli tags delete 501

# Create an alias for quick access
mdcli accounts alias add --id 201 --name principal

# List, change, or remove aliases (stored on this computer only)
mdcli accounts alias list
mdcli accounts alias update --id 201 --name carteira
mdcli accounts alias rm --name carteira

# Categories and tags have the same alias commands
mdcli categories alias add --id 12345 --name food
mdcli categories alias list --json
mdcli categories alias update --id 12345 --name comida
mdcli categories alias rm --id 12345
mdcli tags alias add --id 678 --name viagem
mdcli tags alias list
mdcli tags alias update --id 678 --name trip
mdcli tags alias rm --name trip

# Without --account, list and summary use every active account, cards included
# (the same set as `mdcli accounts list --active`). With --account, only those accounts.
mdcli entries summary
mdcli entries list --from 2026-11-01 --to 2026-11-30

# List entries using alias
mdcli entries list --account principal --from 2024-01-01 --to 2024-01-31

# List entries using the account's exact name (case-insensitive)
mdcli entries list --account "Conta Teste - Conta Corrente" --from 2024-01-01 --to 2024-01-31

# Meu Dinheiro loads entries up to 2031-12-31; a later --to is refused before
# any request. Errors go to stderr with exit code 1; under --json they are
# JSON too ({"error": "..."}), so stdout only ever holds the result.
mdcli entries list --account principal --from 2026-11-01 --to 2031-12-31 --json

# Without --account, when a card invoice fails, list and summary warn on stderr and
# show the rest: they exit 0 if any entry is left and 1 if none is.
# With --account, the invoice failure stops the command (stderr, exit code 1).
mdcli entries summary

# Export entries to CSV (all pages, with account, category, transfer-account and tag names,
# effective/competence dates, repetition, notes and document number;
# date is the planned date, the one --from/--to filter on)
mdcli entries list --account principal --from 2026-01-01 --to 2026-03-31 --csv > entries.csv

# A credit card's purchases, read from its invoices due in the range (the
# statement list leaves card purchases out); dated by the invoice due date,
# with the purchase date as competenceDate
mdcli entries list --account <cardId> --from 2026-10-01 --to 2026-12-31 --json

# Checking account without the card bill projection (type invoice, no ID) the
# API adds for each card it pays; also on summary
mdcli entries list --account principal --from 2026-11-01 --to 2026-11-30 --no-invoices

# Only installments and fixed series (the web app's Repetição filter);
# also on summary. Values: single, installment, fixed
mdcli entries list --account principal --repetition installment,fixed

# Filter by status (pending, confirmed, reconciled, scheduled) or search by keywords;
# also on summary
mdcli entries list --account principal --status pending
mdcli entries list --account principal --keywords "mercado"

# Every field of one entry; --json is the list shape, --raw the API answer.
# The text ID of a group (e.g. 4242GL2026-10-08), which entries list shows, is not accepted
# here, nor in update and delete: open the group in the web app
mdcli entries show 12345
mdcli entries show 12345 --raw

# A field the API sends in an unexpected format does not become a wrong write: the command
# stops before saving and names the field, what was expected and what came. In reads, a field
# that is only displayed shows as Unknown ("unknown" in --json and --csv), with a warning on
# stderr; one that filters, groups or goes into a sum stops the command, to avoid a wrong result.

# Income vs. expenses by category for the current month (transfers left out). As in the
# web, a parent category's total includes its subcategories, listed below it; the grand
# total counts each entry once. In --json, own is the category's own value (without the
# subcategories) and parent is the parent category's key; in --csv, the own_* and parent (name) columns
mdcli entries summary --account principal,conta
mdcli entries summary --account principal,conta --by category --json

# Month by month for a quarter, or per account; --json/--csv also work here
mdcli entries summary --account principal --from 2026-01-01 --to 2026-03-31 --by month
mdcli entries summary --account principal,conta --by account --include-transfers

# Leave out categories (and their subcategories), e.g. a card bill paid from
# checking that would double-count the purchases already on the card
mdcli entries summary --account principal,conta --exclude-category "Pagamento de cartão"

# Cash or accrual view, as in the web reports; accrual needs the competence
# view on for the account, and with --by month it groups by the competence date
mdcli entries summary --account principal --by month --regime accrual

# Evolução por Categoria, as in the web's report: one row per category (subcategories added to
# the parent), one column per month, Average and Total, with income and expenses in separate blocks.
# Without --from/--to, the last 12 months with the current one. Average = Total divided by every month
# of the period: a month without entries counts as zero, and the current and future ones count whole,
# with pending and scheduled entries. Without --account, every account counts, inactive ones included;
# the other --by values count only the active accounts, so their total can differ from this one. Without
# --regime, the cash view. In --json, key and parent are the category's and the parent's IDs and own is
# its own value; in --csv, the columns category_id, parent_id and own_*
mdcli entries summary --by category-month
mdcli entries summary --by category-month --from 2026-01-01 --to 2026-12-31 --regime accrual --csv > evolucao.csv

# Create an entry. The type (-T, expense by default) and the category have to
# match: the web app only lists categories of the entry's type, so a category
# of another type is refused before the API is called
mdcli entries create --account principal --description "Groceries" --value 150 --category food

# Tags and notes (--tags accepts IDs, aliases, or names)
mdcli entries create --account principal --description "Groceries" --value 150 --category food --tags food --notes "Compra do mês"

# A card purchase goes to the open invoice (or --invoice YYYY-MM); the ID
# printed is the entry ID from the invoice, usable with update/show/delete
mdcli entries create --account <cardId> --description "Voo" --value 900 --category travel

# Create an entry using the account name instead of an alias
mdcli entries create --account "Conta Teste" --description "Groceries" --value 150 --category food

# Transfer between two accounts (--account is the origin); the category
# defaults to the system transfer category, as in the web app. Transfers out
# of a credit card, or between currencies, are not supported yet.
mdcli entries create --account principal --type transfer --to-account conta --description "Reserva" --value 500

# Invoice payment: the card in --to-account. As in the web app, the category is the
# card payment one and the invoice is the one next due from --date.
# If the payment is already scheduled in Meu Dinheiro, it is recorded twice
mdcli entries create --account principal --type transfer --to-account <cardId> --description "Fatura" --value 900

# Transfer linked to an active savings goal (ID): a deposit when the
# destination account belongs to the goal, a withdrawal when the origin does.
# --dry-run shows the payload and writes nothing.
mdcli entries create --account principal --type transfer --to-account reserva --description "Aporte" --value 200 --savings-goal 8 --dry-run

# Installments (parcelada): 1200 split into 10 monthly installments; the first
# one absorbs the rounding cent. --per-installment makes --value each one's,
# --repeat/--frequency set the spacing, --first-installment the starting number.
mdcli entries create --account principal --description "Notebook" --value 1200 --category tech --installments 10

# Fixed series every 2 months, 6 times (--frequency and --times can be combined)
mdcli entries create --account principal --description "Academia" --value 90 --category gym --repeat monthly --frequency 2 --times 6

# Pending (Confirmado off, no effective date yet). The API shows it as pending
# up to today and as scheduled (agendado) for a future date.
mdcli entries create --account principal --description "IPVA" --value 800 --category car --date 2027-01-20 --pending

# Confirmed but not reconciled (without a status flag, create reconciles).
# Credit card purchases are always left unreconciled on the invoice.
mdcli entries create --account principal --description "Feira" --value 30 --category food --confirmed

# Fields of the usage settings: document number, contact, center, payment
# method and project (the last four by ID), and the accrual date outside credit
# cards. They are optional; create requires them only when the account's
# settings mark the field as required (see mdcli settings), and refuses a parent
# category when they require a subcategory. The check runs before anything is saved.
mdcli entries create --account principal --description "Feira" --value 30 --category food --document NF-7 --contact 5 --cost-center 6 --payment-method 8 --project 7 --accrual-date 2026-01-31

# Update an entry (only the fields you pass are changed). -T sets the type, and
# with it the sign of the value (income positive, expense negative) and
# estorno, as in the web app; -c has to be of the same type, and changing -T on
# an entry whose current category is of another type takes -c of the new type
mdcli entries update 12345 --value 200 --category food

mdcli entries update 12345 --tags food --notes "Ajustado"

# Turn a confirmed entry back into a pending one (clears the effective date
# and value); --confirmed confirms it again, --reconciled reconciles it
mdcli entries update 12345 --pending

# Undo a wrong reconciliation, like turning Conciliado off in the web: the entry
# goes back to confirmed, with its effective date and value (a card purchase goes
# back to unreconciled). Refuses an entry that is not reconciled; in a series,
# --scope applies. If the import links the bank transaction to the same entry
# again, run entries import run with --auto-link never
mdcli entries update 12345 --unreconcile

# Update a transfer from either half of the pair - both halves move together.
# A transfer cannot be turned into an expense or an income, and a plain entry
# does not become a transfer (create it with entries create -T transfer --to-account).
mdcli entries update 12345 --value 200

# Recurring series (fixed or installments): by default only this occurrence
# changes, and it leaves the series (a warning on stderr says so). A pending or
# scheduled occurrence stays unconfirmed unless you pass --confirmed or --reconciled.
mdcli entries update 12345 --date 2027-01-25 --scope this
# This occurrence and the following ones; earlier ones are left untouched
mdcli entries update 12345 --date 2027-01-25 --scope following

# Change the account (ID, alias, or name, as in create); in a series, with --scope.
# Passing the current account is not an error: the entry is saved as is, as in the web.
# An inactive account is refused (the web does not offer it).
mdcli entries update 12345 --account conta --scope following
# To a credit card, as in the web: the purchase goes to the invoice of the
# entry's date (or --date) counted from the card's next due date (an earlier
# date lands on the next invoice), without an effective date, on the entry's
# plastic if it belongs to that card, else on the holder's. Off a card, an unreconciled purchase becomes pending on its
# purchase date. Entries on a closed invoice cannot change account (the web
# locks them too).
mdcli entries update 12345 --account <cardId>
# Transfer: --account changes the origin and --to-account the destination; the
# two accounts must differ, and neither can be a credit card, before or after the
# change (an invoice payment only changes account in the web app)
mdcli entries update 12345 --to-account reserva

# Delete an entry
mdcli entries delete 12345

# Delete this occurrence of a recurring series and the following ones
# (the web app's "Neste e em todos na sequência"); the default is --scope this
mdcli entries delete 12345 --scope following

# Bank import (Open Finance), like the web's Import button: lists the bank
# transactions of a connected account with the category the server suggests
# (learned rules and, on the paid plan, AI), the duplicates, and the entries
# they may be reconciled with. Read-only. Without --since, loads what the
# connection reports as new; without that, the statement since the account's
# last statement date (at most 90 days ago). The prefix identifies each
# transaction in the commands below, like a git commit prefix. Like the web
# app's warning, list and run warn on stderr when the statement may be
# incomplete: the connection is OUTDATED, was not updated today, finished its
# last run with a problem (e.g. PARTIAL_SUCCESS) or has its Sync suspended
mdcli entries import list --account principal
mdcli entries import list --account principal --since 2026-10-01 --json

# Widens the search for entries to reconcile (the web's "Alterar busca"; the
# default is the statement period ±2 days). On a card, the candidates are the
# whole invoice of the next due date and the closed invoices the statement's
# purchases fall in, so a purchase already reconciled in a closed invoice does
# not come back as new; a card without a next due date cannot be imported.
# A transaction already reconciled with several entries shows as already reconciled,
# with the action skip: Meu Dinheiro replaces the entries with one group of the same date
# and value, with a text ID (e.g. 4242GL2026-10-08, "conciliatedGroup" in --json), which
# cannot be linked again. If the match with the group is wrong, import only that transaction
# with --ids and --auto-link never; the rest of the batch, in another run, keeps the
# automatic linking. Do not keep never as a fixed preference: what is already recorded
# shows as new again.
# When an unreconciled group has the same date and value, list and run only warn on stderr
# ("unreconciledGroups" in --json): the transaction stays new, and importing it may
# duplicate what the group records
mdcli entries import list --account principal --search-from 2026-10-01 --search-to 2026-10-20

# Imports transactions chosen by prefix, all in one category; --reject marks
# others as not imported. Asks for confirmation (y/N), and --dry-run shows what
# would be done without writing anything
mdcli entries import run --account principal --ids 1a2b3c4d,5e6f7a8b --category food --dry-run
mdcli entries import run --account principal --ids 1a2b3c4d --category food --reject 9c0d1e2f --yes

# --include-duplicates also imports the transactions the server marked as duplicates;
# --search-from/--search-to widen the reconciliation search, as in list
mdcli entries import run --account principal --ids 1a2b3c4d --category food --include-duplicates --search-from 2026-10-01 --search-to 2026-10-20 --yes

# Conciliation follows the preference saved in the web app. --overwrite turns
# overwriting on for this run only (it updates the contact, category, cost
# center, project, tags and document number of the non-reconciled linked
# entries) and --no-overwrite turns it off; --fill-description fills the empty
# description of linked entries and --no-fill-description turns it off. Nothing
# is written back to the preference. With overwriting on or off, the linked entry takes
# the bank value: on a card, where the values can differ, run shows the value before and
# after and warns when it changes
mdcli entries import run --account principal --ids 1a2b3c4d --category food --overwrite --fill-description --yes

# The web app's import preferences apply too: the automatic linking mode
# (never, same date, up to ±1 day, up to ±2 days), the learned rules, the AI
# suggestion and "Save original description as notes". Flags change each one
# for this run only, without writing the preference:
# --auto-link never|same-day|1-day|2-days, --rules/--no-rules, --ai/--no-ai
# (list and run) and --notes-from-description/--no-notes-from-description (run).
# --dry-run shows each value and where it came from (preference, flag or default).
# With never, as in the web app, nothing is linked or marked as already reconciled, and
# the listing offers again what was already reconciled: check before importing
mdcli entries import run --account principal --ids 1a2b3c4d --category food --auto-link same-day --no-ai --dry-run

# One action per transaction (import, conciliate, skip, reject) in a JSON file,
# with the "since" of the listing that showed the transactions and candidates:
# {"since": "2026-10-01", "transactions": [{"id": "1a2b3c4d", "action": "conciliate", "entry": 12345}]}
mdcli entries import run --account principal --plan plan.json --yes
# Besides "id" and "action", each action uses these keys (the run's --help has
# the same list): import: category (required), value, description,
# transferAccount, notes, tags; conciliate: entry or entries, notes; skip and
# reject: none
# Warning: without "since" in the plan and without --since on the run, the run
# reloads the default statement, which may not be the one of the listing that
# produced the candidates; the search window gets narrower and an entry the
# listing suggested stops being a candidate. The refusal names the window the
# run used.
# The output of "entries import list --json" is already a valid plan: edit action,
# category, value, description or entry and pass the file to --plan.
# The plan carries the listing's --since: the run loads the same statement. A
# --since on the run overrides the plan's; without either, the run keeps the
# default (the connection summary and, without it, the statement since the
# account's last statement date, at most 90 days back). Likewise, the run
# searches candidates in the plan's "search" window ({"from": ..., "to": ...}),
# and --search-from/--search-to on the run override each side; without either,
# the window is the statement period ±2 days.
# A card has no window: the run refuses --search-from/--search-to and a plan
# "search" with dates, and the refusal says which of the two to remove.
# An import row without a category (neither a rule nor the AI suggested one)
# makes the whole plan be refused.
# Transfer: "transferAccount" (ID, alias, or name of the other account) imports
# the row as a transfer, with a transfer category. When the web app's rule marks
# the transaction as a transfer, the listing already carries the rule's account
# in "transferAccount" (a positive value comes in from that account, a negative
# one goes out to it). Different currencies are left out, as in entries create
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "Transferência", "transferAccount": "reserva"}]}
# Invoice payment: money out (negative value) on the paying account's statement,
# with the card in "transferAccount", is imported as the invoice's payment, as in
# the web app. If the payment is already scheduled in Meu Dinheiro, close the
# invoice (cards invoice close) and use conciliate, or it is recorded twice.
# Money in from a card and a transfer on the card's own statement are refused:
# use the web app
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "Pagamento de cartão", "transferAccount": "<cardId>"}]}
# Notes: "notes" replaces the row's notes (import or conciliate); "notes": ""
# clears the ones the "Salvar descrição original como Observações" preference
# would copy. As in the web app, a conciliate's notes are sent only with that
# preference on (or --notes-from-description); without it, the plan is refused
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "food", "notes": "Presente"}]}
# Tags: "tags" (a list of IDs, aliases, or names) replaces the tags the rule
# suggested on an import; [] clears them. An unknown or inactive tag refuses the
# plan. On a conciliate the web app sends the transaction's own tags, so "tags"
# is refused there
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "food", "tags": ["viagem", 12]}]}
# Several entries for one transaction (the web app's "agrupar"): "entries" lists
# 2 or more entries of the search window that add up to the bank value; another
# sum refuses the plan
# {"transactions": [{"id": "1a2b3c4d", "action": "conciliate", "entries": [12345, 12346]}]}

# Or in $EDITOR, in the style of git rebase -i: one line per transaction
# (<command> <prefix> <date> <value> <category> | <description>). An error
# reopens the editor with the message; deleting every line cancels. A transfer
# carries the other account after the category: <category> -> <account>. A
# "notes: <text>" line right below an import or conciliate replaces the notes,
# and "tags: <tag>, <tag>" below an import replaces the tags. A conciliate with
# several comma-separated IDs (conciliate <prefix> 12345,12346 ...) groups them
mdcli entries import run --account principal --edit

# Lists the bank connections and the accounts linked to each one, with the
# connection's status, its last run's status and the bank's description (e.g.
# UPDATED (PARTIAL_SUCCESS)) and the last update. An account whose transactions
# the bank does not let load shows as "Sync suspended" ("Sincronização suspensa").
# --json also carries executionStatus, statusDescription, lastUpdatedAt,
# nextUpdateAt, the connector and, per account, canLoadTransactions. An UPDATING
# connection whose last Sync finished 36 hours ago or more gets a warning that it
# seems stuck, with the next automatic attempt, if any; no action is available
# while it syncs
mdcli sync list

# Requests an update (sync) of an account's connection, or of all of them. Each
# connector accepts at most 3 per day, so it asks for confirmation. The CLI waits
# for the final status (default: 120s, --timeout <seconds>) showing progress,
# ends with the final status and exits 1 when the connection is still UPDATING
# at the limit. A final status whose run was not SUCCESS warns that it finished
# with problems. --timeout 0 only requests the Sync and prints the current status.
# A connection that is already UPDATING gets no other request, as in the web app:
# "all" leaves it out with a warning; when none is left, the command exits 1.
mdcli sync run principal
mdcli sync run all --yes --timeout 300
mdcli sync run principal --timeout 0

# List credit cards (--json has limit, dueDay, nextDueDate, nextClosingDate,
# closingDaysBeforeDue and paymentAccountId; no balance, which means nothing
# for a card). null dueDay/nextDueDate/nextClosingDate: the API has no next due
# date and the CLI counts invoices from primeiraFatura (see docs/cards-json.md)
mdcli cards list --active

# Show a credit card invoice (defaults to the current/next one): the summary the
# web shows (due and closing dates, previous invoice, paid, scheduled payments,
# expenses, income, total, to pay, reconciled/unreconciled, limit, available),
# then the items by purchase date. Lines the API does not send are left out.
mdcli cards invoice --account <cardId> --month 2026-02

# Show a credit card invoice using the card's exact name
mdcli cards invoice --account "Cartão Teste" --month 2026-02

# In --json (an array of items), date is the invoice due date, the same date
# entries list --json shows for the item; purchaseDate is when it was bought,
# dueDate repeats date and competenceDate comes along
mdcli cards invoice --account <cardId> --month 2026-02 --json

# Only the summary, without the items table
mdcli cards invoice --account <cardId> --month 2026-02 --summary

# Summary and items in one JSON object: { "invoice": {...}, "entries": [...] }.
# invoice has id (closed invoices only), closed, dueDate, closingDate,
# previousInvoice, paid, scheduledPayments, expenses, income, total, toPay,
# reconciled, unreconciled, limit and available. Amounts are R$ with the API's
# signs (reconciled/unreconciled are R$, not counts); a field the API does not
# send is null. entries is the same array --json prints alone.
mdcli cards invoice --account <cardId> --month 2026-02 --json --summary

# Close the card's current invoice, like the web's "Fechar fatura" (writes to the account). It
# schedules the payment of what is left to pay (the total minus the payments already scheduled)
# from the card's payment account, on the due date; --from, --date and --no-payment change that.
# Only once it is closed does the invoice payment become the Pix's reconciliation candidate in
# entries import. --dry-run shows what would be written; --json requires --dangerously-skip-confirmation.
mdcli cards invoice close --account <cardId> --dry-run

# Reopen the last closed invoice (or the --month one), like the web's "Reabrir fatura"
mdcli cards invoice reopen --account <cardId>

# Show upcoming installments on a card
mdcli cards future --account <cardId>

# List only expense categories
mdcli categories list --type expense

# Create a category, then a subcategory (inherits the parent's type)
mdcli categories create --name "Pets" --type expense
mdcli categories create --name "Vet" --parent "Pets"

# Rename, archive, or reactivate a category
mdcli categories update 12345 --name "Pet care"
mdcli categories update 12345 --inactive

# Change the parent category ("Subcategoria de" in the web app) or, with --no-parent, make
# it top-level again. Asks for confirmation; --yes skips it, and --json requires --yes. As in
# the web app, the parent is another top-level category of the same type, and a category with
# subcategories can't become one.
mdcli categories update 12345 --parent "Pets"
mdcli categories update 12345 --no-parent --yes

# In JSON, parent is the parent category's ID (null at the top level)
mdcli categories list --json

# Delete a category; its entries move to --move-to (must be the same type).
# Categories with subcategories must have those removed first.
mdcli categories delete 12345 --move-to "Outros"

# Budget goals for the period (expense, income and investment): goal, confirmed, projected, remaining and surplus.
# The default is the current month and cash. --month is not combined with --from or --to.
# accrual needs the competence view on for the account, as in entries summary.
mdcli budget
mdcli budget --month 2026-11
mdcli budget --from 2026-11-01 --to 2026-11-30 --regime accrual --json

# Set or remove one category goal. The amount uses the sign the read shows
# (negative for an expense, positive for income). It asks for confirmation. --dry-run does not save.
# Remove stores 0, and the next read drops the row.
# Limits: it saves only the months from --month to --until and does not overwrite the
# goals of later months; it covers at most 600 months; it only sets an expense or income
# category goal (it does not save the general goal or the investment goal).
mdcli budget set --category Alimentação --value -800 --month 2026-11
mdcli budget set --category 20 --value 4500 --month 2026-11 --until 2026-12 --dry-run
mdcli budget remove --category Alimentação --month 2026-11

# Cash flow, as in the web report: inflows, outflows, result and accumulated balance per
# period, starting from the accounts' balance on the day before (opening balance). The default
# is the current month, day by day. --by takes day, month or year; without it, the CLI picks
# as the web does, by the length of the period.
# Scheduled entries and projected invoices count, so future months are a projection.
# Card purchases do not count one by one: only the invoice, or its payment, leaves the account.
# Pending entries (overdue and not confirmed) count only with --pending, as on the web.
mdcli cashflow
mdcli cashflow --from 2026-11-01 --to 2027-01-31 --by month
mdcli cashflow --month 2026-11 --pending --json

# Savings goals (read only): target, deadline, balance, remaining, progress and ideal
# monthly contribution (compound interest at the goal's rate, as on the web). With no
# month left, the ideal contribution is what is missing; the web's figure (the whole
# target) goes in webIdealMonthlyContribution in --json. --all includes inactive goals.
mdcli goals list
mdcli goals list --all --json

# One goal, its balance per account and its statement. The default is the current year, as on the web.
mdcli goals show 7
mdcli goals show 7 --month 2026-11 --json
mdcli goals show 7 --from 2026-01-01 --to 2026-06-30

# Fill rules, in the web order: expense, income, transfer and inactive. Shows
# the keywords, the category, the account (origin → destination on a transfer; the plastic on
# a card rule) and the tags by name. --json carries the IDs, the names (null when the
# registry no longer has the item) and the import description (a boolean).
mdcli rules list
mdcli rules list --json

# Changes a rule (writes to the account): like the web, it reads the rule and sends the whole
# rule back with the changes. --account changes the account (dropping the plastic unless it
# belongs to that card); --active/--inactive enables or disables it; each --keyword is one
# keyword and together they replace the current ones (a comma is refused). A keyword equal to
# the rule description is saved but not listed, as in the web; the CLI warns on stderr.
# Creating and deleting rules does not exist yet.
mdcli rules update 71 --account "Conta Teste"
mdcli rules update 71 --inactive
mdcli rules update 71 --keyword "mercado teste" --keyword supermercado --json

# The account's usage settings (read only), as the web keeps them: additional and
# required fields, mandatory subcategories, the accrual view and so on.
mdcli settings
mdcli settings --json

# List only active tags
mdcli tags list --active

# Create a tag (color is optional, defaults to gray)
mdcli tags create --name "Travel" --color "#FF6600"

# Update a tag (only the fields you pass are changed)
mdcli tags update 12345 --color "#00AAFF"

# Archive (deactivate) or reactivate a tag
mdcli tags update 12345 --inactive
mdcli tags update 12345 --active

# Delete a tag
mdcli tags delete 12345
```

## Development

```bash
scripts/verify.sh   # full verification: install, typecheck, lint, knip, tests, CLI end-to-end
```

`scripts/verify.sh` is the official check: CI runs it on every pull request and on pushes to `main`, and branch protection requires it to pass before merging. It succeeds when it exits with code 0 and prints `VERIFICAÇÃO OK` as its last line.

While iterating, you can run the individual steps:

```bash
bun run test        # test suite
bun run typecheck
bun run lint
bun run knip        # unused files, dependencies, and exports
```

The tests in `test/` run the real CLI as a subprocess against a local mock of the Meu Dinheiro API (`MDCLI_API_URL` overrides the API base URL), with `HOME` pointed at a temp dir. `MDCLI_CONFIG_DIR` overrides the config directory; `bunfig.toml` preloads `test/setup.ts`, which points it at a temp dir for the whole run, so in-process tests are isolated too. They never touch your real config, browser profiles, or the live API, and they check both what the CLI prints and the exact requests it sends.

## Features

### Auth
| Feature | Status |
|---------|--------|
| Browser session extraction (Chrome/Edge/Firefox) | Done |
| Browser login (auto-capture) | Done |
| Automatic login (1Password CLI) | Done |
| Remember last login method | Done |
| Auto refresh on 401 (using the last method) | Done |
| Manual token entry | Done |
| Status check | Done |
| Diagnostics (`auth doctor`) | Done |
| Logout | Done |

### Accounts
| Feature | Status |
|---------|--------|
| List | Done |
| Filter by active | Done |
| JSON output | Done |
| Aliases (add/list/rm/update) | Done |
| List types | Done |
| Create | Done |
| Update | Done |
| Delete | Done |
| Archive | Done |

### Categories
| Feature | Status |
|---------|--------|
| List | Done |
| Filter by active | Done |
| Filter by type | Done |
| JSON output | Done |
| Aliases (add/list/rm/update) | Done |
| Create (incl. subcategories) | Done |
| Update (incl. parent category) | Done |
| Delete (moves entries to another category) | Done |
| Archive | Done |

### Budget
| Feature | Status |
|---------|--------|
| Read the period (`budget`) | Done |
| Month or range (`--month`, `--from`, `--to`) | Done |
| Cash or accrual regime (`--regime`) | Done |
| JSON output | Done |
| Set a goal (`budget set`) | Done |
| Remove a goal (`budget remove`) | Done |

### Cash flow
| Feature | Status |
|---------|--------|
| Inflows, outflows, result and accumulated balance (`cashflow`) | Done |
| Month or range (`--month`, `--from`, `--to`) | Done |
| Group by day, month or year (`--by`) | Done |
| Include pending entries (`--pending`) | Done |
| JSON output | Done |

### Savings goals
| Feature | Status |
|---------|--------|
| List (`goals list`, `--all` includes inactive) | Done |
| Show with statement (`goals show`, `--month`, `--from`, `--to`) | Done |
| JSON output | Done |
| Goal name in `entries show` and `entries list` | Done |
| Create, edit and delete | Out of scope |

### Tags
| Feature | Status |
|---------|--------|
| List | Done |
| Filter by active | Done |
| JSON output | Done |
| Aliases (add/list/rm/update) | Done |
| Create | Done |
| Update | Done |
| Delete | Done |
| Archive | Done |

### Entries
| Feature | Status |
|---------|--------|
| List by account | Done |
| Filter by date range | Done |
| Filter by status | Done |
| Filter by type | Done |
| Filter by category | Done |
| Filter by tag | Done |
| Filter by keywords | Done |
| Filter by value | Done |
| JSON output | Done |
| CSV export | Done |
| All pages (no 200-entry cap) | Done |
| Summary by category/month/account | Done |
| Categories month by month, with Average and Total (`--by category-month`) | Done |
| Exclude categories (`--exclude-category`) | Done |
| Alias support (account/category/tag) | Done |
| Filter by repetition (`--repetition single,installment,fixed`) | Done |
| Leave out card invoice projections (`--no-invoices`) | Done |
| Card purchases in list/summary (read from the invoices) | Done |
| Show one entry (`entries show`, `--json`/`--raw`) | Done |
| Create (single) | Done |
| Create (recurring, `--repeat`/`--frequency`/`--times`) | Done |
| Create installments (`--installments`, `--per-installment`, `--first-installment`) | Done |
| Create transfer or invoice payment (`-T transfer --to-account`) | Done |
| Link the transfer to a savings goal (`--savings-goal`) and dry run (`--dry-run`) | Done |
| Status on create/update (`-p/--pending`, `--confirmed`, `-r/--reconciled` and `--unreconcile` on update) | Done |
| Credit card purchase on a chosen invoice (`--invoice`) | Done |
| Update | Done |
| Update/delete a series occurrence (`--scope this\|following`) | Done |
| Change the account (`--account`; transfers: `--account`/`--to-account`) | Done |
| Delete | Done |

### Cards
| Feature | Status |
|---------|--------|
| List | Done |
| Filter by active | Done |
| JSON output | Done |
| Invoice (by month) | Done |
| Invoice items with due, purchase and competence dates (`--json`, `date` = due date) | Done |
| Invoice summary (closing, previous invoice, paid, to pay, reconciled, limit, available) | Done (text; `--summary`; `--json --summary`) |
| Card settings in `cards list --json` (limit, due/closing dates, payment account) | Done |
| Close and reopen the invoice (`cards invoice close`/`reopen`, with `--dry-run`) | Done |
| Future installments | Done |

### Import and sync
| Feature | Status |
|---------|--------|
| List the bank transactions of a connected account (`entries import list`) | Done |
| Category, description and tag suggestions from the server (rules and AI) | Done |
| Duplicates and reconciliation candidates, like the web | Done |
| Import, reconcile or reject (`--ids`, `--plan`, `--edit`) | Done |
| Import an invoice payment (`--plan`/`--edit` with the card as the other account) | Done |
| Dry run without writing (`--dry-run`) | Done |
| List connections (`sync list`) | Done |
| Update connections (`sync run <account\|all>`) | Done |
