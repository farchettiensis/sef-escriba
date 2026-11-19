import { isAbsolute } from 'node:path'
import { test } from '@japa/runner'
import app from '@adonisjs/core/services/app'
import queueConfig from '#config/queue'

/*
 * O worker compilado roda da raiz do repositório (`node build/ace.js queue:work`)
 * e o glob dos jobs resolve pelo cwd: um caminho relativo acharia os fontes, não
 * o build, e o worker subiria sem jobs.
 */
test.group('config/queue', () => {
  test('os jobs são procurados por caminho absoluto, dentro do app', ({ assert }) => {
    const locations = queueConfig.locations ?? []
    assert.isNotEmpty(locations)
    for (const location of locations) {
      assert.isTrue(isAbsolute(location), location)
      assert.isTrue(location.startsWith(app.makePath('app/jobs')), location)
    }
  })
})
