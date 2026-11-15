/*
|--------------------------------------------------------------------------
| Rotas
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { googleCallbackThrottle } from '#start/limiter'

const AuthController = () => import('#controllers/auth_controller')
const ProfileController = () => import('#controllers/profile_controller')

/* Saúde para o Railway: sem auth, sem banco. */
router.get('/up', ({ response }) => response.type('text/plain').send('ok'))

/* Entrada */
router.get('/entrar', [AuthController, 'showSignIn'])
router.get('/convite/:token', [AuthController, 'showInvitation'])
router.get('/auth/google/redirect', [AuthController, 'redirect'])
router.get('/auth/google/callback', [AuthController, 'callback']).use(googleCallbackThrottle)
router.post('/sair', [AuthController, 'signOut']).use(middleware.auth())

/* Área logada */
router
  .group(() => {
    router.get('/', ({ view }) => view.render('pages/inicio'))
    router.get('/perfil', [ProfileController, 'show'])
    router.post('/perfil', [ProfileController, 'update'])

    router
      .group(() => {
        router.get('/admin', ({ response }) => response.redirect('/admin/convites'))
      })
      .use(middleware.role(['admin']))
  })
  .use([middleware.auth(), middleware.activeUser()])
