import env from '#start/env'
import { defineConfig, services } from '@adonisjs/ally'

/* Login só com Google (docs/adr/0004-acesso-por-convite-com-google.md). Roteiro do cliente OAuth: docs/engenharia/google.md. */
const allyConfig = defineConfig({
  google: services.google({
    clientId: env.get('GOOGLE_CLIENT_ID') ?? '',
    clientSecret: env.get('GOOGLE_CLIENT_SECRET')?.release() ?? '',
    callbackUrl: `${env.get('APP_URL').replace(/\/+$/, '')}/auth/google/callback`,
    scopes: ['openid', 'email', 'profile'],
    prompt: 'select_account',
  }),
})

export default allyConfig

declare module '@adonisjs/ally/types' {
  interface SocialProviders extends InferSocialProviders<typeof allyConfig> {}
}
