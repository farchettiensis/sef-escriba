import { test } from '@japa/runner'
import router from '@adonisjs/core/services/router'
import type { Role } from '#models/user'

/*
 * C12 em docs/threat-model.md: toda rota nova nasce fechada. Cada rota do
 * roteador está numa das duas listas abaixo, ou este teste falha.
 */

/** Rotas sem `auth` + `activeUser`, cada uma com o motivo. */
const PUBLIC: Record<string, string> = {
  'GET /up': 'saúde para o Railway, sem sessão nem banco',
  'GET /privacidade': 'a política de privacidade é pública (LGPD)',
  'GET /sobre': 'descreve o app; é a página inicial da marca no Google',
  'GET /entrar': 'a porta de entrada',
  'GET /convite/:token': 'quem recebe um convite ainda não tem conta',
  'GET /auth/google/redirect': 'início do login com Google',
  'GET /auth/google/callback': 'retorno do Google, antes de haver sessão',
  'POST /sair': 'só `auth`: quem foi desativado também precisa conseguir sair',
  'PUT /arquivos/local/*': 'ADR 0010: o papel do S3 fora da produção; a URL assinada autoriza',
  'GET /arquivos/local/*': 'ADR 0010: o papel do S3 fora da produção; a URL assinada autoriza',
  'GET /dev/entrar': 'ADR 0011: entrada sem Google, só com DEV_LOGIN fora da produção',
  'POST /dev/entrar': 'ADR 0011: cria pessoa de teste, só com DEV_LOGIN fora da produção',
  'POST /dev/entrar/:id': 'ADR 0011: entra como a pessoa, só com DEV_LOGIN fora da produção',
}

/** Rotas da área logada e os papéis que entram. `todos` é sem `role`. */
const SIGNED_IN: Record<string, 'todos' | Role[]> = {
  'GET /': 'todos',
  'GET /perfil': 'todos',
  'POST /perfil': 'todos',
  'GET /enviar': ['admin', 'revisor'],
  'POST /enviar/arquivos': ['admin', 'revisor'],
  'POST /enviar/arquivos/:id/confirmar': ['admin', 'revisor'],
  'GET /mensagens/:id': 'todos',
  'GET /mensagens/:id/situacao': 'todos',
  'GET /mensagens/:id/audio': 'todos',
  'GET /mensagens/:id/audio/original': 'todos',
  'GET /mensagens/:id/exportar.txt': 'todos',
  'GET /mensagens/:id/exportar.docx': 'todos',
  'GET /mensagens/:id/exportar.srt': 'todos',
  'POST /mensagens/:id/tentar-de-novo': ['admin', 'revisor'],
  'GET /mensagens/:id/revisao': ['admin', 'revisor'],
  'POST /mensagens/:id/revisao/assumir': ['admin', 'revisor'],
  'POST /mensagens/:id/rascunho': ['admin', 'revisor'],
  'POST /mensagens/:id/rascunho/descartar': ['admin', 'revisor'],
  'POST /mensagens/:id/versoes': ['admin', 'revisor'],
  'POST /mensagens/:id/aprovar': ['admin', 'revisor'],
  'POST /mensagens/:id/voltar-para-revisao': ['admin', 'revisor'],
  'GET /mensagens/:id/versoes': ['admin', 'revisor'],
  'GET /mensagens/:id/versoes/:numero': ['admin', 'revisor'],
  'GET /mensagens/:id/renomear': ['admin', 'revisor'],
  'POST /mensagens/:id/renomear': ['admin', 'revisor'],
  'POST /mensagens/:id/excluir': ['admin', 'revisor'],
  'GET /admin/lixeira': ['admin'],
  'POST /admin/lixeira/:id/restaurar': ['admin'],
  'POST /admin/lixeira/:id/excluir-de-vez': ['admin'],
  'GET /admin': ['admin'],
  'GET /admin/convites': ['admin'],
  'POST /admin/convites': ['admin'],
  'POST /admin/convites/:id/revogar': ['admin'],
  'POST /admin/convites/:id/reemitir': ['admin'],
  'GET /admin/usuarios': ['admin'],
  'POST /admin/usuarios/:id/papel': ['admin'],
  'POST /admin/usuarios/:id/desativar': ['admin'],
  'POST /admin/usuarios/:id/reativar': ['admin'],
  'POST /admin/usuarios/:id/remover-dados': ['admin'],
}

type Named = { name: string; args?: unknown }

function routes() {
  return Object.values(router.toJSON())
    .flat()
    .map((route) => {
      const named = [...route.middleware.all()].filter(
        (one): one is Named & typeof one => typeof one === 'object' && 'name' in one && !!one.name
      )
      return {
        key: `${route.methods.filter((method) => method !== 'HEAD').join(',')} ${route.pattern}`,
        pattern: route.pattern,
        names: named.map((one) => one.name),
        roles: named.find((one) => one.name === 'role')?.args,
      }
    })
}

test.group('rotas (C12)', () => {
  test('toda rota está declarada como aberta ou logada', ({ assert }) => {
    const undeclared = routes()
      .map((route) => route.key)
      .filter((key) => !(key in PUBLIC) && !(key in SIGNED_IN))
    assert.deepEqual(undeclared, [], 'rota nova: declare em PUBLIC (com motivo) ou SIGNED_IN')
  })

  test('nenhuma declaração aponta para rota que não existe', ({ assert }) => {
    const keys = new Set(routes().map((route) => route.key))
    const stale = [...Object.keys(PUBLIC), ...Object.keys(SIGNED_IN)].filter(
      (key) => !keys.has(key)
    )
    assert.deepEqual(stale, [])
  })

  test('nenhuma rota é aberta e logada ao mesmo tempo', ({ assert }) => {
    assert.deepEqual(
      Object.keys(PUBLIC).filter((key) => key in SIGNED_IN),
      []
    )
  })

  test('rota logada tem auth e depois activeUser, e o papel declarado', ({ assert }) => {
    for (const route of routes().filter((one) => one.key in SIGNED_IN)) {
      const auth = route.names.indexOf('auth')
      const active = route.names.indexOf('activeUser')
      assert.isAtLeast(auth, 0, `${route.key} sem auth`)
      assert.isAbove(active, auth, `${route.key} sem activeUser depois de auth`)

      const declared = SIGNED_IN[route.key]
      if (declared === 'todos') {
        assert.isUndefined(route.roles, `${route.key} tem role, mas foi declarada para todos`)
      } else {
        assert.deepEqual(route.roles, declared, `${route.key} com papel diferente do declarado`)
        assert.isAbove(
          route.names.indexOf('role'),
          active,
          `${route.key}: role antes de activeUser`
        )
      }
    }
  })

  test('rota sob /admin é só de admin', ({ assert }) => {
    for (const [key, roles] of Object.entries(SIGNED_IN)) {
      if (key.split(' ')[1].startsWith('/admin')) assert.deepEqual(roles, ['admin'], key)
    }
    for (const key of Object.keys(PUBLIC)) {
      assert.isFalse(key.split(' ')[1].startsWith('/admin'), `${key} não pode ser aberta`)
    }
  })
})
