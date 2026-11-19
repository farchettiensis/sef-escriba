import { randomUUID } from 'node:crypto'
import { createWriteStream } from 'node:fs'
import { mkdir, rename, rm, stat } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { HttpContext } from '@adonisjs/core/http'
import drive from '@adonisjs/drive/services/main'
import { localStorageRoot } from '#config/drive'
import { isMessageKey } from '#domain/audio_formats'
import { LOCAL_PURPOSE } from '#services/local_files'

/*
|--------------------------------------------------------------------------
| O papel do S3 em desenvolvimento e nos testes (ADR 0010, C15, C17)
|--------------------------------------------------------------------------
|
| Registradas só com o disco `fs` e fora da produção
| (app/services/local_files.ts). Recusam como o S3 recusaria: chave fora de
| mensagens/, assinatura errada ou vencida, tipo ou tamanho diferente do
| assinado. A assinatura é a autorização: não há sessão nem CSRF aqui.
|
| Nenhum log com a URL (C23): as recusas respondem direto, sem exceção.
|
*/

function keyOf(params: Record<string, unknown>): string | null {
  const segments = params['*']
  if (!Array.isArray(segments)) return null
  const key = segments.join('/')
  return isMessageKey(key) ? key : null
}

const FORBIDDEN = 'Assinatura inválida ou vencida.'

export default class LocalFilesController {
  async upload({ request, response, params }: HttpContext) {
    const key = keyOf(params)
    if (!key || !request.hasValidSignature(LOCAL_PURPOSE.upload)) {
      return response.forbidden(FORBIDDEN)
    }

    const { type, size } = request.qs() as { type: string; size: string }
    const signedSize = Number(size)
    if (request.header('content-type') !== type) return response.forbidden(FORBIDDEN)

    const declared = request.header('content-length')
    if (declared === undefined) return response.status(411).send('Content-Length obrigatório.')
    const declaredSize = Number(declared)
    if (declaredSize > signedSize) return response.status(413).send('Arquivo maior que o assinado.')
    if (declaredSize !== signedSize) return response.forbidden(FORBIDDEN)

    /*
     * Grava ao lado e só então renomeia para a chave (rename é atômico no
     * mesmo diretório): um envio interrompido, ou com menos bytes que os
     * assinados, não deixa meio arquivo no lugar do original. O parser HTTP do
     * Node não lê além do Content-Length, que já é o tamanho assinado.
     */
    const target = join(localStorageRoot, key)
    const partial = join(dirname(target), `.envio-${randomUUID()}`)
    try {
      await mkdir(dirname(target), { recursive: true })
      await pipeline(request.request, createWriteStream(partial, { flags: 'wx' }))
      const written = await stat(partial)
      if (written.size !== signedSize) throw new Error('size differs from signed')
      await rename(partial, target)
    } catch {
      await rm(partial, { force: true })
      return response.badRequest('Envio incompleto.')
    }
    return response.status(200).send('')
  }

  async read({ request, response, params }: HttpContext) {
    const key = keyOf(params)
    if (!key || !request.hasValidSignature(LOCAL_PURPOSE.read)) {
      return response.forbidden(FORBIDDEN)
    }

    const disk = drive.use()
    if (!(await disk.exists(key))) return response.notFound('Arquivo não encontrado.')

    const { type, disposition } = request.qs() as { type: string; disposition?: string }
    const { contentLength } = await disk.getMetaData(key)

    response.header('Content-Type', type)
    response.header('Content-Length', contentLength)
    if (disposition) response.header('Content-Disposition', disposition)
    /*
     * Em produção o áudio vem da origem do S3 (C17). Aqui vem da origem do
     * app, então a resposta não roda como página: sem script, sem nada.
     */
    response.header('Content-Security-Policy', "sandbox; default-src 'none'")
    response.header('X-Content-Type-Options', 'nosniff')
    response.header('Cache-Control', 'private, no-store')
    return response.stream(await disk.getStream(key))
  }
}
