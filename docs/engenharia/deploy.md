# Deploy

**Leia antes de** mexer no projeto do Railway, nas variáveis de produção ou em `.railway/railway.ts`.

## O projeto

| Peça | Como está |
| --- | --- |
| Projeto Railway | `sef-escriba`, ambiente `production` |
| Serviço `web` | o app AdonisJS: HTTP, migração antes de subir, healthcheck em `/up` |
| Serviço `Postgres` | o banco, criado pelo template do Railway, com volume |
| Região | US East, Virginia (`us-east4-eqdc4a`), a mais próxima do Brasil. O `web` e o Postgres juntos |
| Worker | ainda não: entra na Fase 1, com a fila e o ffmpeg |

## Onde a configuração mora

**`.railway/railway.ts` descreve o serviço `web`**: origem (GitHub, `main`), Railpack, comando
de build, comando de subida, a migração antes de subir, healthcheck, `watchPatterns`, réplicas e os nomes das
variáveis (os valores ficam no Railway: `preserve()`). É o *Infrastructure as Code* do Railway; o porquê está no
[ADR 0002](../adr/0002-configuracao-do-deploy-no-repositorio.md).

**O Railway não lê esse arquivo quando publica.** `railway config apply` compara o arquivo com o que o Railway
tem, mostra a diferença, pede confirmação e grava. Os deploys usam o que está gravado.

- **Mudou o `.railway/railway.ts`?** Depois do merge: `railway config plan`, conferir que a diferença é a
  esperada, e `railway config apply`. Um merge sozinho não muda nada no Railway
- **`railway config plan` é só leitura**: mostra se o Railway ainda é o que o repositório diz. Uma mudança feita
  no painel aparece ali, e o próximo `apply` a desfaz
- **O Postgres fica de fora, de propósito.** O arquivo é uma *partial* com nome (`deploy`), dona só do `web`.
  Nenhum `apply` toca o banco
- **Não é `railway.json`** nem Dockerfile: o `railway.json` está descontinuado e o Railway deixa de lê-lo em
  01/12/2026

## Como publica

1. PR para a `main`. O CI (`.github/workflows/ci.yml`) roda typecheck, lint, testes e build, se a PR muda algo
   além de documentação. O admin também pode dar push direto na `main` (bypass do ruleset)
2. Merge, permitido só com o CI verde e a branch em dia com a `main` (ruleset `main`,
   [ADR 0008](../adr/0008-ci-por-escopo-e-push-direto.md))
3. O Railway espera o CI do commit da `main` (`checkSuites: true`). Depois de merge de PR verde, o CI só confere
   que a árvore é a mesma e passa; num push direto que publica, verifica tudo. Monta com Railpack: Node do `mise.toml`
   (igual ao `.tool-versions`, `.nvmrc` e `engines`, por teste), `npm install`, `npm run build`
4. `preDeploy`: `node build/ace.js migration:run --force`, contra o banco de produção. Se falhar, a versão nova
   não sobe e a anterior continua no ar
5. Sobe `node build/bin/server.js`; a versão nova só recebe tráfego quando `/up` responde 200

Só publica commit que muda o que vai para o build: `app/`, `bin/`, `commands/`, `config/`, `database/`, `public/`,
`resources/`, `start/`, e os arquivos da raiz que decidem o build e o Node (`watchPatterns`, lista explícita).
Documentação, testes e CI não publicam. Pasta nova na raiz que entra no build vai para a lista.

## Variáveis do `web`

| Variável | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` (o Railway precisa alcançar o processo) |
| `PORT` | definida pelo Railway; não mexer |
| `TZ` | `UTC` |
| `LOG_LEVEL` | `info` |
| `APP_KEY` | gerar com `node ace generate:key --show`. Trocar desloga todo mundo |
| `APP_URL` | `https://<domínio do web>`, sem barra no fim. Precisa bater com o redirect do Google |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` (referência ao serviço, rede interna) |
| `SESSION_DRIVER` | `cookie` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | do cliente OAuth ([google.md](./google.md)) |
| `S3_BUCKET`, `S3_REGION` | `sef-escriba-media`, `sa-east-1` ([aws.md](./aws.md)) |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | do usuário `<usuario-iam-do-app>` |
| `MAIL_TRANSPORT` | vazio (`log`) até haver domínio de e-mail |

Variável nova no app: entra em `start/env.ts`, em `.env.example` e no `env` de `.railway/railway.ts`, e o valor
no painel do Railway antes do deploy que a exige (o boot valida tudo e falha com o nome da que falta).

## Roteiro do primeiro deploy

Pré-requisitos: `railway login`; o app do Railway no GitHub com acesso a `farchettiensis/sef-escriba` (GitHub,
Settings, Applications, Railway App, Configure; sem isso o `apply` falha com "You don't have access to the GitHub
repo"); o bucket e o usuário IAM ([aws.md](./aws.md)); o cliente OAuth
([google.md](./google.md)), que precisa do domínio do passo 3.

1. **Projeto**: `railway init` com o nome `sef-escriba` (ou pelo painel), e `railway link` nesta pasta
2. **Postgres**: `railway add --database postgres` (ou no painel, **New**, Database, PostgreSQL). Nome do serviço
   `Postgres`. O template cria em US West: `railway service scale --service Postgres us-east=1 us-west=0`
3. **Serviço `web`**: `railway config plan`, conferir que cria o `web` e não toca o Postgres, e `railway config
   apply`. `railway domain --service web` (ou no painel, Settings, Networking, **Generate Domain**): esse é o
   `APP_URL` até haver domínio próprio (hoje, `https://escriba.sefpatobranco.com.br`). Mudou o `APP_URL`, muda o
   CORS do bucket ([`aws.md`](./aws.md), passo 3)
4. **Variáveis**: preencher a tabela acima no painel do `web`
5. **Variáveis do S3**: quando o bucket existir. Sem elas o app sobe com o disco local, que some a cada deploy
6. **Publicar**: o `apply` já publica o último commit da `main`; senão, um merge. Acompanhar no painel
7. **Conferir**:
   - `curl https://<app>/up` responde `ok`
   - `railway ssh --service web -- node build/ace.js storage:check`: `armazenamento ok`
8. **Primeiro admin**: `railway ssh --service web`, depois `node build/ace.js admin <seu e-mail Google>`. O
   primeiro login com Google nesse e-mail vincula a conta
9. **Segunda pessoa**: como admin, criar um convite em `/admin/convites` e mandar o link. A pessoa entra e completa
   o perfil. Com o app publicado no Google, não há lista de teste a manter ([google.md](./google.md))

## Operação

- **Logs**: `railway logs --service web`, ou o painel
- **Promover ou rebaixar admin**: só pelo comando, `node build/ace.js admin <email> [--revoke]`, num
  `railway ssh`. Uma sessão de admin roubada não cria outro admin
- **Backups**: o plano Hobby do Railway não faz backup do Postgres. A cópia diária para o S3 entra na Fase 1
  (C30 no [modelo de ameaças](../threat-model.md))
