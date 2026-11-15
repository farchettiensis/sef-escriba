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

  // Login com Google (docs/engenharia/google.md)
  GOOGLE_CLIENT_ID: Env.schema.string(),
  GOOGLE_CLIENT_SECRET: Env.schema.secret(),

  /*
  | Armazenamento (docs/engenharia/aws.md). Sem S3_BUCKET, disco local em
  | storage/. Com S3_BUCKET, as outras três são obrigatórias (config/drive.ts).
  */
  S3_BUCKET: Env.schema.string.optional(),
  S3_REGION: Env.schema.string.optional(),
  S3_ACCESS_KEY_ID: Env.schema.string.optional(),
  S3_SECRET_ACCESS_KEY: Env.schema.string.optional(),

  /*
  | E-mail. Sem MAIL_TRANSPORT, o padrão é `log`: a carta vai para o terminal.
  | Um nome de transporte errado nunca vira um envio real.
  */
  MAIL_TRANSPORT: Env.schema.enum.optional(['log'] as const),
  MAIL_FROM_ADDRESS: Env.schema.string.optional(),
  MAIL_FROM_NAME: Env.schema.string.optional(),
})
