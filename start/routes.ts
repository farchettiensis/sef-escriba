/*
|--------------------------------------------------------------------------
| Rotas
|--------------------------------------------------------------------------
|
| Toda rota nova vai para o grupo da área logada. Uma rota aberta, ou uma
| rota logada com papel, precisa ser declarada em
| tests/functional/routes.spec.ts, ou o teste falha (C12).
*/

import router from '@adonisjs/core/services/router'
import { middleware } from '#start/kernel'
import { googleCallbackThrottle, invitationThrottle } from '#start/limiter'
import { UUID } from '#domain/ids'
import env from '#start/env'
import { storageKind } from '#config/drive'
import { registerLocalFileRoutes } from '#services/local_files'
import { registerDevLoginRoutes } from '#services/dev_login'

const AuthController = () => import('#controllers/auth_controller')
const ProfileController = () => import('#controllers/profile_controller')
const AdminInvitationsController = () => import('#controllers/admin/invitations_controller')
const AdminUsersController = () => import('#controllers/admin/users_controller')
const UploadsController = () => import('#controllers/uploads_controller')
const MessageManagementController = () => import('#controllers/message_management_controller')
const MessagesController = () => import('#controllers/messages_controller')
const ReviewController = () => import('#controllers/review_controller')
const ExportsController = () => import('#controllers/exports_controller')

/* Saúde para o Railway: sem auth, sem banco. */
router.get('/up', ({ response }) => response.type('text/plain').send('ok'))

/* Política de privacidade: pública; o topo muda para quem tem sessão. */
router.get('/privacidade', async ({ auth, view }) =>
  view.render('pages/privacidade', { signedIn: await auth.check() })
)

/* O que é o Escriba: pública; é a página inicial cadastrada no Google (#7). */
router.get('/sobre', ({ view }) => view.render('pages/sobre'))

/*
 * O papel do S3 com o disco local: só fora da produção, sem sessão, pela
 * assinatura (ADR 0010, C15). Com S3, ou em produção, não existem.
 */
registerLocalFileRoutes(router, { disk: storageKind, nodeEnv: env.get('NODE_ENV') })

/*
 * Entrada sem Google para o desenvolvimento (ADR 0011): só com DEV_LOGIN e
 * fora da produção. Em produção, DEV_LOGIN ligada nem deixa o app subir.
 */
registerDevLoginRoutes(router, { nodeEnv: env.get('NODE_ENV'), flag: env.get('DEV_LOGIN') })

/* Entrada */
router.get('/entrar', [AuthController, 'showSignIn'])
router.get('/convite/:token', [AuthController, 'showInvitation'])
router.get('/auth/google/redirect', [AuthController, 'redirect'])
router.get('/auth/google/callback', [AuthController, 'callback']).use(googleCallbackThrottle)
router.post('/sair', [AuthController, 'signOut']).use(middleware.auth())

/* Área logada */
router
  .group(() => {
    router.get('/', [MessagesController, 'index'])
    router.get('/perfil', [ProfileController, 'show'])
    router.post('/perfil', [ProfileController, 'update'])

    /* Leitura (C13, C17): todos os papéis; a consulta de visibilidade decide o que cada um vê. */
    router
      .group(() => {
        router.get('/mensagens/:id', [MessagesController, 'show'])
        router.get('/mensagens/:id/situacao', [MessagesController, 'status'])
        router.get('/mensagens/:id/audio', [MessagesController, 'audio'])

        /* Exportação e download (C13, C17, C25): o controlador decide o rascunho e a ação. */
        router.get('/mensagens/:id/audio/original', [ExportsController, 'original'])
        router.get('/mensagens/:id/exportar.txt', [ExportsController, 'txt'])
        router.get('/mensagens/:id/exportar.docx', [ExportsController, 'docx'])
        router.get('/mensagens/:id/exportar.srt', [ExportsController, 'srt'])
      })
      .where('id', { match: UUID })

    /* Envio e reprocessamento (C14, C15): revisor e admin; o controlador confere a ação de novo. */
    router
      .group(() => {
        router.get('/mensagens/:id/renomear', [MessageManagementController, 'edit'])
        router.post('/mensagens/:id/renomear', [MessageManagementController, 'rename'])
        router.post('/mensagens/:id/excluir', [MessageManagementController, 'remove'])
        router.get('/enviar', [UploadsController, 'show'])
        router.post('/enviar/arquivos', [UploadsController, 'store'])
        router.post('/enviar/arquivos/:id/confirmar', [UploadsController, 'confirm'])

        /* "Tentar de novo" (C22): 5 por mensagem por dia. */
        router.post('/mensagens/:id/tentar-de-novo', [MessagesController, 'retry'])
      })
      .where('id', { match: UUID })
      .use(middleware.role(['admin', 'revisor']))

    /*
     * Revisão (#23; C10, C14, C19): revisor e admin. O controlador confere a
     * ação de novo; salvar, descartar, concluir e aprovar levam a revisão do
     * rascunho que o editor leu.
     */
    router
      .group(() => {
        router.get('/mensagens/:id/revisao', [ReviewController, 'show'])
        router.post('/mensagens/:id/revisao/assumir', [ReviewController, 'take'])
        router.post('/mensagens/:id/rascunho', [ReviewController, 'save'])
        router.post('/mensagens/:id/rascunho/descartar', [ReviewController, 'discard'])
        router.post('/mensagens/:id/versoes', [ReviewController, 'conclude'])
        router.post('/mensagens/:id/aprovar', [ReviewController, 'approve'])
        router.post('/mensagens/:id/voltar-para-revisao', [ReviewController, 'reopen'])
        router.get('/mensagens/:id/versoes', [ReviewController, 'versions'])
        router.get('/mensagens/:id/versoes/:numero', [ReviewController, 'version'])
      })
      .where('id', { match: UUID })
      .where('numero', { match: /^[1-9]\d{0,5}$/ })
      .use(middleware.role(['admin', 'revisor']))

    router
      .group(() => {
        router.get('/admin', ({ response }) => response.redirect('/admin/convites'))

        router.get('/admin/convites', [AdminInvitationsController, 'index'])
        router
          .post('/admin/convites', [AdminInvitationsController, 'store'])
          .use(invitationThrottle)
        router.post('/admin/convites/:id/revogar', [AdminInvitationsController, 'revoke'])
        router
          .post('/admin/convites/:id/reemitir', [AdminInvitationsController, 'reissue'])
          .use(invitationThrottle)

        router.get('/admin/lixeira', [MessageManagementController, 'trash'])
        router.post('/admin/lixeira/:id/restaurar', [MessageManagementController, 'restore'])
        router.post('/admin/lixeira/:id/excluir-de-vez', [MessageManagementController, 'purge'])
        router.get('/admin/usuarios', [AdminUsersController, 'index'])
        router.post('/admin/usuarios/:id/papel', [AdminUsersController, 'updateRole'])
        router.post('/admin/usuarios/:id/desativar', [AdminUsersController, 'disable'])
        router.post('/admin/usuarios/:id/reativar', [AdminUsersController, 'enable'])
        /* Política de privacidade, seção 6 (T11): só de quem está desativado. */
        router.post('/admin/usuarios/:id/remover-dados', [AdminUsersController, 'removeData'])
      })
      /* Id que não é UUID não casa com a rota: 404, sem ir ao banco. */
      .where('id', { match: UUID })
      .use(middleware.role(['admin']))
  })
  .use([middleware.auth(), middleware.activeUser()])
