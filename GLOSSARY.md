# mdcli

CLI client for [Meu Dinheiro](https://meudinheiroweb.com.br), a Brazilian personal finance app. This glossary covers the terms that show up in user-facing commands and how user-supplied identifiers are resolved to API IDs.

## Language

**Account**:
A financial account held at Meu Dinheiro (checking, savings, credit card, investment, etc.). It can be archived (`status: false`, `--inactive`), closed (`encerrada`, `--inactive --close`) or left out of net worth (`exibirBP`, `--hide-net-worth`).
_Avoid_: "conta" (Portuguese only — the CLI surface is pt-BR by default, with optional English via `--lang en`)

**Balance**:
An Account's balance as the web app shows it (the Saldos de caixa / Saldos das contas panels and the Lançamentos screen): the server sums the Account's Entries up to a day (`GET /v2/lancamentos`, `type=sum`, grouped by account), as **confirmed** (`confirmado`, only Confirmed and Reconciled Entries) and **projected** (`projetado`, Pending and Scheduled too). The web's panels, and `accounts list` without `--at`, use the last day of the current month. Cards, investment portfolios, inactive Accounts that are not closed, Accounts in a currency other than the one selected in the web, and Accounts restricted to the user (`usuario.permissoes.restricoes.contas`) have none. The **bank statement balance** (`saldoUltimoExtrato` on `dataUltimoExtrato`) is the bank's figure from the last statement, which can be years old: `accounts list` shows it only as extra information.
_Avoid_: "balance" for `saldoUltimoExtrato` (the #67 bug), "saldo inicial" (only the starting point)

**Initial balance**:
The starting point of an Account's balance: `saldoInicial` on `dataSaldoInicial` (`--balance-date`), dated yesterday by default on `accounts create`, like the web's "Nova conta" form. Its sign is the web's Credor/Devedor radio: `--creditor` (held, positive, the default) or `--debtor` (owed, negative; a negative `--balance` is debtor too), and a positive `--balance` without either flag keeps the stored sign, as the web pre-sets the radio from the current balance. Its "Considerar saldo" (liquidity) is `--liquidity available` (1), `future` (2) or `fixed` (0, imobilizado); a card Account type has no such field, so the flag is refused for it.
_Avoid_: "balance" for it (see Balance), "start balance"

**Category**:
A classification for an entry — expense, income, or transfer. A Category can be inactive (`status: false`): the web app hides it from the entry form, so `entries create`/`update` refuse it too. When a name matches both an active and an inactive Category, the active one wins; an explicit ID or Alias pointing at an inactive one is refused. Filters (`entries list -c`) still accept inactive Categories, since old Entries keep them.
_Avoid_: "cat" (only in short CLI flags, never in prose)

**Tag**:
A free-form label that can be attached to an entry.

**Entry**:
A single financial transaction (lancamento). Has an account, a category, optional tags, a value, and a date.
_Avoid_: "transaction", "record"

**Status**:
Where an Entry stands. The web app's entry form has two toggles, Confirmado and Conciliado, so an Entry can be set to three states: **Pending** (Confirmado off: no effective date or value), **Confirmed** (Confirmado on, Conciliado off) and **Reconciled** (both on). The API reports Pending as `pendente` while the planned date is today or earlier and as `agendado` (**Scheduled**) once it is in the future - same payload, the date decides (md.js, the toast after saving: Conciliado / Confirmado / Agendado / Pendente). On `entries create`/`update`: `-p, --pending` = Pending (Scheduled when the date is in the future), `--confirmed` = Confirmed, `-r, --reconciled` (update) = Reconciled, `--unreconcile` (update) = a Reconciled Entry back to Confirmed (a card purchase, to `nconciliado`), refused on any other Entry; `create` without a flag reconciles. `--scheduled` is a hidden alias of `--pending`. Credit card purchases only have Conciliado (`nconciliado` until the invoice is paid, which the web app shows as Confirmado): the CLI never reconciles them and ignores `-p`/`--confirmed` with a warning on stderr. A label the CLI does not know is shown as **Unknown** (`Desconhecido` in pt-BR, `status: "unknown"` in `--json`), never guessed; `entries show --raw` has the API's label.
_Avoid_: "pending" for a confirmed, unreconciled Entry (that is Confirmed - the mistake behind the 2026-10-19 bug)

**Invoice**:
A credit card bill (fatura), fetched by its due date (`GET /v1/cartoes/:id/fatura/:dueDate`). Each item has three dates: the **due date** (`dataPrevista`, or the invoice's `vencimento`), which `cards invoice --json` and `entries list --json` both report as `date` (the invoice also repeats it as `dueDate`); the **purchase date** (`data`, `purchaseDate` in `--json`, the Purchase column of the table), a year earlier for an installment 12/18; and the competence date (`dataCompetencia`). The invoice's **summary** comes from `resumo` (names from md.js): due and closing dates (`vencimento`, `fechamento`), Previous invoice (`Fatura anterior` / `Previous invoice`) (`valorFaturaAnterior`), Paid (`Pago` / `Paid`) (`pagamentosConf`), Scheduled payments (`Pagamentos agendados` / `Scheduled payments`) (`pagamentosAgen`), Expenses (`Despesas` / `Expenses`) / Income (`Receitas` / `Income`) (`despesas`/`receitas`), Invoice total (`Total da fatura` / `Invoice total`) (`totalFatura`, falling back to `valor`), To pay (`A pagar` / `To pay`) (`totalPagar`), Reconciled (`Conciliado` / `Reconciled`) / Unreconciled (`Não conciliado` / `Unreconciled`) and Available (`Disponível` / `Available`) (`disponivel`); Limit is the card's `limite`, as in the web. A field the API leaves out is not shown. `cards invoice --json` alone stays an array of items; `--json --summary` prints `{ invoice, entries }`, with the summary under `invoice`.
_Avoid_: "balance" for a card (`cards list --json` has none: `saldoUltimoExtrato` is an Open Finance figure, not what is owed)

**Close invoice**:
The web's "Fechar fatura" (`POST /v1/cartoes/:id/pagar`, md.js `cartoesService.fecharFatura`): it closes the card's current invoice (`proximoVencimento`) and schedules its payment from a checking account (`contaT`, by default the card's `contada`) for what is left to pay, the bill plus the payments already scheduled (`pagamentosAgendados`), or nothing when that is covered. Only a closed invoice's payment is a candidate of the Import on the paying account. **Reopen invoice** (`POST /v1/cartoes/:id/reabrir`, "Reabrir fatura") undoes it. In the CLI: `cards invoice close` and `cards invoice reopen`.
_Avoid_: "pay the invoice" for the close (paying is the scheduled payment Entry, reconciled later)

**Series**:
A recurring Entry rule (agenda). Occurrences carry `agendaId` and `parcela` (e.g. `fixa`, `2/6`). On update/delete, `--scope this` (default) touches only the current occurrence; `--scope following` touches this one and the ones after it. Both map to the API flag `todos` (`false` / `true`). The web labels are "Apenas neste" / "Neste e em todos na sequência". There is no `--scope all` — the web only exposes that boolean.
_Avoid_: "recurrence" alone (prefer Series when talking about `--scope`)

**Goal**:
A monthly budget target (meta) of the web app's Orçamento screen, set on a Category or as the **general** goal of a kind (the API row with no category). Its sign follows the Category: an expense goal is negative, an income goal positive, so `budget set --value -800` is an 800 expense goal and `budget` reads it back with the same sign. A goal of 0 is no goal (`budget remove` stores 0). `budget set` writes only Category goals of expense or income, never the general or investment goal, only the months from `--month` to `--until` (at most 600) and never later months (`sobreescrever: false`).
_Avoid_: "limit", "target" alone

**Budget**:
The goals of a period with their figures, per kind (expense, income, investment): goal, confirmed, projected, remaining and surplus, as `budget` prints them. It is read under a Regime.
_Avoid_: "orçamento" (Portuguese only), "budget" for a single goal (that is a Goal)

**Cash flow**:
The web's Fluxo de caixa report, read with `cashflow` (`GET /v2/lancamentos/relatorios/fluxo_caixa`): per day, month or year, the **inflows** (entradas: income and transfers in), the **outflows** (saídas: expenses and transfers out, negative), the **result** (resultado, their sum) and the **accumulated balance** (saldo acumulado), which starts from the **opening balance** (saldo anterior, the accounts' balance on the day before the period). It adds up the Accounts with an available balance ("Considerar saldo" 1) and the payable and receivable ones, never a card: a card reaches it as the projected invoice or its payment. Scheduled Entries count, so a future period is a projection; Pending ones count only with `--pending`.
_Avoid_: "summary" (that is `entries summary`, which has no balance and leaves transfers and invoices out)

**Category evolution**:
The web's Evolução por Categoria report, read with `entries summary --by category-month` (`GET /v2/lancamentos` with `type=sum`, by category, month and type): one row per Category and one column per month, income and expenses in separate blocks by the Entry's type, a parent including its subcategories, and `own` its own value. The **average** (média) is the total divided by every month of the period, current and future months included, as in the web. The server does the sum, so a card purchase is placed by the Regime with no invoice read by the CLI.
_Avoid_: "summary by month" (that is `--by month`, which has no categories)

**Savings goal**:
A target amount saved by a deadline across one or more destination Accounts (meta de economia, the web's Metas de economia screen), read with `goals list` and `goals show`. **Remaining** is target minus balance; the **ideal monthly contribution** is the web's compound-interest figure at the goal's monthly rate, and with no contribution month left the CLI shows what is still missing while `--json` keeps the web's figure (the whole target) in `webIdealMonthlyContribution`. An Entry can be linked to one (`savingsGoalId`, `savingsGoalName`).
_Avoid_: "goal" alone (that is a budget Goal)

**Regime**:
How a Budget or a report dates an Entry, the web reports' "Visão de caixa" / "Visão da competência" toggle: **cash** (caixa, `regime=ca`, the default) by its date, **accrual** (competência, `regime=co`) by its competence date (`dataCompetencia`). `budget --regime cash|accrual`. `entries summary --regime cash|accrual` sends the same parameter on `GET /v2/lancamentos`, groups `--by month` by the competence date under accrual, and refuses accrual when the user has the competence view off (`usuario.conta.config.visaoCompetencia`), where the web forces `ca`; without the flag it sends no `regime` and `--json` reports `regime: null`.
_Avoid_: "mode", "basis", "competência" alone for the flag value (the CLI surface says `accrual`)

**Connection**:
A link between a bank and Meu Dinheiro through the web app's bank integration (Integração bancária). A Connection has zero or more Accounts (a checking account and its card can share one). Each bank-side account is a connection account, optionally linked to an Account. **Sync** asks the bank for new data through the Connection (the web's "Atualizar conexão"), at most 3 times a day per connector.
_Avoid_: "integration" for a single link (the integration is the feature; a Connection is one bank link)

**Connection health**:
What a Connection says about its last Sync, as `sync list` shows it: the **status** (`UPDATED`, `OUTDATED`, `UPDATING`, `WAITING_USER_INPUT`...), the **execution status** of the last run (`executionStatus`: `SUCCESS`, or e.g. `PARTIAL_SUCCESS`, which finished with problems) with the bank's description (`statusDescription`), and the **last update** (`lastUpdatedAt`). A connection account whose transactions the bank side stopped loading (`canLoadTransactions: false`) is **Sync suspended** (the web's "Sincronização suspensa"). `sync run` warns when a final status ran without `SUCCESS`, and the Import warns on stderr, like the web's import dialog, when the Connection is `OUTDATED`, was not updated today, last ran without `SUCCESS` or has its Sync suspended: the statement may be incomplete. A Connection that is `UPDATING` and whose last Sync finished 36 hours ago or more **seems stuck**: `sync list` and the Import say so, and, as in the web, no action is available until it leaves `UPDATING`, so `sync run` requests nothing for it.
_Avoid_: "status" alone for the execution status (a Connection can be `UPDATED` and still `PARTIAL_SUCCESS`)

**Bank Transaction**:
A movement the bank reported through a Connection that may not be an Entry yet. It has the bank's identifier, a description, a value and a date, but no Entry ID and no Status.
_Avoid_: "transaction" alone, "entry" (an Entry is what exists in Meu Dinheiro)

**Import**:
Turning selected Bank Transactions into Entries, each with a Category. As in the web app, an Import is all or nothing: it runs only when every selected Bank Transaction has a Category. A Bank Transaction that matches an existing Entry (same Account and value, date within 2 days) already exists and is not imported again: as in the web, it is linked to at most one such Entry, and each Entry to at most one Bank Transaction. The linked Entry takes the bank value, whatever the overwrite preference says; only a card, whose candidates are the whole invoice, can link an Entry of another value, and the run warns when it changes. By default the Import offers the new Bank Transactions the Connection reports (its summary, the web's import badge); a Connection read without a Sync rarely has one, and then the Import loads the statement like the web's import button: everything since the Account's last statement date (`dataUltimoExtrato`), or 90 days ago if that is earlier or missing, already imported or not. `--since` loads everything since another date; a plan written by `import list --json` carries that date, and `import run --plan` uses it unless the run passes its own `--since`. The web calls this screen "Conciliação bancária", but importing is not the Reconciled Status: an imported Entry dated today or earlier simply starts as Reconciled. Money out of the paying account to a credit card is imported as an **invoice payment** (the web's "Pagamento"): a transfer whose destination is the card, which the CLI writes only in that direction.
_Avoid_: "conciliação", "reconcile" for the act of importing (Reconciled is a Status)

**Group**:
Linking one Bank Transaction to two or more existing Entries at once, the web's "agrupar": the web accepts it only when the Entries' values, signed, add up to the bank value, so a different sum refuses the plan. The Import never groups on its own; it is chosen by hand, with `"entries": [id, id]` on a `conciliate` in a plan, or comma-separated IDs (`conciliate <prefix> 12345,12346 ...`) in `--edit`. The Entries come from the conciliation search window, and an Entry in a Group is linked to no other Bank Transaction of the run. Once written, the server replaces the Entries with one **reconciled group**, whose ID is text (`<number>GL<YYYY-MM-DD>`) and which has no `integrationId`: the Import shows the Bank Transaction of the same date and value as already reconciled (`conciliatedGroup`, action `skip`) and never links the group, and `entries show`, `update` and `delete` do not take its ID. A group that is not reconciled only gives a warning on the Bank Transaction of the same date and value (`unreconciledGroups`), which stays new; the web would link it like any other Entry.
_Avoid_: "split" (that divides one Entry), "merge"

**Import preferences**:
The import settings the web keeps in the user's preferences (`v2_conciliacao`, `importArq`), which every Import follows: the automatic linking mode (never, the same date, up to 1 day apart, up to 2 days apart, the default), whether Fill rules classify the Bank Transactions, whether AI suggests a category (the web asks it only with Fill rules on), and "Salvar descrição original como Observações". `--auto-link never|same-day|1-day|2-days`, `--rules`/`--no-rules`, `--ai`/`--no-ai` and `--notes-from-description`/`--no-notes-from-description` change one for that run only and never write the preference back; the run reports each value and its source (preference, flag or default). With never, as in the web, nothing is linked and nothing is marked as already reconciled, not even a transaction a reconciled Entry or group records, so the Import offers it again.
_Avoid_: "config" for these (the local config file holds Aliases, not these settings)

**Fill rule**:
A rule of the web's Regras de preenchimento (`GET /v1/regras`): keywords matched against a Bank Transaction's description that fill its Category, description, Account (origin and destination for a transfer; a plastic for a card rule) and Tags on Import, when the Import preferences have rules on. Each has a type (expense, income or transfer) and can be inactive. `rules list` reads them in the web's order, by type and then the inactive ones, each sorted by description. `rules update` changes one the way the web saves it, sending the whole rule back (`PUT /v1/regras/{id}`) with its account, keywords or active state changed; a keyword equal to the description is saved but not listed, as in the web, and the CLI warns about it; the CLI does not create or delete them.
_Avoid_: "regra" (Portuguese only), "category rule" (a Fill rule fills more than the Category)

**Usage settings**:
The account's "Configurações de utilização" (web `/configuracoes`, the object the session state carries as `usuario.conta.config`; the web reads it from there and only saves it with `PUT /usuarios/configuracoes`): the enabled registries (contacts, centers, payment methods, projects), the additional entry fields (document number, accrual date), the required ones (`ndocumentoO`, `contatosO`, `centrosO`, `formasO`, `projetosO`) and mandatory subcategories (`subcategoriasObr`). `settings` reads them and never writes. `entries create` takes `--document`, `--contact`, `--cost-center`, `--payment-method`, `--project` and `--accrual-date` as optional flags and refuses, before saving, an entry that lacks a field the settings make required (contact, center and project not on a transfer, payment method not on a credit card), or a parent category while subcategories are mandatory. `entries import run` follows the same rule, without the document number, as the web's import row check does (mdb.js 22106-22116): it fills none of those fields, so its plan refuses a new entry a setting requires one of, before anything is written. The rule has one owner, `src/lib/required-entry-fields.ts`, and the setting keys are a union (`UsageSettingKey`), so a misspelled key does not compile. With "Senha para exclusão de cadastros" (`senhaDelecao`) on, `accounts delete`, `categories delete` and `tags delete` ask for the account password instead of y/N, as the web's delete dialog does, and delete only after `POST /v1/usuarios/validarSenha` accepts it; `--dangerously-skip-confirmation` does not skip it, and without a terminal the password is the first line of stdin.
_Avoid_: "config" (the local config file holds Aliases), "preferences" (that is the Import preferences)

**Alias**:
A user-defined short string mapped to exactly one Account, Category, or Tag ID. Stored locally in `~/.config/mdcli/mdcli.config.json`. The ID an Alias maps to is still checked against the live registry, like any Identifier.
_Avoid_: "shortcut", "nickname"

**Identifier**:
The value a user passes to `--account`, `--category`, or `--tag`. It can be a numeric ID, an Alias, or the entity's real name (e.g. the Account's `nome` from the API). All three are accepted on the same flag; `src/lib/reference.ts`, the one resolver for every registry, decides which.
_Avoid_: "input", "argument" (too generic)

**Release**:
A published version of mdcli: a CalVer version (e.g. `2026.10.13`) marked by a git tag `v2026.10.13` and a GitHub Release with notes. Only a Release reaches users; commits merged to `main` without a Release do not.
_Avoid_: "deploy", "build", "latest commit"

**Self-update**:
A global install replacing itself with the newest Release, without the user asking. Can be turned off by the user and never interrupts the command being run; `mdcli update` does the same on demand.
_Avoid_: "auto-upgrade", "sync with main"

## Relationships

- An **Account** is the holder of one or many **Entries**
- A **Category** classifies one or many **Entries**
- A **Tag** may be attached to zero or many **Entries**
- An **Alias** points to exactly one **Account**, **Category**, or **Tag**
- A **Series** groups one or many **Entry** occurrences under one agenda rule
- An **Identifier** resolves (via the resolver pipeline) to exactly one numeric ID, which is then used in the API call

## Resolver pipeline

The order in which an **Identifier** is resolved is fixed and intentional:

1. **Numeric** — if the string is a positive integer in plain digits (`201`; not `''`, `0`, `1e3` or `0x10`), it is the API ID. Anything else falls through to the next steps.
2. **Alias** — look up the string in the local Alias map for the relevant entity type.
3. **Name** — if a non-numeric string matches no Alias, do a case-insensitive exact match against the `nome` field of every record.

Every step checks the live registry (the API list, read once per command), with one rule for every Account, Category and Tag (`src/lib/reference.ts`, ADR 0003): an ID or Alias the list lacks is unknown; a name prefers the active records, and two active namesakes are ambiguous; a write (an Entry, a Category's parent or `--move-to`, a budget goal, an Import) refuses an inactive record, while a filter accepts it. Each refusal has one message that names the listing command.

Aliases intentionally win over names so that short user-chosen shortcuts are never silently overridden by a real Account/Category/Tag name.

## Example dialogue

> **Dev:** "If a user types `--account 201`, does that hit the network?"
> **Domain expert:** "It reads the account list once, to check that 201 exists (and, for a write, that it is active). No Alias lookup."
>
> **Dev:** "What if they type `--account principal` and they have an Alias `principal` for account `201` but also own a real account named 'principal'?"
> **Domain expert:** "The Alias wins. The user can rename or remove the Alias to fall through to name resolution."
>
> **Dev:** "What if they rename an account in the Meu Dinheiro web UI and the cached name still points to the old ID?"
> **Domain expert:** "There is no cached name anymore: every name is matched against the list the API returns for that command (ADR 0003). The user doesn't need to run any manual refresh."

## Flagged ambiguities

- "Account" was at risk of being confused with the user's bank login — resolved: here it always means a financial account within Meu Dinheiro, never the user's authentication context.
- "Update" can mean `mdcli <entity> update` (editing an Account, Category, Tag, or Entry) or Self-update — resolved: Self-update is always named as such; the top-level `mdcli update` is the only command that refers to it.
- "ID" can mean the numeric API ID, an Alias, or a name — resolved: the term **Identifier** covers all three; **ID** (bare) always means the numeric API ID.
