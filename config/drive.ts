import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'

/*
|--------------------------------------------------------------------------
| Onde ficam os áudios e as exportações
|--------------------------------------------------------------------------
|
| Um disco só, `main`, com dois backends:
|
|   fs  desenvolvimento e testes, em storage/. Sem credenciais nem rede.
|   s3  produção, no bucket privado da conta AWS sef-escriba.
|
| Meia configuração do S3 é erro de boot: cair para o disco local porque faltou
| uma chave gravaria áudios num disco que some no próximo deploy.
|
| `serveFiles: false`: nenhuma rota serve arquivos do disco. O navegador toca e
| baixa por URL assinada de curta duração.
|
*/

type DriveEnv = Record<string, string | undefined>

type S3Key = 'S3_REGION' | 'S3_ACCESS_KEY_ID' | 'S3_SECRET_ACCESS_KEY'

export function buildDriveDisk(values: DriveEnv) {
  const bucket = values.S3_BUCKET
  if (bucket === undefined || bucket === '') {
    return {
      kind: 'fs' as const,
      service: services.fs({
        location: app.makePath('storage'),
        visibility: 'private',
        serveFiles: false,
      }),
    }
  }

  const required = (name: S3Key) => {
    const value = values[name]
    if (value === undefined || value === '') {
      throw new Error(
        `S3_BUCKET is set but ${name} is not: storage would silently fall back to a disk that does not survive a deploy`
      )
    }
    return value
  }

  return {
    kind: 's3' as const,
    service: services.s3({
      bucket,
      region: required('S3_REGION'),
      credentials: {
        accessKeyId: required('S3_ACCESS_KEY_ID'),
        secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
      },
      visibility: 'private',
    }),
  }
}

const disk = buildDriveDisk({
  S3_BUCKET: env.get('S3_BUCKET'),
  S3_REGION: env.get('S3_REGION'),
  S3_ACCESS_KEY_ID: env.get('S3_ACCESS_KEY_ID'),
  S3_SECRET_ACCESS_KEY: env.get('S3_SECRET_ACCESS_KEY'),
})

const driveConfig = defineConfig({
  default: 'main',
  services: { main: disk.service },
})

export default driveConfig

declare module '@adonisjs/drive/types' {
  export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
