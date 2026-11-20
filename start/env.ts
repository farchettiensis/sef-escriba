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
import { assertProcessEnv, currentProcessRole } from '#start/process_env'

const env = await Env.create(new URL('../', import.meta.url), {
  // Node
  NODE_ENV: Env.schema.enum(['development', 'production', 'test'] as const),
  PORT: Env.schema.number(),
  HOST: Env.schema.string({ format: 'host' }),
  LOG_LEVEL: Env.schema.string(),

  // App
  /* Obrigatória no `web`; o `worker` não a tem (C16, C29, start/process_env.ts). */
  APP_KEY: Env.schema.secret.optional(),
  APP_URL: Env.schema.string({ format: 'url', tld: false }),

  // Banco
  DATABASE_URL: Env.schema.string(),

  /*
  | Entrada sem Google, só para desenvolvimento (ADR 0011). Em produção,
  | ligada é erro de boot (start/process_env.ts).
  */
  DEV_LOGIN: Env.schema.boolean.optional(),

  // Sessão
  SESSION_DRIVER: Env.schema.enum(['cookie', 'memory', 'database'] as const),

  /*
  | Login com Google (docs/engenharia/google.md). Obrigatórias no `web`; o
  | `worker` não tem o segredo (C29, start/process_env.ts).
  */
  GOOGLE_CLIENT_ID: Env.schema.string.optional(),
  GOOGLE_CLIENT_SECRET: Env.schema.secret.optional(),

  /* Transcrição (ADR 0001). Só no `worker`; em produção, o `web` recusa (C29). */
  GROQ_API_KEY: Env.schema.secret.optional(),

  /*
  | Armazenamento (docs/engenharia/aws.md). Sem nenhuma das quatro, disco local
  | em storage/. Com S3_BUCKET, as outras três são obrigatórias; qualquer outra
  | sem S3_BUCKET também derruba o boot (config/drive.ts).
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

/* O que cada processo exige ou não pode ter (C29). */
assertProcessEnv(currentProcessRole(), {
  NODE_ENV: env.get('NODE_ENV'),
  APP_KEY: env.get('APP_KEY'),
  GOOGLE_CLIENT_ID: env.get('GOOGLE_CLIENT_ID'),
  GOOGLE_CLIENT_SECRET: env.get('GOOGLE_CLIENT_SECRET'),
  GROQ_API_KEY: env.get('GROQ_API_KEY'),
  S3_BUCKET: env.get('S3_BUCKET'),
  DEV_LOGIN: env.get('DEV_LOGIN'),
})

export default env
