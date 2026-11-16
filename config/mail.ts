import env from '#start/env'
import { defineConfig } from '@adonisjs/mail'
import { logTransport } from '#mail/log_transport'

/*
| Padrão `log`. O envio real (Resend) entra quando houver domínio de e-mail
| (docs/adr/0004-acesso-por-convite-com-google.md); até lá o admin copia o
| link do convite.
*/
const mailConfig = defineConfig({
  default: env.get('MAIL_TRANSPORT') ?? 'log',

  from: {
    address: env.get('MAIL_FROM_ADDRESS', 'escriba@example.com'),
    name: env.get('MAIL_FROM_NAME', 'Escriba'),
  },

  mailers: {
    log: logTransport(),
  },
})

export default mailConfig

declare module '@adonisjs/mail/types' {
  export interface MailersList extends InferMailers<typeof mailConfig> {}
}
