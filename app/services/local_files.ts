import router from '@adonisjs/core/services/router'
import type { Router } from '@adonisjs/core/http'
import { isMessageKey } from '#domain/audio_formats'

/*
|--------------------------------------------------------------------------
| Rotas locais que fazem o papel do S3 (ADR 0010)
|--------------------------------------------------------------------------
|
| Só com o disco `fs` e fora da produção. As URLs são assinadas com a
| APP_KEY, com a mesma validade das do S3, e a assinatura cobre a chave e a
| query: o tipo e o tamanho do envio, o tipo e o Content-Disposition da
| leitura. Cada modo tem o seu propósito, para que uma URL de leitura não
| sirva para gravar.
|
*/

export const LOCAL_FILES_PATTERN = '/arquivos/local/*'

export const LOCAL_PURPOSE = {
  upload: 'arquivos-local:envio',
  read: 'arquivos-local:leitura',
} as const

export type LocalMode = keyof typeof LOCAL_PURPOSE

export function localFilesEnabled(options: { disk: 'fs' | 's3'; nodeEnv: string | undefined }) {
  return options.disk === 'fs' && options.nodeEnv !== 'production'
}

type RouteRegistrar = Pick<Router, 'get' | 'put'>

/**
 * Registra as duas rotas se `localFilesEnabled`; devolve se registrou. Em
 * produção, ou com S3, o servidor não recebe nem serve arquivo nenhum (C15).
 */
export function registerLocalFileRoutes(
  registrar: RouteRegistrar,
  options: Parameters<typeof localFilesEnabled>[0]
): boolean {
  if (!localFilesEnabled(options)) return false
  const LocalFilesController = () => import('#controllers/local_files_controller')
  registrar.put(LOCAL_FILES_PATTERN, [LocalFilesController, 'upload'])
  registrar.get(LOCAL_FILES_PATTERN, [LocalFilesController, 'read'])
  return true
}

/** URL relativa e assinada para uma chave de mensagem. */
export function signLocalUrl(
  key: string,
  mode: LocalMode,
  options: { qs: Record<string, string>; expiresIn: string | number }
): string {
  if (!isMessageKey(key)) throw new Error('refusing to sign a key outside mensagens/')
  return router.makeSignedUrl(
    LOCAL_FILES_PATTERN,
    { '*': key.split('/') },
    {
      disableRouteLookup: true,
      qs: options.qs,
      expiresIn: options.expiresIn,
      purpose: LOCAL_PURPOSE[mode],
    }
  )
}

type FlydriveOptions = { expiresIn?: string | number; [key: string]: unknown }

function required<T>(value: T | undefined, name: string): T {
  if (value === undefined || value === null || value === '') {
    throw new Error(`local signed URL needs ${name}`)
  }
  return value
}

/**
 * O `urlBuilder` do disco `fs` (config/drive.ts). Recebe as mesmas opções que
 * o driver do S3 recebe de `#services/audio_storage`.
 */
export const localUrlBuilder = {
  async generateSignedUploadURL(key: string, _path: string, options: FlydriveOptions) {
    return signLocalUrl(key, 'upload', {
      qs: {
        type: required(options.contentType as string | undefined, 'contentType'),
        size: String(required(options.ContentLength as number | undefined, 'ContentLength')),
      },
      expiresIn: required(options.expiresIn, 'expiresIn'),
    })
  },

  async generateSignedURL(key: string, _path: string, options: FlydriveOptions) {
    const qs: Record<string, string> = {
      type: required(options.contentType as string | undefined, 'contentType'),
    }
    if (options.contentDisposition) qs.disposition = options.contentDisposition as string
    return signLocalUrl(key, 'read', { qs, expiresIn: required(options.expiresIn, 'expiresIn') })
  },
}
