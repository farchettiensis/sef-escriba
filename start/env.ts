/*
|--------------------------------------------------------------------------
| Variáveis de ambiente
|--------------------------------------------------------------------------
|
| Tudo que um deploy precisa é validado aqui, no boot, para que uma
| configuração errada falhe na subida com o nome da variável.
|
*/

import { Env } from '@adonisjs/core/env'

export default await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  APP_KEY: Env.schema.secret(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  // Banco
  DATABASE_URL: Env.schema.string(),

  // Sessão
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory', 'database'] as const),
})
