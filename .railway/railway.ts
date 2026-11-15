import { defineRailway, github, preserve, project, service } from 'railway/iac'

/**
 * Configuração do deploy do serviço `web`, ambiente production. O Railway não
 * lê este arquivo ao publicar: `railway config apply` grava a configuração no
 * Railway, e os deploys usam o que está lá (docs/engenharia/deploy.md).
 *
 * Partial com nome, de propósito: um apply do projeto inteiro apaga o que o
 * arquivo omite, e o Postgres fica de fora para nenhum apply tocar no banco.
 * Esta partial é dona só do `web`.
 */
export const partial = 'deploy'

/**
 * O que publica o `web`, casado a partir da raiz do repositório: tudo, menos
 * `docs/` e os `*.md` da raiz, que o CI não lê e não mudam o app.
 */
const WEB_DEPLOYS = ['/**', '!/docs/**', '!/*.md']

export default defineRailway(() => {
  const web = service('web', {
    // `checkSuites` é o "Wait for CI": só publica commit com CI verde.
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
    // A região do Railway mais próxima do Brasil.
    replicas: { 'us-east4': 1 },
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
      // E-mail: `log` até haver domínio (spec, seção 8).
      MAIL_TRANSPORT: preserve(),
      MAIL_FROM_ADDRESS: preserve(),
      MAIL_FROM_NAME: preserve(),
    },
  })

  return project('sef-escriba', { resources: [web] })
})
