import app from '@adonisjs/core/services/app'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'
import { errors as shieldErrors } from '@adonisjs/shield'

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = !app.inProduction

  /**
   * Status pages are used to display a custom HTML pages for certain error
   * codes. You might want to enable them in production only, but feel
   * free to enable them in development as well.
   */
  protected renderStatusPages = app.inProduction || app.inTest

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    /* O renderizador devolve o HTML; quem responde (com o status) é o handler. */
    '404': (_error, { view }) =>
      view.render('pages/erro', {
        title: 'Página não encontrada',
        message: 'O endereço pode estar errado, ou a página não existe mais.',
      }),
    '500..599': (_error, { view }) =>
      view.render('pages/erro', {
        title: 'Algo deu errado',
        message: 'Tente de novo em instantes. Se continuar, avise um administrador.',
      }),
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    /*
     * Token CSRF ausente ou errado num pedido JSON (postJson): 403. O
     * Shield, por padrão, volta para a página anterior, o que só serve a
     * formulários.
     */
    if (
      error instanceof shieldErrors.E_BAD_CSRF_TOKEN &&
      (ctx.request.is(['json']) || ctx.request.accepts(['html', 'json']) === 'json')
    ) {
      return ctx.response.forbidden({ erro: 'A página expirou. Recarregue e tente de novo.' })
    }
    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
