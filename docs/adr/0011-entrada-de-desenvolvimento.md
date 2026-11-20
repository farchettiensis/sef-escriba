# 0011. Entrada sem Google no desenvolvimento

Data: 2026-11-20. Situação: aceita.

## Contexto

O login só aceita conta Google, com convite, em `localhost:3333` no desenvolvimento
([ADR 0004](./0004-acesso-por-convite-com-google.md)). O Google recusa entrar num navegador automatizado ("este
navegador pode não ser seguro"), então quem ajuda pelo navegador, pessoa ou agente, fica parado esperando alguém
entrar. Ver uma tela como leitor exige ainda um convite aceito por outra conta Google. As telas da Fase 1 (acervo,
leitura, revisão) precisam ser vistas por papel a cada mudança (issue #44).

Opções: ligar o navegador automatizado ao Chrome de quem desenvolve, que continua exigindo essa pessoa e um papel
só; forjar um cookie de sessão com a `APP_KEY`, frágil e fora do app; ou uma entrada de desenvolvimento no próprio
app, desligada por padrão.

## Decisão

- `GET /dev/entrar` lista as pessoas ativas; `POST /dev/entrar/:id` abre a sessão como uma delas, pelo mesmo
  `auth.use('web').login` do Google, e grava `dev_sign_in` na auditoria. `POST /dev/entrar` cria uma pessoa de
  teste com papel revisor ou leitor, sem `google_id`; admin continua só pelo comando (C4)
- Os dois POST passam pelo CSRF do Shield (C6); quem foi desativado não entra
- As rotas só existem com `DEV_LOGIN=true` e `NODE_ENV` diferente de `production` (`app/services/dev_login.ts`).
  `DEV_LOGIN=true` em produção é erro de boot (`start/process_env.ts`), para que a variável copiada por engano
  apareça na subida, e não como uma porta aberta
- O teste das rotas (C12) as trata como abertas, com o motivo; testes unitários provam que não existem em produção
  nem sem a variável. O `.env.test` liga a entrada para os testes funcionais; o `.env.example` a deixa vazia

## Consequências

- Agentes e pessoas veem qualquer tela, em qualquer papel, sem Google e sem convite, com a variável ligada
- Quem alcança a porta do servidor de desenvolvimento entra como qualquer pessoa do banco local. O servidor escuta em
  `localhost` (`HOST`); o banco local tem dados de teste, não o acervo
- Um erro que registrasse as rotas em produção deixaria qualquer pessoa entrar como qualquer outra. Por isso são
  duas travas (a variável e o `NODE_ENV`), a terceira no boot, e as três têm teste. O modelo de ameaças cita esta
  ADR em C33
