import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import drive from '@adonisjs/drive/services/main'
import StorageCheck from '../../../commands/storage_check.js'

test.group('storage:check', (group) => {
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => {
      ace.ui.switchMode('normal')
      drive.restore('main')
    }
  })

  test('grava, lê e apaga um arquivo de teste e sai com código 0', async ({ assert }) => {
    const command = await ace.create(StorageCheck, [])
    await command.exec()

    command.assertSucceeded()
    command.assertLogMatches(/armazenamento ok/)

    const files = await drive.use().listAll('healthcheck')
    assert.lengthOf([...files.objects], 0)
  })

  test('sai com código 1 quando a leitura não bate com o que foi gravado', async () => {
    const fake = drive.fake('main')
    fake.get = async () => 'outra coisa'

    const command = await ace.create(StorageCheck, [])
    await command.exec()

    command.assertFailed()
  })
})
