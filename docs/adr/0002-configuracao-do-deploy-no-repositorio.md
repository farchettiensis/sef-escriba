# 0002. A configuração do deploy mora no repositório

Data: 2026-11-15. Situação: aceita.

## Contexto

O Railway aceita configurar um serviço pelo painel, por `railway.json` (*Config as Code*, lido a cada deploy) ou
por `.railway/railway.ts` (*Infrastructure as Code*, aplicado por `railway config apply`). O `railway.json` está
descontinuado, e o Railway deixa de lê-lo em 01/12/2026. Configuração só no painel não tem histórico nem revisão.
O autor já usa o modelo do `railway.ts` em outro projeto (odonto-app).

## Decisão

- **`.railway/railway.ts`**, com o pacote `railway` como dependência de desenvolvimento, descreve o serviço `web`:
  origem, se espera o CI (desde a [ADR 0008](./0008-ci-por-escopo-e-push-direto.md), sim), Railpack, build, subida, migração antes de subir, healthcheck, `watchPatterns`, região e
  os **nomes** das variáveis (`preserve()`: os valores ficam no Railway, nunca no repositório)
- **Partial com nome** (`deploy`), dona só do `web`. O Postgres fica de fora: um `apply` nunca toca o banco
- **Railpack, sem Dockerfile.** O Node vem dos arquivos de versão, que um teste mantém iguais
  (`tests/unit/node_version.spec.ts`). O que o Railpack precisar a mais (ffmpeg, na Fase 1) entra num
  `railpack.json`
- Fluxo: muda o arquivo, merge, `railway config plan`, `railway config apply` ([deploy.md](../engenharia/deploy.md))

## Consequências

- Toda mudança de deploy passa por revisão e fica no histórico
- O arquivo e o Railway podem divergir se alguém mexer no painel; `railway config plan` mostra, e o próximo `apply`
  desfaz
- Um merge sozinho não muda a configuração do Railway: o `apply` é um passo explícito
