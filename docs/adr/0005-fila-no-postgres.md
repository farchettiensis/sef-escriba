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
- Em desenvolvimento, o worker local ou a fila `sync`

## Consequências

- Um serviço a menos para pagar, guardar e fazer backup
- Se o volume crescer muito além do previsto, a fila no banco pode virar gargalo; trocar de driver não muda os
  jobs
