import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Descarta as mensagens em `enviando` há mais de um dia, com o objeto (C15).
 *
 *   node ace uploads:cleanup
 *
 * O worker agenda uma vez por hora (#20). Registra só a contagem (C23).
 */
export default class UploadsCleanup extends BaseCommand {
  static override commandName = 'uploads:cleanup'
  static override description = 'Descarta envios não confirmados há mais de um dia'
  static override options: CommandOptions = { startApp: true }

  override async run() {
    const { discardStaleUploads } = await import('#services/uploads')
    try {
      const { discarded, failed } = await discardStaleUploads()
      this.logger.success(`envios descartados: ${discarded}`)
      if (failed > 0) {
        this.logger.error(`envios que falharam ao descartar: ${failed}`)
        this.exitCode = 1
      }
    } catch (error) {
      this.logger.error(`falha na limpeza: ${(error as Error).message}`)
      this.exitCode = 1
    }
  }
}
