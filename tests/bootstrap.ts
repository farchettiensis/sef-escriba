import { assert } from '@japa/assert'
import app from '@adonisjs/core/services/app'
import type { Config } from '@japa/runner/types'
import { apiClient } from '@japa/api-client'
import { pluginAdonisJS } from '@japa/plugin-adonisjs'
import { dbAssertions } from '@adonisjs/lucid/plugins/db'
import testUtils from '@adonisjs/core/services/test_utils'
import { stopTestDatabase } from '#tests/database'
import { sessionApiClient } from '@adonisjs/session/plugins/api_client'
import { authApiClient } from '@adonisjs/auth/plugins/api_client'
import { shieldApiClient } from '@adonisjs/shield/plugins/api_client'

/**
 * Importado por bin/test.ts.
 */
export const plugins: Config['plugins'] = [
  assert(),
  apiClient(),
  pluginAdonisJS(app),
  dbAssertions(app),
  sessionApiClient(app),
  shieldApiClient(),
  authApiClient(app),
]

export const runnerHooks: Required<Pick<Config, 'setup' | 'teardown'>> = {
  /* Migra uma vez por execução, contra um PGlite vazio (bin/test.ts). */
  setup: [() => testUtils.db().migrate()],
  teardown: [() => stopTestDatabase()],
}

export const configureSuite: Config['configureSuite'] = (suite) => {
  /*
   * Truncate entre testes em vez de migrar de novo. Os dois ganchos são
   * necessários: onGroup cobre testes dentro de test.group(), onTest cobre os
   * soltos.
   */
  suite.onGroup((group) => group.each.setup(() => testUtils.db().truncate()))
  suite.onTest((test) => test.setup(() => testUtils.db().truncate()))

  if (suite.name === 'functional') {
    return suite.setup(() => testUtils.httpServer().start())
  }
}
