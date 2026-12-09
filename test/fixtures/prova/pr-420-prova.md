## Prova

Web: mdb.js 22106-22116 (checagem dos obrigatórios):
```js
var wt = b.configUtilizacao;
if (!lt.detalhes) {
  if (lt.tipo != "t" && ((wt.contatosO && !lt.contato) || (wt.centrosO && !lt.centro) || (wt.projetosO && !lt.projeto))) return !1;
  const _t = p.get("contas", lt.conta, !0).tipo == "CARTAOCREDITO";
  if (wt.formasO && !lt.forma && !_t) return !1;
}
```
e mdb.js 12100-12108 (subcategoria obrigatória esconde as categorias pai):
```js
const L = c.utilizacao.subcategoriasObr, R = _.tipo == "r" || _.tipo == "d";
if (h.tipo == "categorias" && R && L && y().isUndefined(_.pai)) return !1;
```

Comandos contra `bun scripts/mock-api.ts` com config falsa em `/tmp` (`MDCLI_TODAY=2026-01-10`).

### Antes (main)

```
$ mdcli settings --json
error: unknown command 'settings'
(exit 1)

$ mdcli entries create -a 201 -d Feira -v 30 -c 11 -D 2026-01-05 --document NF-7 --contact 5 --cost-center 6 --payment-method 8 --project 7 --accrual-date 2025-12-31 --dry-run
error: unknown option '--document'
(exit 1)

$ mdcli entries create -a 202 -d Voo -v 10 -c 10 -D 2026-01-05 --accrual-date 2025-12-31
error: unknown option '--accrual-date'
(exit 1)

```

### Depois (branch)

```
$ mdcli settings --json
{
  "contatos": true,
  "centros": true,
  "formas": true,
  "projetos": false,
  "tags": true,
  "ndocumento": true,
  "observacoes": true,
  "dataCompetencia": false,
  "dataCompetenciaUltimoMes": false,
  "ndocumentoO": false,
  "contatosO": false,
  "centrosO": false,
  "formasO": false,
  "projetosO": false,
  "subcategoriasObr": false,
  "visaoCompetencia": false,
  "pendentesPresente": true,
  "moeda": 1
}
(exit 0)

$ mdcli entries create -a 201 -d Feira -v 30 -c 11 -D 2026-01-05 --document NF-7 --contact 5 --cost-center 6 --payment-method 8 --project 7 --accrual-date 2025-12-31 --dry-run
{
  "descricao": "Feira",
  "tipo": "d",
  "status": {
    "confirmado": true,
    "conciliado": true
  },
  "exibirCp": true,
  "exibirCr": true,
  "automatico": false,
  "lembrete": 0,
  "anexos": [],
  "#": null,
  "conta": "201",
  "inicio": "2026-01-01",
  "fim": "2026-01-31",
  "i": "m",
  "valor": -30,
  "data": "2026-01-10T16:13:26.915Z",
  "base": null,
  "categoria": 11,
  "metaEconomia": null,
  "observacoes": "",
  "tags": [],
  "transferencia": false,
  "conciliado": true,
  "dataEfetiva": "2026-01-05",
  "ndocumento": "NF-7",
  "contato": 5,
  "centro": 6,
  "forma": 8,
  "projeto": 7,
  "dataCompetencia": "2025-12-31",
  "dataPrevista": "2026-01-05",
  "valorEfetivo": -30,
  "valorPrevisto": -30
}
ℹ Dry run: nothing was written.
(exit 0)

$ mdcli entries create -a 202 -d Voo -v 10 -c 10 -D 2026-01-05 --accrual-date 2025-12-31
✗ --accrual-date does not apply to a credit card: a purchase's competence is its purchase date (--date).
(exit 1)

```

