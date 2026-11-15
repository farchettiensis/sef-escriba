import { test } from '@japa/runner'
import ace from '@adonisjs/core/services/ace'
import db from '@adonisjs/lucid/services/db'
import User from '#models/user'
import Admin from '../../../commands/admin.js'

async function runAdmin(args: string[]) {
  const command = await ace.create(Admin, args)
  await command.exec()
  return command
}

test.group('node ace admin', (group) => {
  group.each.setup(() => {
    ace.ui.switchMode('raw')
    return () => ace.ui.switchMode('normal')
  })

  test('cria um usuário admin pré-autorizado quando o e-mail não existe', async ({ assert }) => {
    const command = await runAdmin(['  Maria@Example.COM '])

    command.assertSucceeded()
    const users = await db.from('users').select('*')
    assert.lengthOf(users, 1)
    assert.equal(users[0].email, 'maria@example.com')
    assert.equal(users[0].role, 'admin')
    assert.isNull(users[0].google_id)

    const events = await db.from('audit_events').select('*')
    assert.lengthOf(events, 1)
    assert.equal(events[0].action, 'admin_granted')
    assert.equal(events[0].subject_id, users[0].id)
  })

  test('promove um usuário existente', async ({ assert }) => {
    const user = await User.create({ email: 'joao@example.com', role: 'leitor' })

    const command = await runAdmin(['joao@example.com'])

    command.assertSucceeded()
    await user.refresh()
    assert.equal(user.role, 'admin')
    assert.equal(
      await db
        .from('users')
        .count('* as n')
        .first()
        .then((r) => Number(r.n)),
      1
    )
  })

  test('--revoke rebaixa para revisor', async ({ assert }) => {
    const user = await User.create({ email: 'ana@example.com', role: 'admin' })

    const command = await runAdmin(['ana@example.com', '--revoke'])

    command.assertSucceeded()
    await user.refresh()
    assert.equal(user.role, 'revisor')
    const event = await db.from('audit_events').where('action', 'admin_revoked').first()
    assert.equal(event.subject_id, user.id)
  })

  test('--revoke em quem não é admin sai com código 1 e não grava nada', async ({ assert }) => {
    const user = await User.create({ email: 'leo@example.com', role: 'leitor' })

    const command = await runAdmin(['leo@example.com', '--revoke'])

    command.assertFailed()
    await user.refresh()
    assert.equal(user.role, 'leitor')
    assert.lengthOf(await db.from('audit_events').select('*'), 0)
  })

  test('--revoke em e-mail inexistente sai com código 1 e não cria usuário', async ({ assert }) => {
    const command = await runAdmin(['ninguem@example.com', '--revoke'])

    command.assertFailed()
    assert.lengthOf(await db.from('users').select('*'), 0)
  })
})
