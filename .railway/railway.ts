import { defineRailway, github, preserve, project, service } from 'railway/iac'

/**
 * Configuração do deploy dos serviços `web` e `worker`, ambiente production. O Railway não
 * lê este arquivo ao publicar: `railway config apply` grava a configuração no
 * Railway, e os deploys usam o que está lá (docs/engenharia/deploy.md).
 *
 * Partial com nome, de propósito: um apply do projeto inteiro apaga o que o
 * arquivo omite, e o Postgres fica de fora para nenhum apply tocar no banco.
 * Esta partial é dona do `web` e do `worker`.
 */
export const partial = 'deploy'

/**
 * O que publica o `web`, casado a partir da raiz do repositório: o código que vai
 * para o build e os arquivos que decidem o que se instala e em que Node roda.
 * Lista explícita, sem negação: `['/**', '!/docs/**', '!/*.md']` fez o Railway
 * pular um deploy que mudava `public/` e `resources/` ("No changes to watched
 * files"). Pasta nova na raiz que vai para o build entra aqui e no `push.paths`
 * de `.github/workflows/ci.yml`.
 */
const WEB_DEPLOYS = [
  '/app/**',
  '/bin/**',
  '/commands/**',
  '/config/**',
  '/database/**',
  '/public/**',
  '/resources/**',
  '/start/**',
  '/ace.js',
  '/adonisrc.ts',
  '/tsconfig.json',
  '/package.json',
  '/package-lock.json',
  '/mise.toml',
  '/.nvmrc',
  '/.tool-versions',
]

export default defineRailway(() => {
  const web = service('web', {
    // "Wait for CI": publica só depois do CI do commit. Num merge de PR verde o CI
    // da main só confere a árvore e passa; num push direto, verifica tudo
    // (docs/adr/0008-ci-por-escopo-e-push-direto.md).
    source: github('farchettiensis/sef-escriba', {
      checkSuites: true,
      rootDirectory: null,
    }),
    build: {
      // Railpack lê a versão do Node do `mise.toml`; os quatro arquivos de versão são iguais por teste
      // (tests/unit/node_version.spec.ts). Instala com `npm install`, respeitando o package-lock.
      builder: 'RAILPACK',
      buildCommand: 'npm run build',
      watchPatterns: WEB_DEPLOYS,
    },
    start: 'node build/bin/server.js',
    // Roda contra o banco de produção antes de a nova versão subir, em todo deploy.
    preDeploy: 'node build/ace.js migration:run --force',
    // A nova versão só entra no ar quando /up responde 200 (start/routes.ts).
    healthcheck: '/up',
    // US East (Virginia), a região do Railway mais próxima do Brasil, a mesma do
    // Postgres. `us-east4` está descontinuada e foi trocada por esta.
    replicas: { 'us-east4-eqdc4a': 1 },
    env: {
      NODE_ENV: preserve(),
      PORT: preserve(),
      HOST: preserve(),
      LOG_LEVEL: preserve(),
      TZ: preserve(),
      APP_KEY: preserve(),
      APP_URL: preserve(),
      // Referência ao Postgres do projeto: ${{Postgres.DATABASE_URL}}.
      DATABASE_URL: preserve(),
      SESSION_DRIVER: preserve(),
      // Login com Google (docs/engenharia/google.md).
      GOOGLE_CLIENT_ID: preserve(),
      GOOGLE_CLIENT_SECRET: preserve(),
      // Áudios e exportações (docs/engenharia/aws.md).
      S3_BUCKET: preserve(),
      S3_REGION: preserve(),
      S3_ACCESS_KEY_ID: preserve(),
      S3_SECRET_ACCESS_KEY: preserve(),
      // E-mail: `log` até haver domínio (docs/adr/0004-acesso-por-convite-com-google.md).
      MAIL_TRANSPORT: preserve(),
      MAIL_FROM_ADDRESS: preserve(),
      MAIL_FROM_NAME: preserve(),
    },
  })

  const worker = service('worker', {
    // Mesmo app, origem e build do web; só o comando e o ambiente do processo mudam.
    source: github('farchettiensis/sef-escriba', {
      checkSuites: true,
      rootDirectory: null,
    }),
    build: {
      builder: 'RAILPACK',
      buildCommand: 'npm run build',
      watchPatterns: WEB_DEPLOYS,
    },
    start: 'node build/ace.js queue:work',
    // Sem HTTP, domínio ou migração: o preDeploy do web é dono do esquema.
    replicas: { 'us-east4-eqdc4a': 1 },
    env: {
      NODE_ENV: preserve(),
      PORT: preserve(),
      HOST: preserve(),
      LOG_LEVEL: preserve(),
      TZ: preserve(),
      APP_URL: preserve(),
      SESSION_DRIVER: preserve(),
      DATABASE_URL: preserve(),
      // C29: nenhum segredo de sessão ou OAuth; produção recusa essas chaves.
      S3_BUCKET: preserve(),
      S3_REGION: preserve(),
      S3_ACCESS_KEY_ID: preserve(),
      S3_SECRET_ACCESS_KEY: preserve(),
      GROQ_API_KEY: preserve(),
      // ffmpeg e ffprobe na imagem final, preservando os pacotes padrão do Railpack.
      RAILPACK_DEPLOY_APT_PACKAGES: '... ffmpeg',
    },
  })

  return project('sef-escriba', { resources: [web, worker] })
})
