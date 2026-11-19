import app from '@adonisjs/core/services/app'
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

  /*
   * Absoluto: o glob resolve pelo cwd, e o Railway roda `node build/ace.js` da
   * raiz do repositório. Relativo, acharia os fontes `.ts` em vez do build e o
   * worker subiria sem nenhum job.
   */
  locations: [app.makePath('app/jobs/**/*.{ts,js}')],
})
