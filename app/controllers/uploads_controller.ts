import type { HttpContext } from '@adonisjs/core/http'
import { errors as vineErrors } from '@vinejs/vine'
import { errors as limiterErrors } from '@adonisjs/limiter'
import env from '#start/env'
import { storageKind } from '#config/drive'
import { UPLOADS_PER_DAY, uploadLimiter, uploadLimiterKey } from '#start/limiter'
import { canPerformMessageAction } from '#domain/permissions'
import { AUDIO_FORMATS, MAX_AUDIO_BYTES } from '#domain/audio_formats'
import { uploadValidator } from '#validators/upload'
import {
  checkUpload,
  confirmUpload,
  ownUpload,
  startUpload,
  today,
  uploadsEnabled,
  type UploadRefusal,
} from '#services/uploads'

/*
|--------------------------------------------------------------------------
| Enviar áudios (C9, C14, C15, C22)
|--------------------------------------------------------------------------
|
| A página e os dois pedidos do envio. Os pedidos respondem JSON, com o
| motivo de cada recusa em pt-BR, para a tela mostrar por arquivo. A URL
| assinada vai só na resposta; nunca para log (C23).
|
*/

const FORMATS = Object.keys(AUDIO_FORMATS)
  .map((extension) => extension.toUpperCase())
  .join(', ')
  .replace(/, ([^,]+)$/, ' ou $1')

/* Os mesmos textos vão para a página, que recusa antes de pedir (enviar.js). */
const REFUSALS: Record<UploadRefusal, { motivo: UploadRefusal; erro: string; detalhe: string }> = {
  formato: {
    motivo: 'formato',
    erro: 'Formato não aceito',
    detalhe: `Envie um áudio em ${FORMATS}.`,
  },
  tamanho: {
    motivo: 'tamanho',
    erro: 'Maior que 100 MB',
    detalhe: 'Converta para M4A ou MP3, ou envie pelo WhatsApp, que já reduz o tamanho.',
  },
  data: { motivo: 'data', erro: 'Data inválida', detalhe: 'Escolha a data da reunião, até hoje.' },
}

const DISABLED = {
  erro: 'Envio desligado',
  detalhe: 'O lugar onde o Escriba guarda os áudios ainda não está pronto.',
}

function enabled() {
  return uploadsEnabled({ disk: storageKind, nodeEnv: env.get('NODE_ENV') })
}

function hoursFrom(seconds: number) {
  const hours = Math.max(1, Math.ceil(seconds / 3600))
  return hours === 1 ? '1 hora' : `${hours} horas`
}

export default class UploadsController {
  /** GET /enviar */
  async show({ view }: HttpContext) {
    return view.render('pages/enviar', {
      enabled: enabled(),
      formats: FORMATS,
      extensions: Object.keys(AUDIO_FORMATS).join(','),
      maxBytes: MAX_AUDIO_BYTES,
      today: today(),
      perDay: UPLOADS_PER_DAY,
      refusals: JSON.stringify(REFUSALS),
    })
  }

  /** POST /enviar/arquivos: cria a mensagem em `enviando` e devolve a URL de PUT. */
  async store({ auth, request, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'enviar'))
      return response.forbidden({ erro: 'Sem permissão' })
    if (!enabled()) return response.serviceUnavailable(DISABLED)

    let input
    try {
      input = await uploadValidator.validate(request.only(['nome', 'tamanho', 'dataReuniao']))
    } catch (error) {
      if (error instanceof vineErrors.E_VALIDATION_ERROR) {
        return response.unprocessableEntity({
          erro: 'Pedido inválido',
          detalhe: 'Recarregue a página e tente de novo.',
        })
      }
      throw error
    }

    const declared = { filename: input.nome, size: input.tamanho, heldOn: input.dataReuniao }
    const check = checkUpload(declared)
    if (!check.ok) return response.unprocessableEntity(REFUSALS[check.reason])

    try {
      await uploadLimiter().consume(uploadLimiterKey(user.id))
    } catch (error) {
      if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
        return response.tooManyRequests({
          erro: 'Limite do dia atingido',
          detalhe: `Cada pessoa envia até ${UPLOADS_PER_DAY} áudios por dia. Tente de novo em ${hoursFrom(error.response.availableIn)}.`,
        })
      }
      throw error
    }

    let started
    try {
      started = await startUpload(user, { ...declared, extension: check.extension })
    } catch (error) {
      /* Sem mensagem criada, o envio não conta para o limite. */
      await uploadLimiter().decrement(uploadLimiterKey(user.id))
      throw error
    }
    const { message, url } = started
    return response.created({ id: message.id, url, contentType: message.contentType })
  }

  /** POST /enviar/arquivos/:id/confirmar: confere o objeto e passa para `enviada`. */
  async confirm({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    if (!canPerformMessageAction(user, 'enviar'))
      return response.forbidden({ erro: 'Sem permissão' })
    if (!enabled()) return response.serviceUnavailable(DISABLED)

    const message = await ownUpload(user, String(params.id))
    if (!message) return response.notFound({ erro: 'Envio não encontrado' })
    /* Já confirmada: a resposta anterior se perdeu no caminho; confirmar de novo não muda nada. */
    if (message.status !== 'enviando')
      return response.ok({ id: message.id, status: message.status })

    if (!(await confirmUpload(user, message))) {
      return response.unprocessableEntity({
        erro: 'Chegou incompleto e foi descartado.',
        detalhe: 'Tente de novo.',
      })
    }
    return response.ok({ id: message.id, status: message.status })
  }
}
