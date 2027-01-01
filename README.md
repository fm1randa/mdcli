**Português (Brasil)** · [English](README.en.md)

# mdcli

Cliente de linha de comando (CLI) não oficial do [Meu Dinheiro](https://meudinheiroweb.com.br), um app brasileiro de finanças pessoais.

### Idioma

O idioma padrão é **pt-BR** (português brasileiro). Para usar inglês, passe `--lang en` ou defina `MDCLI_LANG=en`. A variável `MDCLI_LANG` aceita `pt`, `pt-BR`, `pt_BR`, `en` e `en-US` (sem diferenciar maiúsculas/minúsculas). `--lang` tem precedência sobre a variável de ambiente. Valores inválidos geram um erro claro com a lista dos aceitos.

## Instalação

> Requer o [Bun](https://bun.sh). O mdcli executa TypeScript diretamente e depende de APIs exclusivas do Bun, então não roda no Node.js puro.

### Global

```bash
bun install -g github:fm1randa/mdcli
```

#### Atualizações automáticas

Uma instalação global se mantém sempre na **release** mais recente (uma tag `vYYYY.M.D` com uma GitHub Release). Commits mesclados na `main` sem uma release não são instalados.

No máximo uma vez a cada 24 horas, o mdcli consulta o GitHub pela release mais recente (`api.github.com/repos/fm1randa/mdcli/releases/latest`, timeout de 1,5 s, sem token) e a compara com a versão instalada (o `package.json` da instalação). Se a release for mais nova, ele instala a nova por cima da atual (`bun install -g github:fm1randa/mdcli#<tag>`) num processo em segundo plano, sem remover a anterior antes, então o comando `mdcli` não some durante a atualização; a nova versão passa a ser usada a partir da próxima execução, que imprime uma linha no stderr, por exemplo `mdcli atualizado de 2026.10.13 para 2026.10.20`. O stdout nunca é afetado, então a saída de `--json` e `--csv` continua limpa.

A verificação é ignorada ao rodar a partir de um checkout do código-fonte, quando `CI` está definida e quando não há conexão; uma verificação ou atualização que falhe nunca faz o comando falhar. O horário da última verificação fica salvo em `update-check.json`, dentro do diretório de configuração (`MDCLI_CONFIG_DIR`, padrão `~/.config/mdcli`).

Para atualizar na hora (em primeiro plano, informando o resultado; funciona mesmo com as atualizações automáticas desligadas):

```bash
mdcli update
```

Se uma atualização falhar (com uma mensagem no `mdcli update`, ou em silêncio na atualização automática), a versão anterior continua instalada. Para tentar de novo, rode `mdcli update`, ou instale uma release específica com:

```bash
bun install -g github:fm1randa/mdcli#vYYYY.M.D
```

Para desligar as atualizações automáticas, defina a variável de ambiente:

```bash
export MDCLI_NO_AUTO_UPDATE=1
```

ou adicione `"autoUpdate": false` ao `~/.config/mdcli/mdcli.config.json`.

### A partir do código-fonte

```bash
gh repo clone fm1randa/mdcli
cd mdcli
bun install
bun dev --help
```

### Opcional: 1Password CLI

Para login automático quando a extração da sessão do navegador falhar, instale o [1Password CLI](https://developer.1password.com/docs/cli/get-started/):

```bash
# macOS
brew install 1password-cli

# Linux
# Veja https://developer.1password.com/docs/cli/get-started/#install
```

Crie um item no 1Password com os seguintes campos:
- `username` - seu e-mail de login
- `password` - sua senha
- `otp` - senha de uso único (configurada como TOTP)

### Opcional: chave de API do 2Captcha

Se a página de login mostrar um desafio reCAPTCHA, você pode configurar uma chave de API do [2Captcha](https://2captcha.com/) para resolvê-lo automaticamente:

```bash
mdcli auth login --captcha-key <your-2captcha-api-key>
```

A chave de API é salva na configuração e reutilizada nos próximos logins.

## Autenticação

A API autentica cada requisição com dois headers, `Mdapikey` e `Mduid`, além de um bearer token quando houver um. Todos os métodos de login abaixo acabam salvando esses valores em `~/.config/mdcli/mdcli.config.json`.

### Fluxo padrão

```bash
mdcli auth login
```

Sem flags, a CLI tenta primeiro o método que funcionou da última vez (uma sessão do Chrome na primeira execução). Se ele falhar e você estiver em um terminal interativo, ela oferece os outros métodos. Fora de um terminal (scripts, CI), ela sai com um erro listando as flags explícitas em vez de ficar esperando uma entrada.

### Sessão do navegador

Se você já está logado no Meu Dinheiro em um navegador, a CLI pode reaproveitar essa sessão:

```bash
mdcli auth login --session chrome
mdcli auth login --session edge
mdcli auth login --session firefox
```

No macOS, ler um perfil do navegador exige **Acesso Total ao Disco** para o app de terminal em que você roda o `mdcli` (Ajustes do Sistema → Privacidade e Segurança → Acesso Total ao Disco). Reinicie o terminal depois de ativar.

### Entrada manual

Copie os headers pelo DevTools do navegador: abra a aba **Network** (Rede), escolha qualquer requisição para `/api/` e procure em **Request Headers** (Cabeçalhos de solicitação).

```bash
mdcli auth login --manual
```

Serão pedidos o `Mdapikey`, o `Mduid` e o bearer token (o valor de `Authorization` sem o `Bearer `). Esse método não automatiza um navegador, então funciona mesmo onde os outros são bloqueados.

### 1Password

```bash
mdcli auth login --item "My Meu Dinheiro"
```

O nome do item é salvo e reutilizado nos logins seguintes. Se você rodar `mdcli auth login` sem `--item` e ainda não houver item salvo, o nome será pedido, com `MeuDinheiroWeb` como padrão.

### Login pelo navegador

Abre o Chrome ou o Edge (o que estiver instalado) para você fazer login manualmente:

```bash
mdcli auth login --browser
```

A página de login é protegida pelo Cloudflare, que pode rejeitar logins vindos de um navegador automatizado. Se aparecer "Falha na verificação", use `--session` ou `--manual`.

### Solução de problemas

```bash
mdcli auth doctor
```

Verifica se os perfis do Chrome, do Edge e do Firefox existem e podem ser lidos, se o 1Password CLI está instalado e se você está autenticado no momento.

Quando a API rejeita as credenciais salvas, a CLI tenta de novo com o método do seu último login. Para logins manuais e pelo navegador, ela pede que você rode `mdcli auth login` de novo.

### Verificar status

```bash
mdcli auth status
```

Mostra o status da sua autenticação, incluindo o método usado (sessão do navegador, 1Password etc.).

### Logout

```bash
# Remove a sessão salva
mdcli auth logout

# Também apaga o item do 1Password e a chave do 2Captcha salvos
mdcli auth logout --all
```

## Uso

### Identificando contas, categorias e tags

`--account`, `--category` e `--tag` aceitam três formas, tentadas nesta ordem:

1. **ID numérico** — ex.: `--account 201`.
2. **Alias** — um nome curto que você associou a um ID com `mdcli accounts alias add`. Fica salvo localmente em `~/.config/mdcli/mdcli.config.json`.
3. **Nome exato** — o nome real da entidade, como mostrado por `mdcli accounts list`, comparado sem diferenciar maiúsculas de minúsculas.

Quando a mesma string corresponde a um alias e a um nome, o alias vence, então seus atalhos sempre têm prioridade. As três formas são conferidas na lista atual da API, a mesma regra para contas, categorias e tags:

- Um ID ou alias que a lista não tem é recusado (`Nenhuma conta corresponde a "999". Veja: mdcli accounts list`).
- Um nome de duas ou mais entidades ativas é recusado com os IDs, para você escolher um (`O nome "Mercado" é de mais de uma tag (504, 505): informe o ID.`). Se só uma das homônimas está ativa, ela vence.
- Ao gravar (criar ou alterar lançamento, `--parent`, `--move-to`, orçamento, import), uma entidade inativa é recusada, como no app web, que só oferece as ativas. Nos filtros (`entries list -a/-c/-g`, `--exclude-category`) ela vale, porque lançamentos antigos a mantêm.

```bash
# Autentica (por padrão, extrai a sessão do Chrome)
mdcli auth login

# Ou use o 1Password
mdcli auth login --item "My Meu Dinheiro"

# Lista as contas com os saldos da web: confirmado e previsto no último dia do
# mês atual, como os painéis "Saldos de caixa" e "Saldos das contas". A coluna
# "Bank statement" é o saldo do último extrato do banco, que pode estar
# desatualizado. Cartões, carteiras de investimento, contas inativas (não
# encerradas), contas em outra moeda que não a selecionada na web e contas
# restritas ao usuário ficam sem saldo.
mdcli accounts list --active

# Saldos ao fim de outro dia
mdcli accounts list --at 2026-10-16

# --json: balance (confirmado), projectedBalance (previsto), balanceDate,
# bankBalance e bankBalanceDate (último extrato); balance é null sem saldo na
# web. Até a v2026.10.25-2, balance era o saldo do último extrato.
mdcli accounts list --json

# Lista os tipos de conta aceitos por --type
mdcli accounts types

# Cria uma conta (--type aceita o ID ou o nome mostrado em "accounts types")
mdcli accounts create --name "Conta Teste" --type "Conta Corrente" --bank teste --balance 0

# Campos do formulário "Nova conta" da web: data do saldo inicial (padrão:
# ontem, como na web), Credor/Devedor (--balance negativo também é devedor) e
# "Considerar saldo" (available = disponível, future = no futuro, fixed =
# imobilizado; padrão: o do tipo, senão disponível; não vale para cartões)
mdcli accounts create --name "Empréstimo" --type "Conta Corrente" --balance 500 --debtor --balance-date 2026-10-01 --liquidity future

# --currency escolhe a moeda pelo ID (padrão: a moeda padrão do usuário, como na
# web); também no update. Os valores aparecem no símbolo da moeda de cada conta
mdcli accounts create --name "Conta em outra moeda" --type "Conta Corrente" --currency <id>

# Atualiza uma conta (só os campos informados são alterados)
mdcli accounts update 201 --name "Conta Teste PF"

# --balance mantém o sinal atual (como o Credor/Devedor da web), salvo um valor
# negativo, que é devedor; --debtor ou --creditor sozinhos só trocam o sinal do
# saldo inicial
mdcli accounts update 201 --balance 123.45 --balance-date 2026-01-01
mdcli accounts update 201 --debtor

# Tira do patrimônio ou volta a incluir
mdcli accounts update 201 --hide-net-worth
mdcli accounts update 201 --show-net-worth

# Arquiva (desativa) ou reativa uma conta; --close também encerra a conta
mdcli accounts update 201 --inactive
mdcli accounts update 201 --inactive --close
mdcli accounts update 201 --active

# Exclui uma conta (pede confirmação)
mdcli accounts delete 201

# --dangerously-skip-confirmation pula a confirmação (para scripts); vale para todo delete
mdcli accounts delete 201 --dangerously-skip-confirmation

# Com "Senha para exclusão de cadastros" ligada nas configurações, excluir conta,
# categoria ou tag pede a senha do Meu Dinheiro no lugar do y/N, como o web, e só
# exclui se a API a aceitar; --dangerously-skip-confirmation não pula a senha. Sem
# terminal, a senha é a primeira linha do stdin (nunca um argumento):
printf '%s\n' "$SENHA" | mdcli tags delete 501

# Cria um alias para acesso rápido
mdcli accounts alias add --id 201 --name principal

# Lista, troca ou remove aliases (salvos só neste computador)
mdcli accounts alias list
mdcli accounts alias update --id 201 --name carteira
mdcli accounts alias rm --name carteira

# Categorias e tags têm os mesmos comandos de alias
mdcli categories alias add --id 12345 --name food
mdcli categories alias list --json
mdcli categories alias update --id 12345 --name comida
mdcli categories alias rm --id 12345
mdcli tags alias add --id 678 --name viagem
mdcli tags alias list
mdcli tags alias update --id 678 --name trip
mdcli tags alias rm --name trip

# Sem --account, list e summary usam todas as contas ativas, cartões incluídos
# (as mesmas de `mdcli accounts list --active`). Com --account, só as contas pedidas.
mdcli entries summary
mdcli entries list --from 2026-11-01 --to 2026-11-30

# Lista lançamentos usando o alias
mdcli entries list --account principal --from 2024-01-01 --to 2024-01-31

# Lista lançamentos usando o nome exato da conta (sem diferenciar maiúsculas de minúsculas)
mdcli entries list --account "Conta Teste - Conta Corrente" --from 2024-01-01 --to 2024-01-31

# O Meu Dinheiro carrega lançamentos até 2031-12-31; um --to posterior é recusado
# antes de qualquer requisição. Erros vão para o stderr com código de saída 1; com
# --json eles também são JSON ({"error": "..."}), então o stdout só contém o resultado.
mdcli entries list --account principal --from 2026-11-01 --to 2031-12-31 --json

# Sem --account, se a fatura de um cartão falha, list e summary avisam no stderr e
# mostram o resto: saem com 0 se sobrou algum lançamento e com 1 se não sobrou nenhum.
# Com --account, a falha da fatura derruba o comando (stderr, código de saída 1).
mdcli entries summary

# Exporta lançamentos para CSV (todas as páginas, com nomes de conta, categoria,
# conta da transferência e tags, datas efetiva/de competência, repetição,
# observações e número do documento; date é a data prevista, a que --from/--to filtram)
mdcli entries list --account principal --from 2026-01-01 --to 2026-03-31 --csv > entries.csv

# As compras de um cartão de crédito, lidas das faturas que vencem no período (a
# listagem do extrato deixa as compras no cartão de fora); datadas pelo vencimento
# da fatura, com a data da compra em competenceDate
mdcli entries list --account <cardId> --from 2026-10-01 --to 2026-12-31 --json

# Conta corrente sem a projeção da fatura do cartão (tipo invoice, sem ID) que a
# API adiciona para cada cartão pago por ela; também no summary
mdcli entries list --account principal --from 2026-11-01 --to 2026-11-30 --no-invoices

# Só parcelados e séries fixas (o filtro Repetição do app web);
# também no summary. Valores: single, installment, fixed
mdcli entries list --account principal --repetition installment,fixed

# Filtra por status (pending, confirmed, reconciled, scheduled) ou busca por palavras-chave;
# também no summary
mdcli entries list --account principal --status pending
mdcli entries list --account principal --keywords "mercado"

# Todos os campos de um lançamento; --json é o formato da listagem, --raw a resposta da API.
# O ID em texto de um agrupado (ex.: 4242GL2026-10-08), que o entries list mostra, não é aceito
# aqui, nem em update e delete: abra o agrupado no app web
mdcli entries show 12345
mdcli entries show 12345 --raw

# Um campo que a API mandar em formato inesperado não vira gravação errada: o comando para
# antes de gravar e diz o campo, o esperado e o recebido. Nas leituras, o campo que só é
# exibido aparece como Desconhecido ("unknown" no --json e no --csv), com um aviso no stderr;
# o que filtra, agrupa ou entra numa soma para o comando, para não dar um resultado errado.

# Receitas x despesas por categoria no mês atual (transferências ficam de fora). Como na
# web, o total da categoria pai soma as subcategorias, listadas abaixo dela; o total geral
# conta cada lançamento uma vez. No --json, own é o valor próprio da categoria (sem as
# subcategorias) e parent, a key da categoria pai; no --csv, as colunas own_* e parent (nome)
mdcli entries summary --account principal,conta
mdcli entries summary --account principal,conta --by category --json

# Mês a mês em um trimestre, ou por conta; --json/--csv também funcionam aqui
mdcli entries summary --account principal --from 2026-01-01 --to 2026-03-31 --by month
mdcli entries summary --account principal,conta --by account --include-transfers

# Deixa categorias (e suas subcategorias) de fora, ex.: uma fatura de cartão paga
# pela conta corrente, que contaria em dobro as compras já lançadas no cartão
mdcli entries summary --account principal,conta --exclude-category "Pagamento de cartão"

# Visão de caixa ou da competência, como nos relatórios da web; accrual exige a
# visão da competência ligada na conta, e no --by month agrupa pela data de competência
mdcli entries summary --account principal --by month --regime accrual

# Evolução por Categoria, como no relatório da web: uma linha por categoria (subcategorias
# somadas no pai), uma coluna por mês, Média e Total, com receitas e despesas em blocos separados.
# Sem --from/--to, os últimos 12 meses com o atual. Média = Total dividido por todos os meses do
# período: mês sem lançamento conta como zero, e o atual e os futuros contam inteiros, com os
# pendentes e agendados. Sem --account, entram todas as contas, inclusive as inativas; os outros
# --by somam só as contas ativas, então o total deles pode ser diferente deste. Sem --regime,
# visão de caixa. No --json, key e parent são os IDs da categoria e do pai e own é o valor
# próprio; no --csv, as colunas category_id, parent_id e own_*
mdcli entries summary --by category-month
mdcli entries summary --by category-month --from 2026-01-01 --to 2026-12-31 --regime accrual --csv > evolucao.csv

# Cria um lançamento. O tipo (-T, despesa por padrão) e a categoria têm de
# combinar: a web só lista categorias do tipo do lançamento, então uma
# categoria de outro tipo é recusada antes de chamar a API
mdcli entries create --account principal --description "Groceries" --value 150 --category food

# Tags e observações (--tags aceita IDs, aliases ou nomes)
mdcli entries create --account principal --description "Groceries" --value 150 --category food --tags food --notes "Compra do mês"

# Uma compra no cartão vai para a fatura aberta (ou --invoice YYYY-MM); o ID
# impresso é o do lançamento na fatura, que serve para update/show/delete
mdcli entries create --account <cardId> --description "Voo" --value 900 --category travel

# Cria um lançamento usando o nome da conta em vez de um alias
mdcli entries create --account "Conta Teste" --description "Groceries" --value 150 --category food

# Transferência entre duas contas (--account é a origem); a categoria padrão é
# a categoria de transferência do sistema, como no app web. Transferências que
# saem de um cartão de crédito, ou entre moedas, ainda não são suportadas.
mdcli entries create --account principal --type transfer --to-account conta --description "Reserva" --value 500

# Pagamento de fatura: o cartão em --to-account. Como no app web, a categoria é a
# de pagamento de cartão e a fatura é a do próximo vencimento a partir de --date.
# Se o pagamento já está agendado no Meu Dinheiro, ele fica em dobro
mdcli entries create --account principal --type transfer --to-account <cardId> --description "Fatura" --value 900

# Transferência ligada a uma meta de economia ativa (ID): aporte quando a conta
# de destino é da meta, resgate quando é a de origem. --dry-run mostra o
# payload e não grava nada.
mdcli entries create --account principal --type transfer --to-account reserva --description "Aporte" --value 200 --savings-goal 8 --dry-run

# Parcelado: 1200 dividido em 10 parcelas mensais; a primeira absorve o centavo
# do arredondamento. --per-installment faz de --value o valor de cada parcela,
# --repeat/--frequency definem o intervalo, --first-installment o número inicial.
mdcli entries create --account principal --description "Notebook" --value 1200 --category tech --installments 10

# Série fixa a cada 2 meses, 6 vezes (--frequency e --times podem ser combinados)
mdcli entries create --account principal --description "Academia" --value 90 --category gym --repeat monthly --frequency 2 --times 6

# Pendente (Confirmado desligado, ainda sem data efetiva). A API o mostra como
# pendente até hoje e como agendado para uma data futura.
mdcli entries create --account principal --description "IPVA" --value 800 --category car --date 2027-01-20 --pending

# Confirmado, mas não conciliado (sem flag de status, o create concilia).
# Compras no cartão de crédito sempre ficam não conciliadas na fatura.
mdcli entries create --account principal --description "Feira" --value 30 --category food --confirmed

# Campos das configurações de utilização: número de documento, contato, centro,
# forma de pagamento e projeto (os quatro últimos por ID), e a data de competência
# fora de cartão. São opcionais; o create só os exige quando as configurações da
# conta marcam o campo como obrigatório (veja mdcli settings), e recusa uma
# categoria pai quando elas exigem subcategoria. A checagem vem antes de gravar.
mdcli entries create --account principal --description "Feira" --value 30 --category food --document NF-7 --contact 5 --cost-center 6 --payment-method 8 --project 7 --accrual-date 2026-01-31

# Atualiza um lançamento (só os campos informados são alterados). -T define o
# tipo, e com ele o sinal do valor (receita positiva, despesa negativa) e o
# estorno, como no app web; -c tem de ser do mesmo tipo, e trocar -T num
# lançamento cuja categoria é de outro tipo pede -c do novo tipo junto
mdcli entries update 12345 --value 200 --category food

mdcli entries update 12345 --tags food --notes "Ajustado"

# Volta um lançamento confirmado para pendente (limpa a data e o valor
# efetivos); --confirmed o confirma de novo, --reconciled o concilia
mdcli entries update 12345 --pending

# Desfaz uma conciliação errada, como desligar Conciliado na web: o lançamento
# volta a confirmado, com a data e o valor efetivos (uma compra no cartão volta a
# não conciliada). Recusa um lançamento que não está conciliado; numa série, vale
# o --scope. Se a importação vincular a transação ao mesmo lançamento de novo, rode
# entries import run com --auto-link never
mdcli entries update 12345 --unreconcile

# Atualiza uma transferência por qualquer um dos lados do par - os dois mudam juntos.
# Uma transferência não pode virar despesa nem receita, e um lançamento comum não
# vira transferência (crie com entries create -T transfer --to-account)
mdcli entries update 12345 --value 200

# Série recorrente (fixa ou parcelada): por padrão só esta ocorrência muda, e ela
# sai da série (um aviso no stderr informa isso). Uma ocorrência pendente ou
# agendada continua não confirmada, a menos que você passe --confirmed ou --reconciled.
mdcli entries update 12345 --date 2027-01-25 --scope this
# Esta ocorrência e as seguintes; as anteriores não são alteradas
mdcli entries update 12345 --date 2027-01-25 --scope following

# Muda a conta (ID, alias ou nome, como no create); numa série, junto com --scope.
# Passar a conta atual não é erro: o lançamento é salvo como está, como na web.
# Conta inativa é recusada (a web não a oferece).
mdcli entries update 12345 --account conta --scope following
# Para um cartão de crédito, como na web: a compra vai para a fatura da data do
# lançamento (ou de --date) contada a partir do próximo vencimento do cartão
# (uma data anterior cai na próxima fatura), sem data efetiva, no plástico do
# lançamento se ele for desse cartão, senão no titular. Ao sair do cartão, uma compra não conciliada fica pendente
# na data da compra. Lançamentos de fatura fechada não mudam de conta (a web
# também bloqueia).
mdcli entries update 12345 --account <cardId>
# Transferência: --account muda a origem e --to-account o destino; as duas
# contas têm de ser diferentes, e nenhuma pode ser cartão de crédito, nem antes nem
# depois da mudança (o pagamento de fatura só muda de conta na web)
mdcli entries update 12345 --to-account reserva

# Exclui um lançamento
mdcli entries delete 12345

# Exclui esta ocorrência de uma série recorrente e as seguintes
# (o "Neste e em todos na sequência" do app web); o padrão é --scope this
mdcli entries delete 12345 --scope following

# Importação do banco (Open Finance), como o botão Importar da web: lista as
# transações bancárias de uma conta conectada com a categoria sugerida pelo
# servidor (regras aprendidas e, no plano pago, IA), os duplicados e os
# lançamentos que podem ser conciliados. Só lê. Sem --since, carrega o que a
# conexão informa como novo; sem isso, o extrato desde a data do último extrato
# da conta (no máximo 90 dias atrás). O prefixo identifica cada transação nos
# comandos seguintes, como o de um commit no git. Como o aviso do app web, o
# list e o run avisam no stderr quando o extrato pode estar incompleto: a conexão
# está OUTDATED, não foi atualizada hoje, terminou a última execução com
# problema (ex.: PARTIAL_SUCCESS) ou está com a sincronização suspensa
mdcli entries import list --account principal
mdcli entries import list --account principal --since 2026-10-01 --json

# Amplia a busca de lançamentos para conciliar (o "Alterar busca" da web; o
# padrão é o período do extrato ±2 dias). Num cartão, os candidatos são a fatura
# inteira do próximo vencimento e as faturas já fechadas em que caem as compras
# do extrato, então uma compra já conciliada numa fatura fechada não volta como
# nova; um cartão sem próximo vencimento não importa.
# Uma transação já conciliada com vários lançamentos aparece como já conciliada, com
# a ação skip: o Meu Dinheiro troca os lançamentos por um agrupado de mesma data e valor,
# com ID em texto (ex.: 4242GL2026-10-08, "conciliatedGroup" no --json), que não pode
# ser vinculado de novo. Se a correspondência com o agrupado está errada, importe só essa
# transação com --ids e --auto-link never; o resto do lote, em outra execução, mantém o
# vínculo automático. Não deixe never como preferência fixa: o que já foi registrado
# volta a aparecer como novo.
# Se existe um agrupado não conciliado de mesma data e valor, o list e o run só avisam no
# stderr ("unreconciledGroups" no --json): a transação continua nova, e importá-la pode
# duplicar o que o agrupado registra
mdcli entries import list --account principal --search-from 2026-10-01 --search-to 2026-10-20

# Importa transações escolhidas pelo prefixo, todas na mesma categoria;
# --reject marca outras como não importadas. Pede confirmação (y/N), e
# --dry-run mostra o que seria feito sem gravar nada
mdcli entries import run --account principal --ids 1a2b3c4d,5e6f7a8b --category food --dry-run
mdcli entries import run --account principal --ids 1a2b3c4d --category food --reject 9c0d1e2f --yes

# --include-duplicates importa também as transações que o servidor marcou como duplicadas;
# --search-from/--search-to ampliam a busca de conciliação, como no list
mdcli entries import run --account principal --ids 1a2b3c4d --category food --include-duplicates --search-from 2026-10-01 --search-to 2026-10-20 --yes

# A conciliação segue a preferência salva no app web. --overwrite liga a
# sobrescrita só nesta execução (atualiza contato, categoria, centro de custo,
# projeto, tags e número do documento dos lançamentos vinculados não
# conciliados) e --no-overwrite desliga; --fill-description preenche a
# descrição vazia dos vinculados e --no-fill-description desliga. Nada é
# gravado de volta na preferência. Com ou sem a sobrescrita, o lançamento vinculado
# fica com o valor do banco: num cartão, onde os valores podem ser diferentes, o run
# mostra o valor antes e depois e avisa quando ele muda
mdcli entries import run --account principal --ids 1a2b3c4d --category food --overwrite --fill-description --yes

# As preferências de importação do app web também valem: o modo da conciliação
# automática (nunca, mesma data, até ±1 dia, até ±2 dias), a classificação por
# regra, a sugestão por IA e "Salvar descrição original como Observações".
# Flags trocam cada uma só nesta execução, sem gravar a preferência:
# --auto-link never|same-day|1-day|2-days, --rules/--no-rules, --ai/--no-ai
# (list e run) e --notes-from-description/--no-notes-from-description (run).
# O --dry-run mostra cada valor e de onde veio (preferência, flag ou padrão).
# Com never, como no app web, nada é vinculado nem marcado como já conciliado, e a
# listagem volta a oferecer o que já foi conciliado: confira antes de importar
mdcli entries import run --account principal --ids 1a2b3c4d --category food --auto-link same-day --no-ai --dry-run

# Uma ação por transação (import, conciliate, skip, reject) num arquivo JSON,
# com o "since" da listagem que mostrou as transações e os candidatos:
# {"since": "2026-10-01", "transactions": [{"id": "1a2b3c4d", "action": "conciliate", "entry": 12345}]}
mdcli entries import run --account principal --plan plan.json --yes
# Além de "id" e "action", cada ação usa estas chaves (o --help do run traz a
# mesma lista): import: category (obrigatória), value, description,
# transferAccount, notes, tags; conciliate: entry ou entries, notes; skip e
# reject: nenhuma
# Atenção: sem "since" no plano e sem --since no run, o run recarrega o extrato
# padrão, que pode não ser o da listagem que produziu os candidatos; a janela de
# busca fica mais estreita e um lançamento que a listagem sugeriu deixa de ser
# candidato. A recusa diz a janela que o run usou.
# A saída de "entries import list --json" já é um plano válido: edite action,
# category, value, description ou entry e passe o arquivo para --plan.
# O plano leva o --since da listagem: o run carrega o mesmo extrato. Um --since
# no run sobrepõe o do plano; sem os dois, o run mantém o padrão (o resumo da
# conexão e, sem ele, o extrato desde a data do último extrato da conta, no
# máximo 90 dias atrás). Do mesmo jeito, o run busca os candidatos na janela
# "search" do plano ({"from": ..., "to": ...}), e --search-from/--search-to no
# run sobrepõem cada lado; sem os dois, a janela é o período do extrato ±2 dias.
# Num cartão não há janela: o run recusa --search-from/--search-to e um "search"
# do plano com datas, e a recusa diz qual dos dois tirar.
# Uma linha import sem categoria (nem a regra nem a IA sugeriram uma) faz o plano
# inteiro ser recusado.
# Transferência: "transferAccount" (ID, alias ou nome da outra conta) importa a
# linha como transferência, com uma categoria de transferência. Quando a regra
# do app web marca a transação como transferência, a listagem já traz a conta
# da regra em "transferAccount" (valor positivo entra dessa conta, negativo sai
# para ela). Moedas diferentes ficam de fora, como no entries create
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "Transferência", "transferAccount": "reserva"}]}
# Pagamento de fatura: uma saída (valor negativo) no extrato da conta que paga,
# com o cartão em "transferAccount", entra como pagamento da fatura, como na web.
# Se o pagamento já está agendado no Meu Dinheiro, feche a fatura (cards invoice
# close) e use conciliate, senão ele fica em dobro. Entrada vinda de um cartão e
# transferência no extrato do próprio cartão são recusadas: use a web
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "Pagamento de cartão", "transferAccount": "<cardId>"}]}
# Observações: "notes" troca as observações da linha (import ou conciliate);
# "notes": "" apaga as que a preferência "Salvar descrição original como
# Observações" copiaria. Como no app web, as de um conciliate só vão com essa
# preferência ligada (ou --notes-from-description); sem ela, o plano é recusado
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "food", "notes": "Presente"}]}
# Tags: "tags" (lista de IDs, aliases ou nomes) troca as tags que a regra
# sugeriu num import; [] apaga. Tag desconhecida ou inativa recusa o plano.
# Num conciliate o app web envia as tags da própria transação, então "tags" é
# recusado ali
# {"transactions": [{"id": "1a2b3c4d", "action": "import", "category": "food", "tags": ["viagem", 12]}]}
# Vários lançamentos numa transação (o "agrupar" do app web): "entries" lista 2
# ou mais lançamentos da janela de busca cuja soma é o valor do banco; uma soma
# diferente recusa o plano
# {"transactions": [{"id": "1a2b3c4d", "action": "conciliate", "entries": [12345, 12346]}]}

# Ou no $EDITOR, no estilo do git rebase -i: uma linha por transação
# (<comando> <prefixo> <data> <valor> <categoria> | <descrição>). Um erro reabre
# o editor com a mensagem; apagar todas as linhas cancela. Uma transferência
# leva a outra conta depois da categoria: <categoria> -> <conta>. Uma linha
# "notes: <texto>" logo abaixo de um import ou conciliate troca as observações,
# e "tags: <tag>, <tag>" abaixo de um import troca as tags. Um conciliate com
# vários IDs separados por vírgula (conciliate <prefixo> 12345,12346 ...) agrupa
mdcli entries import run --account principal --edit

# Lista as conexões bancárias e as contas ligadas a cada uma, com o status da
# conexão, o da última execução e a descrição do banco (ex.: UPDATED
# (PARTIAL_SUCCESS)) e a última atualização. Uma conta cujas transações o banco
# não deixa carregar aparece como "Sincronização suspensa". O --json traz também
# executionStatus, statusDescription, lastUpdatedAt, nextUpdateAt, o conector e,
# por conta, canLoadTransactions. Uma conexão UPDATING cuja última sincronização
# terminou há 36 horas ou mais ganha um aviso de que parece presa, com a próxima
# tentativa automática, se houver; enquanto ela sincroniza não há ação disponível
mdcli sync list

# Pede a atualização (sync) da conexão de uma conta, ou de todas. Cada conector
# aceita no máximo 3 por dia, por isso pede confirmação. A CLI espera pelo status
# final (padrão: 120s, --timeout <segundos>) mostrando o progresso, termina com
# o status final e sai com código 1 se ainda estiver UPDATING no limite. Um
# status final cuja execução não foi SUCCESS avisa que terminou com problemas.
# --timeout 0 só pede a sincronização e imprime o estado atual. Uma conexão que
# já está UPDATING não recebe outro pedido, como no app web: com "all" ela fica
# de fora, com um aviso; se não sobrar nenhuma, o comando sai com código 1.
mdcli sync run principal
mdcli sync run all --yes --timeout 300
mdcli sync run principal --timeout 0

# Lista os cartões de crédito (o --json tem limit, dueDay, nextDueDate, nextClosingDate,
# closingDaysBeforeDue e paymentAccountId; sem saldo, que não significa nada
# para um cartão). dueDay/nextDueDate/nextClosingDate null: a API não tem o próximo
# vencimento e a CLI conta as faturas da primeiraFatura (veja docs/cards-json.md)
mdcli cards list --active

# Mostra uma fatura do cartão de crédito (por padrão, a atual/próxima): o resumo
# que o web mostra (vencimento e fechamento, fatura anterior, pago, pagamentos
# agendados, despesas, receitas, total, a pagar, conciliado/não conciliado, limite,
# disponível) e depois os itens pela data da compra. Linhas que a API não envia ficam de fora.
mdcli cards invoice --account <cardId> --month 2026-02

# Mostra uma fatura do cartão de crédito usando o nome exato do cartão
mdcli cards invoice --account "Cartão Teste" --month 2026-02

# No --json (um array de itens), date é o vencimento da fatura, a mesma data que
# entries list --json mostra para o item; purchaseDate é quando foi comprado,
# dueDate repete date e competenceDate vem junto
mdcli cards invoice --account <cardId> --month 2026-02 --json

# Só o resumo, sem a tabela de itens
mdcli cards invoice --account <cardId> --month 2026-02 --summary

# Resumo e itens em um único objeto JSON: { "invoice": {...}, "entries": [...] }.
# invoice tem id (só faturas fechadas), closed, dueDate, closingDate,
# previousInvoice, paid, scheduledPayments, expenses, income, total, toPay,
# reconciled, unreconciled, limit e available. Os valores são em R$ com os sinais
# da API (reconciled/unreconciled são R$, não contagens); um campo que a API não
# envia vem null. entries é o mesmo array que o --json imprime sozinho.
mdcli cards invoice --account <cardId> --month 2026-02 --json --summary

# Fecha a fatura atual do cartão, como "Fechar fatura" no web (grava na conta). Agenda o
# pagamento do que falta pagar (total menos os pagamentos já agendados) a partir da conta de
# pagamento do cartão, no vencimento; --from, --date e --no-payment mudam isso. Só depois de
# fechada o pagamento da fatura vira candidato de conciliação do Pix no entries import.
# --dry-run mostra o que seria gravado; --json exige --dangerously-skip-confirmation.
mdcli cards invoice close --account <cardId> --dry-run

# Reabre a última fatura fechada (ou a de --month), como "Reabrir fatura" no web
mdcli cards invoice reopen --account <cardId>

# Mostra as próximas parcelas de um cartão
mdcli cards future --account <cardId>

# Lista só as categorias de despesa
mdcli categories list --type expense

# Cria uma categoria e depois uma subcategoria (herda o tipo da categoria pai)
mdcli categories create --name "Pets" --type expense
mdcli categories create --name "Vet" --parent "Pets"

# Renomeia, arquiva ou reativa uma categoria
mdcli categories update 12345 --name "Pet care"
mdcli categories update 12345 --inactive

# Muda a categoria pai ("Subcategoria de" no web) ou, com --no-parent, volta ao nível
# superior. Pede confirmação; --yes pula, e --json exige --yes. Como no web, a categoria
# pai é outra de nível superior do mesmo tipo, e quem tem subcategorias não vira uma.
mdcli categories update 12345 --parent "Pets"
mdcli categories update 12345 --no-parent --yes

# Em JSON, parent é o ID da categoria pai (null no nível superior)
mdcli categories list --json

# Exclui uma categoria; seus lançamentos vão para --move-to (precisa ser do mesmo tipo).
# Categorias com subcategorias precisam ter essas removidas antes.
mdcli categories delete 12345 --move-to "Outros"

# Metas do período (despesa, receita e investimento): meta, confirmado, projetado, falta e excedente.
# O padrão é o mês atual e o regime cash (caixa). --month não combina com --from ou --to.
# accrual exige a visão da competência ligada na conta, como no entries summary.
mdcli budget
mdcli budget --month 2026-11
mdcli budget --from 2026-11-01 --to 2026-11-30 --regime accrual --json

# Define ou remove a meta de uma categoria. O valor vai com o sinal que a leitura mostra
# (despesa negativa, receita positiva). Pede confirmação. --dry-run não grava.
# Remover grava 0, e a leitura seguinte deixa de mostrar a linha.
# Limites: grava só os meses de --month a --until e não sobrescreve as metas dos meses
# seguintes; cobre no máximo 600 meses; só define meta de categoria de despesa ou
# receita (não grava a meta geral nem a de investimento).
mdcli budget set --category Alimentação --value -800 --month 2026-11
mdcli budget set --category 20 --value 4500 --month 2026-11 --until 2026-12 --dry-run
mdcli budget remove --category Alimentação --month 2026-11

# Fluxo de caixa, como no relatório do web: entradas, saídas, resultado e saldo acumulado por
# período, a partir do saldo das contas na véspera (saldo anterior). O padrão é o mês atual, dia a dia.
# --by aceita day, month ou year; sem ele, o CLI escolhe como o web, pelo tamanho do período.
# Os lançamentos agendados e as faturas projetadas entram, então os meses futuros são projeção.
# As compras do cartão não contam uma a uma: só a fatura, ou o pagamento dela, sai da conta.
# Os pendentes (vencidos e não confirmados) só entram com --pending, como no web.
mdcli cashflow
mdcli cashflow --from 2026-11-01 --to 2027-01-31 --by month
mdcli cashflow --month 2026-11 --pending --json

# Metas de economia (só leitura): objetivo, prazo, saldo, a realizar, progresso e aplicação
# mensal ideal (juros compostos pela taxa da meta, como no web). Sem meses restantes, a
# aplicação ideal é o que falta; o valor do web (o objetivo inteiro) vai em
# webIdealMonthlyContribution no --json. --all inclui as metas inativas.
mdcli goals list
mdcli goals list --all --json

# Uma meta, o saldo por conta e o extrato de aportes. O padrão é o ano atual, como no web.
mdcli goals show 7
mdcli goals show 7 --month 2026-11 --json
mdcli goals show 7 --from 2026-01-01 --to 2026-06-30

# Regras de preenchimento, na ordem do web: despesa, receita, transferência e
# inativas. Mostra as palavras-chave, a categoria, a conta (origem → destino numa
# transferência; o plástico numa regra de cartão) e as tags pelo nome. O --json traz os IDs,
# os nomes (null quando o cadastro não tem mais o item) e a descrição da importação (booleano).
mdcli rules list
mdcli rules list --json

# Altera uma regra (escreve na conta): como o web, lê a regra e reenvia a regra inteira com
# as mudanças. --account troca a conta (tira o plástico se ele não for desse cartão);
# --active/--inactive ativa ou desativa; cada --keyword é uma palavra-chave e o conjunto
# substitui as atuais (vírgula é recusada). Uma palavra-chave igual à descrição da regra é
# gravada, mas não aparece na lista, como no web; o CLI avisa no stderr. Criar e excluir
# regras ainda não existe.
mdcli rules update 71 --account "Conta Teste"
mdcli rules update 71 --inactive
mdcli rules update 71 --keyword "mercado teste" --keyword supermercado --json

# Configurações de utilização da conta (só leitura), como o web as guarda: campos
# adicionais e obrigatórios, subcategoria obrigatória, visão de competência etc.
mdcli settings
mdcli settings --json

# Lista só as tags ativas
mdcli tags list --active

# Cria uma tag (a cor é opcional; o padrão é cinza)
mdcli tags create --name "Travel" --color "#FF6600"

# Atualiza uma tag (só os campos informados são alterados)
mdcli tags update 12345 --color "#00AAFF"

# Arquiva (desativa) ou reativa uma tag
mdcli tags update 12345 --inactive
mdcli tags update 12345 --active

# Exclui uma tag
mdcli tags delete 12345
```

## Desenvolvimento

```bash
scripts/verify.sh   # verificação completa: install, typecheck, lint, knip, testes, CLI de ponta a ponta
```

O `scripts/verify.sh` é a verificação oficial: o CI o executa em todo pull request e em todo push na `main`, e a proteção de branch exige que ele passe antes do merge. Ele passa quando sai com código 0 e imprime `VERIFICAÇÃO OK` como última linha.

Durante o desenvolvimento, você pode rodar as etapas individualmente:

```bash
bun run test        # suíte de testes
bun run typecheck
bun run lint
bun run knip        # arquivos, dependências e exports não usados
```

Os testes em `test/` executam a CLI real como subprocesso contra um mock local da API do Meu Dinheiro (`MDCLI_API_URL` sobrescreve a URL base da API), com `HOME` apontando para um diretório temporário. `MDCLI_CONFIG_DIR` sobrescreve o diretório de configuração; o `bunfig.toml` pré-carrega o `test/setup.ts`, que o aponta para um diretório temporário durante toda a execução, então os testes em processo também ficam isolados. Eles nunca tocam na sua configuração real, nos perfis do navegador nem na API de verdade, e verificam tanto o que a CLI imprime quanto as requisições exatas que ela envia.

## Funcionalidades

### Autenticação
| Funcionalidade | Status |
|---------|--------|
| Extração da sessão do navegador (Chrome/Edge/Firefox) | Pronto |
| Login pelo navegador (captura automática) | Pronto |
| Login automático (1Password CLI) | Pronto |
| Lembrar o último método de login | Pronto |
| Renovação automática em caso de 401 (usando o último método) | Pronto |
| Entrada manual do token | Pronto |
| Verificação de status | Pronto |
| Diagnóstico (`auth doctor`) | Pronto |
| Logout | Pronto |

### Contas
| Funcionalidade | Status |
|---------|--------|
| Listar | Pronto |
| Filtrar por ativas | Pronto |
| Saída em JSON | Pronto |
| Aliases (add/list/rm/update) | Pronto |
| Listar tipos | Pronto |
| Criar | Pronto |
| Atualizar | Pronto |
| Excluir | Pronto |
| Arquivar | Pronto |

### Categorias
| Funcionalidade | Status |
|---------|--------|
| Listar | Pronto |
| Filtrar por ativas | Pronto |
| Filtrar por tipo | Pronto |
| Saída em JSON | Pronto |
| Aliases (add/list/rm/update) | Pronto |
| Criar (incl. subcategorias) | Pronto |
| Atualizar (incl. categoria pai) | Pronto |
| Excluir (move os lançamentos para outra categoria) | Pronto |
| Arquivar | Pronto |

### Orçamento
| Funcionalidade | Status |
|---------|--------|
| Leitura do período (`budget`) | Pronto |
| Mês ou intervalo (`--month`, `--from`, `--to`) | Pronto |
| Regime caixa ou competência (`--regime`) | Pronto |
| Saída em JSON | Pronto |
| Definir meta (`budget set`) | Pronto |
| Remover meta (`budget remove`) | Pronto |

### Fluxo de caixa
| Funcionalidade | Status |
|---------|--------|
| Entradas, saídas, resultado e saldo acumulado (`cashflow`) | Pronto |
| Mês ou intervalo (`--month`, `--from`, `--to`) | Pronto |
| Agrupar por dia, mês ou ano (`--by`) | Pronto |
| Incluir pendentes (`--pending`) | Pronto |
| Saída em JSON | Pronto |

### Metas de economia
| Funcionalidade | Status |
|---------|--------|
| Listar (`goals list`, `--all` inclui inativas) | Pronto |
| Mostrar com extrato (`goals show`, `--month`, `--from`, `--to`) | Pronto |
| Saída em JSON | Pronto |
| Nome da meta em `entries show` e `entries list` | Pronto |
| Criar, editar e excluir | Fora do escopo |

### Tags
| Funcionalidade | Status |
|---------|--------|
| Listar | Pronto |
| Filtrar por ativas | Pronto |
| Saída em JSON | Pronto |
| Aliases (add/list/rm/update) | Pronto |
| Criar | Pronto |
| Atualizar | Pronto |
| Excluir | Pronto |
| Arquivar | Pronto |

### Lançamentos
| Funcionalidade | Status |
|---------|--------|
| Listar por conta | Pronto |
| Filtrar por período | Pronto |
| Filtrar por status | Pronto |
| Filtrar por tipo | Pronto |
| Filtrar por categoria | Pronto |
| Filtrar por tag | Pronto |
| Filtrar por palavras-chave | Pronto |
| Filtrar por valor | Pronto |
| Saída em JSON | Pronto |
| Exportação para CSV | Pronto |
| Todas as páginas (sem o limite de 200 lançamentos) | Pronto |
| Resumo por categoria/mês/conta | Pronto |
| Evolução por categoria, mês a mês, com Média e Total (`--by category-month`) | Pronto |
| Excluir categorias do resumo (`--exclude-category`) | Pronto |
| Suporte a alias (conta/categoria/tag) | Pronto |
| Filtrar por repetição (`--repetition single,installment,fixed`) | Pronto |
| Deixar de fora as projeções de fatura do cartão (`--no-invoices`) | Pronto |
| Compras no cartão no list/summary (lidas das faturas) | Pronto |
| Mostrar um lançamento (`entries show`, `--json`/`--raw`) | Pronto |
| Criar (único) | Pronto |
| Criar (recorrente, `--repeat`/`--frequency`/`--times`) | Pronto |
| Criar parcelado (`--installments`, `--per-installment`, `--first-installment`) | Pronto |
| Criar transferência ou pagamento de fatura (`-T transfer --to-account`) | Pronto |
| Ligar a transferência a uma meta de economia (`--savings-goal`) e simular (`--dry-run`) | Pronto |
| Status ao criar/atualizar (`-p/--pending`, `--confirmed`, `-r/--reconciled` e `--unreconcile` no update) | Pronto |
| Compra no cartão de crédito em uma fatura escolhida (`--invoice`) | Pronto |
| Atualizar | Pronto |
| Atualizar/excluir uma ocorrência da série (`--scope this\|following`) | Pronto |
| Mudar a conta (`--account`; transferência: `--account`/`--to-account`) | Pronto |
| Excluir | Pronto |

### Cartões
| Funcionalidade | Status |
|---------|--------|
| Listar | Pronto |
| Filtrar por ativos | Pronto |
| Saída em JSON | Pronto |
| Fatura (por mês) | Pronto |
| Itens da fatura com datas de vencimento, compra e competência (`--json`, `date` = vencimento) | Pronto |
| Resumo da fatura (fechamento, fatura anterior, pago, a pagar, conciliado, limite, disponível) | Pronto (texto; `--summary`; `--json --summary`) |
| Configurações do cartão no `cards list --json` (limite, datas de vencimento/fechamento, conta de pagamento) | Pronto |
| Fechar e reabrir a fatura (`cards invoice close`/`reopen`, com `--dry-run`) | Pronto |
| Parcelas futuras | Pronto |

### Importação e sincronização
| Funcionalidade | Status |
|---------|--------|
| Listar as transações bancárias de uma conta conectada (`entries import list`) | Pronto |
| Sugestões de categoria, descrição e tags do servidor (regras e IA) | Pronto |
| Duplicados e candidatos à conciliação, como a web | Pronto |
| Importar, conciliar ou rejeitar (`--ids`, `--plan`, `--edit`) | Pronto |
| Importar o pagamento de uma fatura (`--plan`/`--edit` com o cartão como outra conta) | Pronto |
| Simulação sem gravar (`--dry-run`) | Pronto |
| Listar conexões (`sync list`) | Pronto |
| Atualizar conexões (`sync run <conta\|all>`) | Pronto |
