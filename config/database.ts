import app from '@adonisjs/core/services/app'
import { defineConfig } from '@adonisjs/lucid'
import env from '#start/env'

/*
| Só Postgres. Nos testes, bin/test.ts sobe um PGlite em processo e aponta
| DATABASE_URL para o socket dele antes do boot; Lucid conecta como um cliente
| pg comum.
*/
const dbConfig = defineConfig({
  connection: 'postgres',

  prettyPrintDebugQueries: true,

  connections: {
    postgres: {
      client: 'pg',
      connection: env.get('DATABASE_URL'),
      pool: {
        min: 1,
        /* Igual ao maxConnections do PGLiteSocketServer em tests/database.ts. */
        max: 4,
      },
      migrations: {
        naturalSort: true,
        paths: ['database/migrations'],
      },
      schemaGeneration: {
        enabled: false,
      },
      debug: app.inDev,
    },
  },
})

export default dbConfig
