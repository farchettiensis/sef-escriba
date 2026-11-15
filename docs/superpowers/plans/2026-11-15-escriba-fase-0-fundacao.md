# Escriba, Fase 0 (Fundação): plano de implementação

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Um app AdonisJS no ar no Railway, onde só convidados entram com Google, com papéis (admin, revisor, leitor), convites geridos por admin, armazenamento S3 verificado e mock-ups de todas as telas aprovados.

**Architecture:** AdonisJS 7 full-stack, Edge + JS sem framework, Postgres via Lucid. Autenticação com `@adonisjs/auth` (guard de sessão) + `@adonisjs/ally` (Google). A lógica de entrada fica num serviço puro de decisão (`resolveSignIn`), testável sem o Google; os controllers são finos. Testes com Japa sobre Postgres em processo (PGlite), como no myjourney42. Fila e worker ficam para a Fase 1, quando houver o primeiro job.

**Tech Stack:** Node 26.12.1, AdonisJS 7, TypeScript, Lucid, Vine, Edge, `@adonisjs/auth`, `@adonisjs/session`, `@adonisjs/shield`, `@adonisjs/ally`, `@adonisjs/limiter` (store `database`), `@adonisjs/drive` (S3/fs), `@adonisjs/mail` (transporte `log`), Japa, PGlite, GitHub Actions, Railway (Railpack + configuração como código em `.railway/railway.ts`), AWS S3.

**Spec:** `docs/superpowers/specs/2026-11-15-escriba-design.md` (seções 3, 4, 8, 9, 10, 11 e 12, fase 0).

**Referência:** `/Users/f/Documents/code/gemlab/myjourney42`. Quando o plano disser "como no myjourney42", copie o padrão daquele arquivo e adapte nomes; não copie funcionalidades que o plano não pede.

## Global Constraints

- Node `26.12.1` em `.nvmrc`, `mise.toml` e `.tool-versions`; `engines.node >=26.0.0`.
- ESM, TypeScript estrito, imports por alias `#models/*`, `#services/*`, `#controllers/*`, `#middleware/*`, `#validators/*`, `#domain/*`, `#start/*`, `#config/*`, `#tests/*`.
- Interface **só em pt-BR**. Rotas públicas em português (`/entrar`, `/convite/:token`, `/sair`, `/admin/convites`, `/admin/usuarios`).
- Papéis exatamente: `'admin' | 'revisor' | 'leitor'`. Convite só cria `revisor` ou `leitor`. Admin só por `node ace admin <email>`.
- Convite: token de 32 bytes aleatórios em base64url, guardado só como hash SHA-256; expira em **7 dias**; uso único.
- E-mail comparado normalizado (trim + minúsculas). Nenhuma outra normalização (não remover pontos do Gmail).
- Só aceita conta Google com `email_verified = true`.
- Nenhum segredo no repositório. `.env.example` com nomes e valores vazios.
- Bucket S3 privado; nenhuma rota serve arquivos do disco diretamente (`serveFiles: false`).
- Nenhum código de frontend (templates Edge além do layout mínimo de erro, CSS, JS de navegador) antes da aprovação dos mock-ups (Task 6).
- Commits curtos no formato `tipo(escopo): assunto`, sem linhas de autoria, sem travessão (em dash).

## Review Focus

1. **E-mail do Google com maiúsculas diferentes do convite** (`Maria@Gmail.com` vs `maria@gmail.com`): deve aceitar. Teste na Task 4.
2. **Link de convite aberto por quem já está logado com outra conta:** não pode anexar o convite à conta atual; mostra "Você está conectado como X. Saia para aceitar este convite." Teste na Task 7.
3. **Convite usado de novo, revogado ou expirado:** mensagem clara, nenhum usuário criado, nenhuma sessão aberta. Teste na Task 4.
4. **Usuário desativado com sessão aberta:** a próxima requisição encerra a sessão e leva a `/entrar`. Teste na Task 5.
5. **Formulário adulterado tentando dar papel `admin`** (convite ou mudança de papel): rejeitado com 422, nada gravado. Testes nas Tasks 4 e 8.

---

### Task 1: Repositório, projeto e base de testes

**Files:**
- Create: projeto Adonis em `/Users/f/Documents/code/sef` (pasta já contém `docs/`)
- Create: `.nvmrc`, `mise.toml`, `.tool-versions`, `.env.example`, `.gitignore`, `docker-compose.yml`
- Create: `bin/test.ts`, `tests/bootstrap.ts`, `tests/database.ts`
- Create: `tests/functional/health.spec.ts`
- Create: `start/routes.ts` (rota `/up`)
- Create: `CLAUDE.md`, `README.md`
- Create: `.github/workflows/ci.yml`

**Interfaces:**
- Produces: `npm test` (Japa, suites `unit` e `functional`), `npm run typecheck`, `npm run lint`; `startTestDatabase()` / `stopTestDatabase()` em `#tests/database`; rota `GET /up`.

- [ ] **Step 1: Criar o repositório no GitHub e o projeto**

```bash
cd /Users/f/Documents/code/sef
git init -b main
npm init adonisjs@latest . -- --kit=web --db=postgres --auth-guard=session
gh repo create sef-escriba --private --source=. --remote=origin
```

Se o starter kit criar Inertia, React ou Tailwind, remova; o projeto usa Edge e CSS próprio. Mantenha Lucid, Vine, Edge, session, shield, auth.

- [ ] **Step 2: Fixar versões de Node e serviços locais**

`.nvmrc`, `mise.toml`, `.tool-versions` com `26.12.1`. `docker-compose.yml` só com `db: postgres:18-bookworm`, banco/usuário `escriba`, porta `${DB_PORT:-5434}:5432`, healthcheck `pg_isready` (como no myjourney42, sem valkey e sem worker).

- [ ] **Step 3: Base de testes com PGlite**

Copie `bin/test.ts`, `tests/database.ts` e `tests/bootstrap.ts` do myjourney42, trocando o prefixo do diretório temporário para `escriba-test-`. Mantenha: migração única no `setup`, `truncate` em `onGroup` e `onTest`, servidor HTTP nas suites `functional`.

- [ ] **Step 4: Escrever o teste da rota de saúde**

`tests/functional/health.spec.ts`:

```ts
test('GET /up responde 200 sem tocar no banco', async ({ client }) => {
  const response = await client.get('/up')
  response.assertStatus(200)
  response.assertTextIncludes('ok')
})
```

- [ ] **Step 5: Rodar e ver falhar**

Run: `npm test -- --files tests/functional/health.spec.ts`
Expected: FAIL, 404.

- [ ] **Step 6: Implementar `GET /up`** em `start/routes.ts`, retornando texto `ok`, sem middleware de auth nem acesso ao banco.

- [ ] **Step 7: Rodar e ver passar**

Run: `npm test && npm run typecheck && npm run lint`
Expected: tudo PASS.

- [ ] **Step 8: CI**

`.github/workflows/ci.yml` com um job `check` em `push` para `main` e `pull_request`: checkout, setup-node lendo `.nvmrc` com cache npm, `npm ci`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`. Actions fixadas por commit SHA com a versão em comentário; `permissions: contents: read`; `APP_KEY` fixo de teste no `env`, como no myjourney42.

- [ ] **Step 9: `CLAUDE.md` e `README.md`**

`README.md`: o que é o Escriba (2 parágrafos da seção 1 do spec), como rodar (`docker compose up -d db`, `cp .env.example .env`, `node ace generate:key`, `node ace migration:run`, `npm run dev`), como testar. `CLAUDE.md`: os quatro níveis de verificação deste repo (`typecheck+lint`, `npm test`), as Global Constraints acima e o link para o spec.

- [ ] **Step 10: Commit e push**

```bash
git add -A
git commit -m "chore: scaffold adonis app with test harness and ci"
git push -u origin main
```

Expected: CI verde no GitHub.

---

### Task 2: Configuração de ambiente, armazenamento e e-mail

**Files:**
- Modify: `start/env.ts`, `.env.example`
- Create: `config/drive.ts`, `config/mail.ts`, `app/mail/log_transport.ts`
- Create: `commands/storage_check.ts`
- Test: `tests/unit/config/drive.spec.ts`, `tests/functional/commands/storage_check.spec.ts`

**Interfaces:**
- Produces: disco único `main` do Drive (S3 quando `S3_BUCKET` definido, senão `fs` em `storage/`); comando `node ace storage:check`; mailer padrão `log`.

Variáveis em `start/env.ts` (todas validadas no boot):
`NODE_ENV, PORT, HOST, LOG_LEVEL, APP_KEY, APP_URL, DATABASE_URL, SESSION_DRIVER, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, S3_BUCKET?, S3_REGION?, S3_ACCESS_KEY_ID?, S3_SECRET_ACCESS_KEY?, MAIL_TRANSPORT?, MAIL_FROM_ADDRESS?, MAIL_FROM_NAME?`.

- [ ] **Step 1: Teste de configuração incompleta do S3**

```ts
test('S3_BUCKET sem S3_REGION falha no boot com mensagem clara', async ({ assert }) => {
  assert.throws(() => buildDriveDisk({ S3_BUCKET: 'b' }), /S3_BUCKET is set but S3_REGION is not/)
})
test('sem S3_BUCKET usa o disco local privado', async ({ assert }) => {
  assert.equal(buildDriveDisk({}).kind, 'fs')
})
```

- [ ] **Step 2: Rodar e ver falhar.** Run: `npm test -- --files tests/unit/config/drive.spec.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar `config/drive.ts`** com `buildDriveDisk(env: Record<string, string | undefined>): { kind: 's3' | 'fs', service }` exportada para teste, seguindo `config/drive.ts` do myjourney42 (S3 da AWS: sem `endpoint`; `visibility: 'private'`; `serveFiles: false`; meia configuração é erro).

- [ ] **Step 4: Teste do comando `storage:check`**

Com o disco `fs`, o comando grava `healthcheck/<uuid>.txt`, lê o mesmo conteúdo, apaga, e sai com código 0 imprimindo `armazenamento ok`. Se a leitura não bater, sai com código 1.

- [ ] **Step 5: Implementar `commands/storage_check.ts`** (`commandName = 'storage:check'`, `startApp: true`).

- [ ] **Step 6: E-mail.** `config/mail.ts` e `app/mail/log_transport.ts` como no myjourney42: padrão `log` quando `MAIL_TRANSPORT` não definido; nenhum transporte real nesta fase.

- [ ] **Step 7: Rodar tudo.** Run: `npm test && npm run typecheck && npm run lint`. Expected: PASS.

- [ ] **Step 8: Commit.** `git commit -m "feat(config): validate env, add drive disk and storage check"`

---

### Task 3: Usuários, auditoria e comando de admin

**Files:**
- Create: `database/migrations/0001_create_users.ts`, `database/migrations/0002_create_audit_events.ts`
- Create: `app/models/user.ts`, `app/models/audit_event.ts`
- Create: `app/domain/email.ts`, `app/services/audit.ts`
- Create: `commands/admin.ts`
- Test: `tests/unit/domain/email.spec.ts`, `tests/functional/commands/admin.spec.ts`

**Interfaces:**
- Produces:
  - Tabela `users`: `id uuid pk`, `email text not null unique` (normalizado), `name text null`, `avatar_url text null`, `google_id text null unique`, `role text not null check in ('admin','revisor','leitor')`, `disabled_at timestamptz null`, `created_at`, `updated_at`.
  - `type Role = 'admin' | 'revisor' | 'leitor'` exportado de `#models/user`.
  - `normalizeEmail(raw: string): string` em `#domain/email`.
  - Tabela `audit_events`: `id uuid pk`, `actor_id uuid null fk users on delete set null`, `action text not null`, `subject_type text null`, `subject_id uuid null`, `data jsonb not null default '{}'`, `created_at`.
  - `audit(event: { action: string; actorId?: string | null; subjectType?: string; subjectId?: string; data?: Record<string, unknown> }, trx?: TransactionClientContract): Promise<void>` em `#services/audit`.
  - Comando `node ace admin <email> [--revoke]`.

- [ ] **Step 1: Testes de `normalizeEmail`**

```ts
assert.equal(normalizeEmail('  Maria.Silva@Gmail.COM '), 'maria.silva@gmail.com')
```

- [ ] **Step 2: Testes do comando admin**

```ts
test('cria um usuário admin pré-autorizado quando o e-mail não existe', ...)
  // depois: users tem 1 linha, email normalizado, role 'admin', google_id null
  // audit_events tem action 'admin_granted'
test('promove um usuário existente', ...)        // role passa de 'leitor' a 'admin'
test('--revoke rebaixa para revisor', ...)        // role 'revisor', audit 'admin_revoked'
test('--revoke em quem não é admin sai com código 1 e não grava nada', ...)
```

- [ ] **Step 3: Rodar e ver falhar.** Run: `npm test -- --files tests/unit/domain/email.spec.ts tests/functional/commands/admin.spec.ts`. Expected: FAIL.

- [ ] **Step 4: Implementar migrações, modelos, `normalizeEmail`, `audit`.** O usuário pré-autorizado (sem `google_id`) é como o primeiro admin entra: o primeiro login Google com o mesmo e-mail vincula o `google_id` (Task 4).

- [ ] **Step 5: Implementar `commands/admin.ts`** com base no `commands/admin.ts` do myjourney42; mudança e auditoria na mesma transação.

- [ ] **Step 6: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 7: Commit.** `git commit -m "feat(users): add users, audit log and admin command"`

---

### Task 4: Convites e decisão de entrada

**Files:**
- Create: `database/migrations/0003_create_invitations.ts`
- Create: `app/models/invitation.ts`
- Create: `app/domain/invitation_state.ts`, `app/domain/tokens.ts`
- Create: `app/services/invitation_service.ts`, `app/services/sign_in_service.ts`
- Create: `app/validators/invitation.ts`
- Test: `tests/unit/domain/invitation_state.spec.ts`, `tests/functional/services/invitation_service.spec.ts`, `tests/functional/services/sign_in_service.spec.ts`

**Interfaces:**
- Consumes: `User`, `Role`, `normalizeEmail`, `audit` (Task 3).
- Produces:
  - Tabela `invitations`: `id uuid pk`, `email text not null` (normalizado, **não** único), `role text not null check in ('revisor','leitor')`, `token_hash text not null unique`, `invited_by uuid not null fk users`, `accepted_by uuid null fk users`, `accepted_at timestamptz null`, `revoked_at timestamptz null`, `expires_at timestamptz not null`, `created_at`.
  - `type InvitationState = 'pending' | 'accepted' | 'revoked' | 'expired'`; `invitationState(inv: Pick<Invitation, 'acceptedAt' | 'revokedAt' | 'expiresAt'>, now: DateTime): InvitationState`. Ordem de precedência: accepted, revoked, expired, pending. Estado nunca é gravado.
  - `newToken(): { token: string; hash: string }`, `hashToken(token: string): string` em `#domain/tokens`.
  - `invitationValidator` (Vine): `email` (e-mail válido), `role` em `['revisor','leitor']`.
  - Em `#services/invitation_service`:
    - `createInvitation(input: { email: string; role: 'revisor' | 'leitor'; invitedBy: User }): Promise<{ invitation: Invitation; link: string }>` (link = `${APP_URL}/convite/${token}`; recusa se já existe usuário ativo com o e-mail: erro `AlreadyAUser`)
    - `revokeInvitation(id: string, actor: User): Promise<void>`
    - `reissueInvitation(id: string, actor: User): Promise<{ invitation: Invitation; link: string }>` (revoga o antigo, cria novo com mesmo e-mail e papel)
    - `findInvitationByToken(token: string): Promise<{ invitation: Invitation; state: InvitationState } | null>`
    - `listInvitations(): Promise<Array<{ invitation: Invitation; state: InvitationState }>>`
  - Em `#services/sign_in_service`:
    - `type GoogleProfile = { id: string; email: string; emailVerified: boolean; name: string | null; avatarUrl: string | null }`
    - `type SignInResult = { ok: true; user: User } | { ok: false; reason: 'email_not_verified' | 'not_invited' | 'disabled' | 'invitation_invalid' | 'invitation_email_mismatch' }`
    - `resolveSignIn(profile: GoogleProfile, inviteToken: string | null): Promise<SignInResult>`

Regras de `resolveSignIn`, nesta ordem:
1. `emailVerified` falso: `email_not_verified`.
2. Com `inviteToken`: convite inexistente ou não `pending`: `invitation_invalid`. E-mail normalizado diferente do convite: `invitation_email_mismatch`. Senão, numa transação: cria o usuário (ou reaproveita um pré-autorizado com o mesmo e-mail, sem rebaixar um admin), grava `google_id`, `name`, `avatar_url`, marca `accepted_at`/`accepted_by`, audita `invitation_accepted`.
3. Sem convite: busca por `google_id`, depois por e-mail. Nenhum: `not_invited`. `disabled_at` preenchido: `disabled`. Usuário pré-autorizado sem `google_id`: vincula. Atualiza nome e avatar. Audita `signed_in`.

- [ ] **Step 1: Testes de `invitationState`** cobrindo os quatro estados e a precedência (aceito e expirado é `accepted`; revogado e expirado é `revoked`).

- [ ] **Step 2: Testes de `invitation_service`**

```ts
test('createInvitation guarda só o hash e devolve link com o token', ...)
  // invitations.token_hash === hashToken(token extraído do link); link começa com APP_URL + '/convite/'
  // expires_at === agora + 7 dias (tolerância de 1 min)
test('createInvitation com role "admin" é rejeitado pelo validator', ...)  // 422 / erro de validação, nada gravado
test('createInvitation para e-mail de usuário ativo lança AlreadyAUser', ...)
test('reissueInvitation revoga o antigo e o token antigo deixa de valer', ...)
```

- [ ] **Step 3: Testes de `resolveSignIn`** (um por regra), incluindo:

```ts
test('aceita convite com e-mail em maiúsculas diferentes', ...)        // convite 'maria@gmail.com', perfil 'Maria@Gmail.com' → ok
test('convite usado de novo → invitation_invalid e nenhum usuário novo', ...)
test('convite revogado → invitation_invalid', ...)
test('convite expirado → invitation_invalid', ...)
test('e-mail diferente do convite → invitation_email_mismatch, convite continua pending', ...)
test('email_verified false → email_not_verified mesmo com convite válido', ...)
test('sem convite e sem usuário → not_invited', ...)
test('usuário desativado → disabled', ...)
test('admin pré-autorizado entra e ganha google_id', ...)
test('convite para e-mail de admin pré-autorizado não o rebaixa', ...)
```

- [ ] **Step 4: Rodar e ver falhar.** Run: `npm test -- --files "tests/**/invitation*" "tests/**/sign_in*"`. Expected: FAIL.

- [ ] **Step 5: Implementar** migração, modelo, domínio, validator e os dois serviços conforme as interfaces.

- [ ] **Step 6: Rodar e ver passar.** Run: `npm test`. Expected: PASS.

- [ ] **Step 7: Commit.** `git commit -m "feat(auth): add invitations and sign-in decision"`

---

### Task 5: Sessão, Google OAuth e proteção das rotas

**Files:**
- Create: `config/ally.ts`, `config/limiter.ts`
- Create: `app/controllers/auth_controller.ts`
- Create: `app/middleware/role_middleware.ts`, `app/middleware/active_user_middleware.ts`
- Modify: `start/kernel.ts`, `start/routes.ts`, `config/session.ts`, `config/shield.ts`
- Create: `database/migrations/0004_create_rate_limits.ts` (tabela do limiter)
- Test: `tests/functional/auth.spec.ts`

**Interfaces:**
- Consumes: `resolveSignIn`, `GoogleProfile`, `SignInResult` (Task 4).
- Produces:
  - Rotas: `GET /auth/google/redirect`, `GET /auth/google/callback`, `POST /sair`. (`GET /entrar` e `GET /convite/:token` ganham template na Task 7; nesta task respondem texto simples para os testes.)
  - Middleware nomeado `role`: `middleware.role(['admin'])`, 403 se o papel não está na lista.
  - Middleware global de rotas autenticadas `activeUser`: se `disabled_at` preenchido, faz logout e redireciona para `/entrar`.
  - Sessão guarda o token de convite pendente em `session.put('inviteToken', token)` ao abrir `/convite/:token`; o callback o consome e apaga.
  - `profileFromAlly(user: AllyUserContract): GoogleProfile` em `auth_controller.ts`.

Configuração: cookie de sessão `httpOnly`, `secure` em produção, `sameSite: 'lax'` (necessário para o retorno do Google). Shield com CSRF ligado. Limiter store `database`: callback limitado a 20 por minuto por IP.

- [ ] **Step 1: Testes funcionais**

```ts
test('rota autenticada sem sessão redireciona para /entrar', ...)
test('callback com resultado not_invited redireciona para /entrar?erro=not_invited sem sessão', ...)
  // dublar o Ally com o fake de @adonisjs/ally nos testes (ally.fake / swap do driver google)
test('callback com convite válido cria sessão e redireciona para /', ...)
test('usuário desativado com sessão aberta é deslogado na próxima requisição', ...)
test('leitor em rota com role(["admin"]) recebe 403', ...)
test('POST /sair encerra a sessão', ...)
```

Se o Ally não tiver fake utilizável na versão instalada, injete um `GoogleProfile` no controller por um binding do container (`app.container.swap`) só nos testes; a lógica coberta continua sendo `resolveSignIn`.

- [ ] **Step 2: Rodar e ver falhar.** Run: `npm test -- --files tests/functional/auth.spec.ts`. Expected: FAIL.

- [ ] **Step 3: Implementar** config do Ally (driver Google, escopos `openid email profile`, callback `${APP_URL}/auth/google/callback`), controller, middlewares, rotas e limiter.

- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npm run typecheck && npm run lint`. Expected: PASS.

- [ ] **Step 5: Commit.** `git commit -m "feat(auth): sign in with google behind invitations"`

---

### Task 6: Mock-ups de todas as telas (portão de design)

**Files:**
- Create: `docs/mockups/index.html` e uma página por tela, `docs/mockups/tokens.css`

Telas (cobrem as fases 0 a 4, para o design ser aprovado de uma vez):
1. Entrar (botão "Entrar com Google"; mensagens para cada `reason` de `SignInResult`)
2. Convite (aceitar; e o caso "você está conectado como X")
3. Acervo (lista agrupada por reunião, busca, filtros, status)
4. Enviar áudios (arrastar vários arquivos, data da reunião editável)
5. Leitura da mensagem (texto, falas, player fixo, clique-para-ouvir, exportar)
6. Revisão (texto editável, painel de sugestões aceitar/rejeitar/editar, aba "Escute estes trechos", trechos fora da mensagem esmaecidos, metadados)
7. Admin: convites (criar, copiar link, reemitir, revogar, estados)
8. Admin: usuários (papel, desativar/reativar)
9. Versões de uma mensagem
10. Celular: acervo, envio e leitura em largura de 390 px

Direção visual livre (a SEF não tem identidade definida), com o nível de acabamento do myjourney42: tokens de cor em CSS custom properties, tema claro e escuro, tipografia cuidadosa, contraste AA. Use a skill `frontend-design:frontend-design`. Conteúdo realista: trechos da mensagem de exemplo do spec, nomes fictícios.

- [ ] **Step 1: Montar as páginas** estáticas (HTML + CSS, JS só para alternar estados de demonstração).
- [ ] **Step 2: Verificar** abrindo cada página no Chrome (desktop 1440 px e 390 px), claro e escuro, sem erros no console.
- [ ] **Step 3: Commit.** `git commit -m "docs(mockups): add screen mockups for review"`
- [ ] **Step 4: PARAR e pedir aprovação ao autor.** Iterar até aprovado. As Tasks 7 e 8 não começam antes disso.

---

### Task 7: Layout, entrar e convite (a partir dos mock-ups aprovados)

**Files:**
- Create: `resources/css/tokens.css`, `resources/css/app.css` (dos mock-ups aprovados)
- Create: `resources/views/layouts/app.edge`, `resources/views/pages/entrar.edge`, `resources/views/pages/convite.edge`, `resources/views/pages/inicio.edge`
- Modify: `app/controllers/auth_controller.ts`, `start/routes.ts`
- Test: `tests/functional/pages.spec.ts`

**Interfaces:**
- Consumes: rotas e middlewares da Task 5; `findInvitationByToken` (Task 4).
- Produces: `GET /entrar`, `GET /convite/:token`, `GET /` (página inicial vazia "Em breve: acervo", só para logados), `GET /perfil` e `POST /perfil` (nome de exibição, 1 a 80 caracteres; avatar vem do Google). Depois de aceitar um convite, o callback redireciona para `/perfil?bem-vindo=1` em vez de `/`.

Textos de erro em `/entrar?erro=<reason>` (pt-BR, copiar exatamente):
- `not_invited`: "Seu acesso ainda não foi liberado. Peça um convite a um administrador."
- `disabled`: "Seu acesso foi desativado. Fale com um administrador."
- `email_not_verified`: "Sua conta Google não tem o e-mail verificado."
- `invitation_invalid`: "Este convite não é mais válido. Peça um novo convite."
- `invitation_email_mismatch`: "Este convite foi enviado para outro e-mail. Entre com a conta Google desse e-mail."

- [ ] **Step 1: Testes**

```ts
test('/entrar?erro=not_invited mostra a mensagem correspondente', ...)
test('/convite/:token válido mostra o e-mail convidado e o botão Entrar com Google', ...)
test('/convite/:token inválido mostra a mensagem de convite inválido', ...)
test('/convite/:token aberto por usuário logado mostra "Você está conectado como" e não altera o convite', ...)
  // convite continua pending, sessão do usuário atual intacta, nenhum inviteToken na sessão
test('POST /perfil salva o nome de exibição; nome vazio → erro de validação', ...)
```

- [ ] **Step 2: Rodar e ver falhar.** Expected: FAIL.
- [ ] **Step 3: Implementar** templates e CSS conforme os mock-ups aprovados.
- [ ] **Step 4: Rodar e ver passar.** Run: `npm test`. Expected: PASS.
- [ ] **Step 5: Verificar no navegador** (`npm run dev`): as páginas batem com os mock-ups, claro e escuro.
- [ ] **Step 6: Commit.** `git commit -m "feat(ui): add layout, sign-in and invitation pages"`

---

### Task 8: Admin: convites e usuários

**Files:**
- Create: `app/controllers/admin/invitations_controller.ts`, `app/controllers/admin/users_controller.ts`
- Create: `app/validators/user_role.ts`
- Create: `resources/views/pages/admin/convites.edge`, `resources/views/pages/admin/usuarios.edge`
- Modify: `start/routes.ts`
- Test: `tests/functional/admin/invitations.spec.ts`, `tests/functional/admin/users.spec.ts`

**Interfaces:**
- Consumes: `createInvitation`, `revokeInvitation`, `reissueInvitation`, `listInvitations` (Task 4); `audit` (Task 3); `middleware.role(['admin'])` (Task 5).
- Produces rotas (todas `role(['admin'])`):
  - `GET /admin/convites`, `POST /admin/convites`, `POST /admin/convites/:id/revogar`, `POST /admin/convites/:id/reemitir`
  - `GET /admin/usuarios`, `POST /admin/usuarios/:id/papel` (corpo `role` em `['revisor','leitor']`), `POST /admin/usuarios/:id/desativar`, `POST /admin/usuarios/:id/reativar`

Regras: o link criado é mostrado uma única vez, com botão "Copiar link" (o token não pode ser recuperado depois; para outro link, reemitir). Admin não altera papel nem desativa outro admin nem a si mesmo pela interface (só pelo comando). Criação de convites limitada a 20 por hora por admin. Toda ação audita (`invitation_created`, `invitation_revoked`, `invitation_reissued`, `role_changed`, `user_disabled`, `user_enabled`).

- [ ] **Step 1: Testes**

```ts
test('admin cria convite e vê o link uma vez', ...)
test('POST /admin/convites com role=admin → 422 e nada gravado', ...)
test('POST /admin/usuarios/:id/papel com role=admin → 422 e papel inalterado', ...)
test('admin não consegue desativar outro admin → 403', ...)
test('revisor em /admin/convites → 403', ...)
test('21º convite na mesma hora → 429', ...)
test('desativar usuário grava disabled_at e audita user_disabled', ...)
```

- [ ] **Step 2: Rodar e ver falhar.** Expected: FAIL.
- [ ] **Step 3: Implementar** controllers, validator, templates conforme mock-ups.
- [ ] **Step 4: Rodar e ver passar.** Run: `npm test && npm run typecheck && npm run lint`. Expected: PASS.
- [ ] **Step 5: Commit.** `git commit -m "feat(admin): manage invitations and users"`

---

### Task 9: Infraestrutura e primeiro deploy

Siga o modelo do odonto-app (`/Users/f/Documents/code/odonto/odonto-app`): `docs/engenharia/deploy.md`, `docs/engenharia/aws.md` e `apps/backend/.railway/railway.ts`. É o mesmo autor e a mesma conta Railway. Diferença: aqui é um app só, na raiz do repositório, com npm (sem workspace pnpm).

**Files:**
- Create: `.railway/railway.ts` (configuração como código, pacote `railway` como devDependency)
- Create: `docs/engenharia/deploy.md`, `docs/engenharia/aws.md`, `docs/engenharia/google.md`
- Create: `docs/adr/0001-fornecedores-e-dados.md`, `docs/adr/0002-configuracao-do-deploy-no-repositorio.md`
- Test: `tests/unit/node_version.spec.ts`

**Interfaces:**
- Consumes: `/up`, `storage:check`, `admin` (Tasks 1 a 3).

**Não usar `railway.json` nem Dockerfile.** O `railway.json` está descontinuado e o Railway deixa de lê-lo em 01/12/2026. A configuração vai em `.railway/railway.ts` com `defineRailway` de `railway/iac`, aplicada por `railway config plan` / `railway config apply`, como no odonto-app:
- `export const partial = 'deploy'`: a partial só é dona do serviço `web`; o Postgres fica de fora, para nenhum `apply` tocar no banco.
- Serviço `web`: `source: github('<dono>/sef-escriba', { checkSuites: true, rootDirectory: null })` (espera o CI), `builder: 'RAILPACK'`, `buildCommand: 'npm run build'`, `start: 'node build/bin/server.js'`, `preDeploy: 'node build/ace.js migration:run --force'`, `healthcheck: '/up'`, `replicas: { 'us-east4': 1 }` (região mais próxima do Brasil), `watchPatterns` que excluem `docs/**` e `*.md` da raiz, `env` com `preserve()` para cada variável da Task 2.
- O Railpack lê a versão do Node do `.tool-versions`. O teste `tests/unit/node_version.spec.ts` falha se `.tool-versions`, `.nvmrc`, `mise.toml` e `engines` divergirem (como no odonto-app). ffmpeg entra na Fase 1, pelo `railpack.json`.

`docs/engenharia/aws.md` (roteiro executável, modelo do `aws.md` do odonto-app):
1. Entrar na conta `sef-escriba` (<id-da-conta-aws>) pela Management Account com **Switch role** para `OrganizationAccountAccessRole`.
2. Conferir que a SCP `<scp-de-regioes>` (no Root da organização) inclui `sa-east-1` no `RegionFloor`. Ela vale também para a conta nova.
3. Bucket `sef-escriba-media` em `sa-east-1`: os quatro bloqueios de acesso público ligados, sem política de bucket, versionamento ligado, SSE-S3, CORS só `PUT` da origem do app expondo `ETag`, lifecycle `envios-incompletos` (aborta multipart incompleto em 1 dia).
4. Usuário IAM `<usuario-iam-do-app>`, sem console, política inline só com `s3:PutObject` e `s3:GetObject` em `arn:aws:s3:::sef-escriba-media/*`, e `s3:DeleteObject` (a exclusão definitiva do admin, spec seção 10; com versionamento, a versão anterior continua recuperável). Chave de acesso no gerenciador de senhas do autor e nas variáveis do `web`.
5. Orçamento: já criado pelo autor em 2026-11-15, **dentro da conta `sef-escriba`** (template Monthly cost budget, `sef-escriba-mensal`, US$5). Na Management Account a conta ainda não aparecia no filtro Linked account por não ter custos. Só documentar.

`docs/engenharia/google.md`: projeto Google Cloud `sef-escriba`, tela de consentimento externa em modo de teste, escopos `openid email profile`, usuários de teste, cliente OAuth Web com redirects `https://<domínio railway>/auth/google/callback` e `http://localhost:3333/auth/google/callback`.

`docs/engenharia/deploy.md`: projeto Railway `sef-escriba`, ambiente `production`, serviços `web` e `Postgres`; como publica (push na `main` com CI verde); como mudar a configuração (`railway config plan`, depois `apply`); primeiro admin com `railway ssh` + `node build/ace.js admin <email>`; verificação com `node build/ace.js storage:check`.

ADR 0001: quais fornecedores recebem quais dados (Railway, AWS, Google; Groq, Anthropic e motor secundário nas fases seguintes), e que pelas APIs não usam dados para treino. ADR 0002: por que configuração como código e não `railway.json`.

- [ ] **Step 1: Teste de versões do Node.** Escrever `tests/unit/node_version.spec.ts`, rodar, ver passar com os quatro arquivos iguais e falhar ao alterar um deles temporariamente.
- [ ] **Step 2: Escrever `.railway/railway.ts` e conferir o plano do Railpack** sem publicar: `railpack info .` com `--build-cmd 'npm run build'` e `--start-cmd 'node build/bin/server.js'`. Expected: Node 26.12.1, npm ci.
- [ ] **Step 3: Escrever os três roteiros e os dois ADRs.**
- [ ] **Step 4: Commit.** `git commit -m "chore(deploy): add railway config as code and infra runbooks"`
- [ ] **Step 5: PARAR e executar os roteiros com o autor** (as contas são dele): criar o projeto e o Postgres no Railway, `railway config plan` e `apply`, variáveis, bucket e usuário IAM, cliente Google. Expected: deploy verde, `/up` responde `ok`, `storage:check` ok, autor entra com Google como admin, convida uma segunda pessoa, ela entra.

---

## Depois desta fase

Planos separados, um por fase do spec: Fase 1 (Transcrição, incluindo fila, worker e ffmpeg), Fase 2 (teste dos motores), Fase 3 (Revisão), Fase 4 (Acervo). Cada um vira um milestone no GitHub, e cada Task uma issue.
