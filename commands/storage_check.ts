import { randomUUID } from 'node:crypto'
import { BaseCommand } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'

/**
 * Confere o disco `main`: grava um arquivo, lê de volta, apaga.
 *
 *   node ace storage:check
 *
 * Roda depois de configurar o bucket (docs/engenharia/aws.md) para provar que
 * as credenciais e a política IAM permitem gravar, ler e apagar.
 */
export default class StorageCheck extends BaseCommand {
  static override commandName = 'storage:check'
  static override description = 'Grava, lê e apaga um arquivo de teste no armazenamento'
  static override options: CommandOptions = { startApp: true }

  override async run() {
    const { default: drive } = await import('@adonisjs/drive/services/main')
    const disk = drive.use()
    const key = `healthcheck/${randomUUID()}.txt`
    const content = `escriba ${new Date().toISOString()}`

    try {
      await disk.put(key, content)
      const read = await disk.get(key)
      if (read !== content) {
        this.logger.error(`a leitura de ${key} não bate com o que foi gravado`)
        this.exitCode = 1
        return
      }
      this.logger.success('armazenamento ok')
    } catch (error) {
      this.logger.error(`falha no armazenamento: ${(error as Error).message}`)
      this.exitCode = 1
    } finally {
      await disk.delete(key).catch(() => {})
    }
  }
}
