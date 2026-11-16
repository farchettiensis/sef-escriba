# 0007. CI só nas PRs; a main só recebe merge de PR verde

Data: 2026-11-15. Situação: substituída em parte pela [ADR 0008](./0008-ci-por-escopo-e-push-direto.md) (push direto, CI na `main`, "Wait for CI"). Emenda a [ADR 0002](./0002-configuracao-do-deploy-no-repositorio.md) no
"esperar o CI".

## Contexto

Com o CI em `push` na `main` e em `pull_request`, cada mudança roda duas vezes: na PR e de novo depois do merge,
sobre o mesmo código. Os minutos do GitHub Actions do repositório privado são contados.

## Decisão

- **Ruleset `main`** no GitHub: toda mudança entra por PR; o merge exige o check `check` verde e a branch em dia
  com a `main`; histórico linear (squash ou rebase); a `main` não pode ser apagada nem receber push forçado.
  Sem aprovação obrigatória, porque há um revisor só. Sem exceção para admin
- **O CI roda só em `pull_request`** (e à mão, por `workflow_dispatch`)
- **O Railway publica todo commit da `main`, sem "Wait for CI"** (`checkSuites: false`): não há check na `main`
  para esperar. Com a branch em dia exigida, o que chega à `main` é o que o CI testou

## Consequências

- Metade dos minutos do Actions
- Uma mudança que chegue à `main` por fora de PR (desligando o ruleset) publica sem CI
- A `watchPatterns` do `web` continua evitando deploy de mudança só em documentação
