import type { Router } from '@adonisjs/core/http'
import { UUID } from '#domain/ids'

/*
|--------------------------------------------------------------------------
| Entrada de desenvolvimento (ADR 0011)
|--------------------------------------------------------------------------
|
| O Google recusa entrar em navegador automatizado, e o login só aceita
| localhost:3333. Para ver telas logadas no desenvolvimento, inclusive como
| leitor, estas rotas abrem a sessão de uma pessoa já cadastrada, sem Google.
| Só existem com DEV_LOGIN=true e fora da produção; em produção, DEV_LOGIN
| ligada é erro de boot (start/process_env.ts).
|
*/

export const DEV_LOGIN_PATH = '/dev/entrar'

type Options = { nodeEnv: string | undefined; flag: boolean | undefined }

export function devLoginEnabled({ nodeEnv, flag }: Options): boolean {
  return flag === true && nodeEnv !== 'production'
}

type RouteRegistrar = Pick<Router, 'get' | 'post'>

/** Registra as três rotas se `devLoginEnabled`; devolve se registrou. */
export function registerDevLoginRoutes(registrar: RouteRegistrar, options: Options): boolean {
  if (!devLoginEnabled(options)) return false
  const DevLoginController = () => import('#controllers/dev_login_controller')
  registrar.get(DEV_LOGIN_PATH, [DevLoginController, 'show'])
  registrar.post(DEV_LOGIN_PATH, [DevLoginController, 'create'])
  registrar
    .post(`${DEV_LOGIN_PATH}/:id`, [DevLoginController, 'signIn'])
    .where('id', { match: UUID })
  return true
}
