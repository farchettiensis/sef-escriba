# Deploy

**Leia antes de** mexer no projeto do Railway, nas variáveis de produção ou em `.railway/railway.ts`.

## O projeto

| Peça | Como está |
| --- | --- |
| Projeto Railway | `sef-escriba`, ambiente `production` |
| Serviço `web` | o app AdonisJS: HTTP, migração antes de subir, healthcheck em `/up` |
| Serviço `Postgres` | o banco, criado pelo template do Railway, com volume |
| Região | US East, Virginia (`us-east4-eqdc4a`), a mais próxima do Brasil. `web`, `worker` e Postgres juntos |
| Serviço `worker` | ativo em produção desde 20/11/2026 (#27), consumindo a fila; primeira transcrição real confirmada |

## Onde a configuração mora

**`.railway/railway.ts` descreve os serviços `web` e `worker`**: origem (GitHub, `main`), Railpack, comando
de build, comando de subida, a migração antes de subir, healthcheck, `watchPatterns`, réplicas e os nomes das
variáveis (segredos e valores do app ficam no Railway: `preserve()`; o pacote apt é literal). É o *Infrastructure as Code* do Railway; o porquê está no
[ADR 0002](../adr/0002-configuracao-do-deploy-no-repositorio.md).

**O Railway não lê esse arquivo quando publica.** `railway config apply` compara o arquivo com o que o Railway
tem, mostra a diferença, pede confirmação e grava. Os deploys usam o que está gravado.

- **Mudou o `.railway/railway.ts`?** Depois do merge: `railway config plan`, conferir que a diferença é a
  esperada, e `railway config apply`. Um merge sozinho não muda nada no Railway
- **`railway config plan` é só leitura**: mostra se o Railway ainda é o que o repositório diz. Uma mudança feita
  no painel aparece ali, e o próximo `apply` a desfaz
- **O Postgres fica de fora, de propósito.** O arquivo é uma *partial* com nome (`deploy`), dona do `web` e do `worker`.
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
5. O `web` sobe `node build/bin/server.js`; a versão nova só recebe tráfego quando `/up` responde 200
6. O `worker` constrói o mesmo app, do mesmo repositório e branch, com Railpack e `npm run build`, e sobe
   `node build/ace.js queue:work`. O pacote apt `ffmpeg` inclui ffprobe na imagem final
   (`RAILPACK_DEPLOY_APT_PACKAGES="... ffmpeg"`, preservando os pacotes padrão do Railpack). Sem servidor HTTP,
   domínio, healthcheck HTTP ou `preDeploy`: só o `web` migra o banco. Uma réplica, concorrência 1
   (`config/queue.ts`, C18, C22); manter as migrações do `web` concluídas antes de iniciar o worker novo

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

## Variáveis do `worker` (C29)

Definir no serviço `worker`, ambiente `production`; não copiar todas as variáveis do `web` nem usar segredos
compartilhados do projeto. O IaC preserva os valores que o operador preencher.

| Variável | Valor |
| --- | --- |
| `NODE_ENV` | `production` |
| `HOST` | `0.0.0.0` |
| `PORT` | `3333` (exigida pelo esquema comum; nenhum HTTP escuta aqui) |
| `TZ` | `UTC` |
| `LOG_LEVEL` | `info` |
| `APP_URL` | `https://escriba.sefpatobranco.com.br` |
| `SESSION_DRIVER` | `memory` (exigida pelo esquema comum; não há sessão HTTP) |
| `DATABASE_URL` | `${{Postgres.DATABASE_URL}}` |
| `S3_BUCKET` | `sef-escriba-media` |
| `S3_REGION` | `sa-east-1` |
| `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | preencher manualmente com as chaves do usuário `<usuario-iam-do-app>` |
| `GROQ_API_KEY` | preencher manualmente com a chave própria de produção da organização SEF Escriba |
| `RAILPACK_DEPLOY_APT_PACKAGES` | `... ffmpeg` (já definido pelo IaC; precisa existir antes do build) |

`HOST`, `PORT`, `APP_URL` e `SESSION_DRIVER` são exigidas por `start/env.ts` também no worker, mesmo sem HTTP.
`TZ` fixa o fuso do processo. Os únicos segredos são banco, S3 e Groq. **Não definir `APP_KEY` nem
`GOOGLE_CLIENT_SECRET`**: `start/process_env.ts` recusa o boot com qualquer uma delas preenchida em produção.
Também exige `S3_BUCKET` e `GROQ_API_KEY`; `config/drive.ts` exige as outras três variáveis S3 com o bucket.
Não definir `DEV_LOGIN=true`. O `web` recusa `GROQ_API_KEY` em produção. Não é necessária uma variável para
escolher o papel: o comando `queue:work` o determina antes do boot.

## Ativar o worker e verificar produção (#27)

1. Com a PR mergeada e o `web` atualizado, rodar `railway config plan`. O plano deve apenas criar `worker`,
   preservando `web` e Postgres. **Obter o ok do responsável antes de qualquer alteração no Railway**, inclusive
   criação, variáveis ou deploy. O merge sozinho não cria o serviço.
2. Aplicar o plano autorizado; preencher a tabela acima no worker, com os segredos pelo responsável. Não duplicar
   o serviço `web`, para não herdar chaves de sessão e OAuth. O primeiro boot pode falhar enquanto faltam valores;
   completar o ambiente e publicar novamente antes de esperar consumo da fila.
3. Conferir no build a instalação de ffmpeg; no serviço, `ffmpeg -version` e `ffprobe -version`. Conferir boot
   sem erro de C29 e o consumo da fila existente, sem reenfileirar o áudio e gerar trabalho duplicado.
4. `railway ssh --service web -- node build/ace.js storage:check`: deve responder
   `armazenamento ok (s3, bucket sef-escriba-media, sa-east-1)`. Esse comando é papel `web`; rodá-lo com as
   variáveis do worker falha na validação por não ter as chaves do web (C29).
5. Acompanhar `railway logs --service worker`. Cronometrar do início do consumo do áudio até `pronta`, distinguindo
   a espera anterior na fila, o preparo e a chamada da Groq. O evento `groq respondeu` registra `elapsedMs`
   (do início do pedido até receber os cabeçalhos), `status`, `requestId` e `rateLimits`, uma lista explícita dos
   seis cabeçalhos de áudio e pedidos, com valores curtos e validados. Não registra corpo, texto ou credenciais (C23).
   Só os cabeçalhos presentes e válidos aparecem; ausência não significa cota ilimitada. Guardar na PR o tempo
   observado e esses limites reais para decidir sobre a Groq (B7, C22, [groq.md](./groq.md)).
6. Conferir a mensagem `pronta`, tocar e baixar o áudio. Exclusão definitiva é irreversível: ensaiar com uma
   mensagem descartável autorizada pelo responsável, nunca apagar o primeiro envio real só para verificar a infra.

IaC aplicado em produção em 20/11/2026 (#27), com plano sem diferenças após a aplicação. O `web` atualizado
passou no `storage:check` (escrita, leitura e exclusão no bucket). O build do worker confirmou ffmpeg instalado;
a primeira transcrição real foi concluída em 20/11/2026, com as chaves preenchidas pelo responsável. Uma réplica do worker
acrescenta consumo de CPU e memória no Railway; a Groq continua no plano gratuito, sem forma de pagamento (C22).

## Primeira transcrição em produção

Em 20/11/2026, o áudio que aguardava o worker (17 min 34,747 s) foi convertido e transcrito com sucesso, com
154 segmentos e resposta da Groq HTTP 200. O início do worker foi anunciado às 16:55:29,313 (Brasília),
o preparo terminou às 16:55:39,749 e a transcrição terminou às 16:55:47,459: **18,146 s desde o anúncio do
worker**, incluindo conexão e consumo da fila. Não há log do início exato do job; esse intervalo não é uma
medição isolada de CPU do preparo. A chamada da Groq levou **6.169 ms até receber os cabeçalhos**.
O áudio já estava confirmado desde 14:49:40,975: cerca de 2 h 5 min de espera anterior sem worker.

A resposta conferida foi persistida e a mensagem chegou a `pronta`, depois passou a `em_revisao`.
`storage:check` passou em produção. Reprodução e download pelo navegador e exclusão definitiva de mensagem
descartável ainda não foram validados nesta sessão. Os limites observados estão em [groq.md](./groq.md)
e na [PR #60](https://github.com/farchettiensis/sef-escriba/pull/60).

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

- **Logs**: `railway logs --service web` e `railway logs --service worker`, ou o painel
- **Promover ou rebaixar admin**: só pelo comando, `node build/ace.js admin <email> [--revoke]`, num
  `railway ssh`. Uma sessão de admin roubada não cria outro admin
- **Backups**: o plano Hobby do Railway não faz backup do Postgres. A cópia diária para o S3 entra na Fase 1
  (C30 no [modelo de ameaças](../threat-model.md))
