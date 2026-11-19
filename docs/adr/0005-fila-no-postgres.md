# 0005. A fila de processamento no Postgres

Data: 2026-11-15. Situação: aceita. Entra em uso na Fase 1.

## Contexto

Transcrever leva minutos e chama APIs externas que falham às vezes. O processamento precisa sair do pedido HTTP,
em etapas que se possa repetir. O volume é pequeno: umas 8 mensagens por semana.

## Decisão

- `@adonisjs/queue` com o driver `database`, no mesmo Postgres. **Sem Redis**
- Um serviço `worker` no Railway, com a mesma imagem do `web` e o comando `queue:work`. O ffmpeg entra pelo
  Railpack
- Cada etapa é um job que se pode repetir sem efeito duplicado: preparar o áudio, transcrição primária,
  transcrição secundária, reconciliação
- Em desenvolvimento, o worker local (`node ace queue:work`). A fila `sync` fica de fora: rodaria o job dentro do
  pedido HTTP, antes de a transação que o enfileirou confirmar

## Na implementação (#20)

- `@adonisjs/queue` 0.7 (sobre `@boringnode/queue` 0.9) serviu como está: driver `database` pela conexão do Lucid,
  tabelas `queue_jobs` e `queue_schedules` por migração. A fila própria com `FOR UPDATE SKIP LOCKED` não foi preciso
- O job entra na fila na transação de quem o cria (`knex(trx.knexClient)`): sem confirmação, sem job
- O id da mensagem é a chave de deduplicação. A varredura de hora em hora (uma agenda da própria fila) enfileira de
  novo o que ficou em `enviada`, sem ler as tabelas da fila: a mensagem que ainda tem job não ganha outro
- A biblioteca não tem um erro "não tente de novo". O job trata a falha permanente (arquivo que não serve) levando
  a mensagem a `falhou` e terminando sem erro; só o erro passageiro é lançado e repetido

## Consequências

- Um serviço a menos para pagar, guardar e fazer backup
- Se o volume crescer muito além do previsto, a fila no banco pode virar gargalo; trocar de driver não muda os
  jobs
