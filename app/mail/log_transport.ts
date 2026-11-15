import { MailResponse } from '@adonisjs/mail'
import type { MailTransportContract, NodeMailerMessage } from '@adonisjs/mail/types'
import { configProvider } from '@adonisjs/core'
import type { ConfigProvider } from '@adonisjs/core/types'

/*
| Transporte que não envia nada e imprime a carta no terminal. É o padrão
| enquanto não houver domínio de e-mail (Resend): um MAIL_TRANSPORT ausente ou
| errado nunca vira um envio real.
*/
class LogTransport implements MailTransportContract {
  async send(message: NodeMailerMessage): Promise<MailResponse<unknown>> {
    const to = (Array.isArray(message.to) ? message.to : [message.to])
      .map((recipient) => (typeof recipient === 'string' ? recipient : recipient?.address))
      .join(', ')

    /* console, não o logger: a carta é para uma pessoa ler no terminal. */
    console.log(
      [
        '',
        '--- e-mail (não enviado: MAIL_TRANSPORT é log) ---',
        `to:      ${to}`,
        `subject: ${message.subject ?? ''}`,
        '',
        message.text ?? message.html ?? '',
        '-'.repeat(50),
      ].join('\n')
    )

    return new MailResponse('log', { from: String(message.from ?? ''), to: [to] }, {})
  }
}

export function logTransport(): ConfigProvider<() => LogTransport> {
  return configProvider.create(async () => () => new LogTransport())
}
