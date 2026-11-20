import { test } from '@japa/runner'
import { mock } from 'node:test'
import mail from '@adonisjs/mail/services/main'

test('transporte log imprime a carta sem enviar e-mail', async ({ assert, cleanup }) => {
  const output: unknown[][] = []
  const log = mock.method(console, 'log', (...args: unknown[]) => output.push(args))
  cleanup(() => log.mock.restore())

  await mail.use('log').send((message) => {
    message
      .from('escriba@example.com')
      .to('leitora@example.com')
      .to('revisor@example.com', 'Revisor')
      .subject('Carta de teste')
      .text('Conteúdo fictício para conferir o transporte.')
      .html('<p>Versão HTML fictícia.</p>')
  })

  assert.deepEqual(output, [
    [
      [
        '',
        '--- e-mail (não enviado: MAIL_TRANSPORT é log) ---',
        'to:      leitora@example.com, revisor@example.com',
        'subject: Carta de teste',
        '',
        'Conteúdo fictício para conferir o transporte.',
        '-'.repeat(50),
      ].join('\n'),
    ],
  ])
})
