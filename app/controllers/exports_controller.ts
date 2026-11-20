import type { HttpContext } from '@adonisjs/core/http'
import { canPerformMessageAction } from '#domain/permissions'
import { type ExportFormat, exportDisposition } from '#domain/export_filename'
import audioStorage from '#services/audio_storage'
import { messageNotFound } from '#services/message_visibility'
import { exportSegments, findReadableOrFail, meetingDay, meetingOf } from '#services/archive'
import type { ExportInput } from '#services/exporters/input'
import { exportTxt } from '#services/exporters/txt'
import { exportSrt } from '#services/exporters/srt'
import { exportDocx } from '#services/exporters/docx'

/* O tipo de cada formato é fixo, do servidor (C25). */
const FORMATS: Record<
  ExportFormat,
  { type: string; render: (input: ExportInput) => string | Promise<Buffer> }
> = {
  txt: { type: 'text/plain; charset=utf-8', render: exportTxt },
  docx: {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    render: exportDocx,
  },
  srt: { type: 'application/x-subrip; charset=utf-8', render: exportSrt },
}

export default class ExportsController {
  /** GET /mensagens/:id/exportar.txt */
  async txt(ctx: HttpContext) {
    return this.#export(ctx, 'txt')
  }

  /** GET /mensagens/:id/exportar.docx */
  async docx(ctx: HttpContext) {
    return this.#export(ctx, 'docx')
  }

  /** GET /mensagens/:id/exportar.srt */
  async srt(ctx: HttpContext) {
    return this.#export(ctx, 'srt')
  }

  /**
   * GET /mensagens/:id/audio/original (C13, C17): redireciona para uma URL
   * de 1 hora do original, assinada com `Content-Disposition: attachment` e
   * o nome limpo. A URL vai só no `Location`: nem no HTML, nem no log.
   */
  async original({ auth, params, response }: HttpContext) {
    const user = auth.getUserOrFail()
    const message = await findReadableOrFail(user, String(params.id))
    if (!canPerformMessageAction(user, 'baixar_audio')) throw messageNotFound()
    const url = await audioStorage.readUrl(message, { download: true })
    response.header('Cache-Control', 'no-store')
    return response.redirect(url)
  }

  /**
   * C13 e C25: a versão aprovada; o rascunho com `?rascunho=1`, só para quem
   * pode (o leitor recebe 404). Gerado na hora, sem guardar no S3.
   */
  async #export({ auth, params, request, response }: HttpContext, format: ExportFormat) {
    const user = auth.getUserOrFail()
    const message = await findReadableOrFail(user, String(params.id))
    const draft = request.input('rascunho') === '1'
    /* Em sequência: o PGlite dos testes tem uma sessão só. */
    const segments = await exportSegments(message, user, draft)
    if (!segments) throw messageNotFound()
    const meeting = await meetingOf(message)
    const day = meetingDay(meeting)

    const { type, render } = FORMATS[format]
    const body = await render({
      title: message.title,
      day,
      draft,
      timestamps: request.input('tempo') === '1',
      segments,
    })
    response.header('Content-Type', type)
    response.header(
      'Content-Disposition',
      exportDisposition(day.toISODate()!, message.title, format, { draft })
    )
    response.header('Cache-Control', 'no-store')
    return response.send(body)
  }
}
