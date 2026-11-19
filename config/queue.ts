import { defineConfig, drivers } from '@adonisjs/queue'

/*
|--------------------------------------------------------------------------
| Fila de processamento (ADR 0005)
|--------------------------------------------------------------------------
|
| No mesmo Postgres, sem Redis. Só o driver `database`, também em
| desenvolvimento: a fila `sync` rodaria o job dentro do pedido HTTP, antes de
| a transação que o enfileirou confirmar. Em desenvolvimento, `node ace
| queue:work` num segundo terminal.
|
| Concorrência 1 (C18): umas 8 mensagens por semana, e o ffmpeg e a Groq não
| ganham nada correndo juntos.
|
*/

export default defineConfig({
  default: 'database',

  adapters: {
    database: drivers.database(),
  },

  worker: {
    concurrency: 1,
    idleDelay: '5s',
  },

  locations: ['./app/jobs/**/*.{ts,js}'],
})
