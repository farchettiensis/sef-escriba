import env from '#start/env'
import app from '@adonisjs/core/services/app'
import { defineConfig, services } from '@adonisjs/drive'
import { FSDriver } from '@adonisjs/drive/drivers/fs'
import type { S3DriverOptions } from '@adonisjs/drive/drivers/s3/types'
import { localUrlBuilder } from '#services/local_files'
import { s3UrlBuilder } from '#services/s3_urls'

/*
|--------------------------------------------------------------------------
| Onde ficam os áudios e as exportações
|--------------------------------------------------------------------------
|
| Um disco só, `main`, com dois backends:
|
|   fs  desenvolvimento, em storage/, e testes, em tmp/storage/. Sem
|       credenciais nem rede. As URLs assinadas apontam para as rotas locais
|       de app/services/local_files.ts (ADR 0010).
|   s3  produção, no bucket privado da conta AWS sef-escriba.
|
| Meia configuração do S3 é erro de boot: cair para o disco local porque faltou
| uma chave gravaria áudios num disco que some no próximo deploy.
|
| Nenhuma rota serve o disco inteiro: o `fs` é o FSDriver puro, sem o
| `serveFiles` do Adonis, que descartaria o `urlBuilder`. O navegador toca e
| baixa por URL assinada de curta duração.
|
*/

type DriveEnv = Record<string, string | undefined>

type S3Key = 'S3_REGION' | 'S3_ACCESS_KEY_ID' | 'S3_SECRET_ACCESS_KEY'

export function buildDriveDisk(values: DriveEnv, location = app.makePath('storage')) {
  const bucket = values.S3_BUCKET
  if (bucket === undefined || bucket === '') {
    if (
      ['S3_REGION', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY'].some(
        (name) => values[name] !== undefined && values[name] !== ''
      )
    ) {
      throw new Error('S3 configuration is incomplete: S3_BUCKET is not set')
    }
    return {
      kind: 'fs' as const,
      service: () => new FSDriver({ location, visibility: 'private', urlBuilder: localUrlBuilder }),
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

  const options: S3DriverOptions = {
    bucket,
    region: required('S3_REGION'),
    credentials: {
      accessKeyId: required('S3_ACCESS_KEY_ID'),
      secretAccessKey: required('S3_SECRET_ACCESS_KEY'),
    },
    visibility: 'private',
    /*
     * Sem isto, o SDK põe na URL de PUT um checksum CRC32 do corpo vazio, e o
     * S3 recusa o envio do navegador (BadDigest).
     */
    requestChecksumCalculation: 'WHEN_REQUIRED',
    /* Assina o Content-Type do PUT, que o SDK deixaria de fora (C15). */
    urlBuilder: s3UrlBuilder,
  }

  return { kind: 's3' as const, options, service: services.s3(options) }
}

/** Raiz do disco `fs`; as rotas locais gravam aqui (ADR 0010). */
export const localStorageRoot = app.inTest ? app.tmpPath('storage') : app.makePath('storage')

const disk = buildDriveDisk(
  {
    S3_BUCKET: env.get('S3_BUCKET'),
    S3_REGION: env.get('S3_REGION'),
    S3_ACCESS_KEY_ID: env.get('S3_ACCESS_KEY_ID'),
    S3_SECRET_ACCESS_KEY: env.get('S3_SECRET_ACCESS_KEY'),
  },
  localStorageRoot
)

/** Qual disco está por trás do `main`: decide se as rotas locais existem. */
export const storageKind = disk.kind

/** As opções do S3, quando é ele: o worker baixa o original com `IfMatch` (C15). */
export const s3Options = disk.kind === 's3' ? disk.options : undefined

const driveConfig = defineConfig({
  default: 'main',
  services: { main: disk.service },
})

export default driveConfig

declare module '@adonisjs/drive/types' {
  export interface DriveDisks extends InferDriveDisks<typeof driveConfig> {}
}
