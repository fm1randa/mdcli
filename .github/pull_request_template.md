<!--
Antes de abrir uma PR, leia `AGENTS.md`. Cada PR deve resolver um problema de raiz,
não apenas adicionar compatibilidade. Escopo pequeno, evidência de verificação.
-->

## Problema

<!-- O que estava errado ou faltando. Uma ou duas frases. Inclua comportamento esperado e passos de reprodução quando relevante. -->

## Mudança

<!-- O que mudou e por quê (causa raiz, no caso de bug). Se abrange múltiplos componentes, explique por que as mudanças são necessárias para a mesma correção. -->

## Escopo

<!-- Link para a issue resolvida (`Closes #n`). Se não há issue prévia, explique por que o escopo é pequeno e óbvio. -->
Closes #n

## Checklist

- [ ] Se a mudança introduz ou altera um termo do domínio, o `GLOSSARY.md` foi atualizado neste PR.
- [ ] Se o PR muda texto que a CLI mostra (os catálogos em `src/lib/i18n/catalog/`, que também guardam o help), seja `feat`, `fix` ou outro tipo (menos `chore(release)`), o `README.md`, o `README.en.md` ou o `GLOSSARY.md` ganhou uma linha não vazia neste PR (basta um dos três; se o `README.md` mudar, o `README.en.md` acompanha), ou o corpo traz a linha `Docs: isento — <motivo>`. O check `prova` reprova sem um dos dois.

## Verificação

<!-- Resultado observado (reprodução antes/depois, saída de `scripts/verify.sh`). "Testes passam" sozinho não basta. -->

- `scripts/verify.sh`: `VERIFICAÇÃO OK` / `VERIFICAÇÃO FALHOU`
- Reprodução antes:
- Reprodução depois:

## Raio de impacto

<!-- Obrigatório quando `bun scripts/risk.ts` classifica o PR como de risco
     (label `risco`): o que a mudança alcança, o que pode quebrar e o teste ou
     passo do `verify.sh` que prova o fato de segurança (`/blast-radius`). O
     check `prova` reprova o PR de risco sem texto aqui (pelo menos três
     palavras visíveis; `TODO` não conta). Apague a seção se o PR não é de
     risco. -->

<!-- Se o diff aceita um mutante com `// equivalent-mutant`, cole aqui cada linha
     `accepted as equivalent` que o passo `mutants` do `verify.sh` imprime. O
     check `prova` reprova o PR sem elas. -->

## Prova

<!-- Obrigatória quando o PR muda arquivos em `src/`. Rode os mesmos comandos
     contra o mock (`bun scripts/mock-api.ts`) e uma config falsa em `/tmp`,
     nunca contra uma conta real. Cole o comando e a saída em cada bloco de
     código. O check `prova` reprova o PR sem a linha `Web:` e sem os dois
     blocos preenchidos. Se o PR muda `src/` ou `bin/` e não é isento, inclua
     também a saída das 3 execuções de `bun scripts/new-tests-fail-on-main.ts
     --base <pre-fix> --files <test>`; uma execução vermelha isolada sob carga
     não prova nada (issue #235). -->

<!-- Um PR que preserva comportamento não precisa provar falha na main. O
     check `fails-on-main` é dispensado quando o título começa com `refactor`,
     `test` ou `chore`, ou quando o corpo declara a isenção com um motivo:
     `Fails-on-main: isento — <motivo>`, sozinha na linha. O título não basta
     quando o diff muda os catálogos de texto (`src/lib/i18n/catalog/`) ou apaga
     um teste (renomear conta): aí só vale a linha no corpo. O summary do check
     repete o motivo. -->

<!-- Paridade com a web (AGENTS.md, item 9): cite o trecho do bundle
     `$HOME/.mdcli-team/ref/mdb.js` que mostra o comportamento, ou escreva
     `Web: sem equivalente na web`. Se o PR lê um dado novo da API (um GET
     novo em `src/`), uma linha `Web:` nomeia o caminho do endpoint com o
     trecho em que o web lê esse dado: a fonte, não só a regra (#429). -->
Web:

### Antes (main)

<!-- Cole o comando e a saída na `main`, num bloco de código. -->

### Depois (branch)

<!-- Cole o comando e a saída na branch, num bloco de código. -->

<!-- Se usou um agente, finalize com o modelo e o harness (a ferramenta de agente) que fizeram o trabalho. -->
- Modelo: <!-- ex.: cliproxy/frontier, opencode/deepseek-v4.1-flash-free, claude-opus -->
- Harness: <!-- ex.: claude code, opencode, pi, t3/claude code, t3/opencode -->
