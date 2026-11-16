# 0008. CI pelo que mudou, e push direto na main para o admin

Data: 2026-11-16. Situação: aceita. Substitui em parte a [ADR 0007](./0007-ci-so-nas-prs.md).

## Contexto

Com a ADR 0007, toda PR rodava o CI inteiro, até a que só mudava documentação. Toda mudança tinha de passar por
PR, até uma correção de texto. Os minutos do GitHub Actions do repositório privado continuam contados.

## Decisão

- **O CI verifica pelo que mudou.** Toda PR dispara o job `check`, porque o ruleset o exige e um check que nunca
  reporta trava o merge. O passo `escopo` lista os arquivos da PR; se todos são `docs/**` ou `*.md`, o job pula
  as verificações e fica verde em segundos
- **O ruleset `main` deixa o admin do repositório passar por cima** (bypass "always", papel Admin). O admin pode
  dar push direto na `main`, sem PR. As outras regras continuam: sem apagar a `main`, sem push forçado, histórico
  linear, e PR com o check verde para quem não é admin
- **O CI roda também no push na `main`, só nos caminhos que publicam o `web`** (a `WEB_DEPLOYS` de
  `.railway/railway.ts`; as duas listas são iguais). Para não repetir o que a PR já verificou, o `escopo` procura
  a PR mergeada daquele commit: se a cabeça dela tem a mesma árvore e o `check` verde, pula. Um push direto que
  publica verifica tudo
- **O Railway espera o CI** (`checkSuites: true`). Um push direto com código quebrado não publica. Push que não
  publica não dispara o CI, e o Railway não espera nada

## Consequências

- PR só de documentação custa segundos de Actions, cobrados como um minuto
- Cada merge que publica custa mais um minuto (a conferência da árvore), e o deploy começa uns 30 segundos depois
- Push direto de código custa o CI inteiro, como numa PR
- Push direto de testes ou do próprio CI, fora da `WEB_DEPLOYS`, não roda o CI na `main`: só a próxima PR ou o
  `workflow_dispatch` o verificam
- O admin também pode mergear uma PR sem o check verde. O GitHub avisa; a regra é não fazer isso
