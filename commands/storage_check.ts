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
    const { storageKind, s3Options } = await import('#config/drive')
    const { default: env } = await import('#start/env')
    if (storageKind === 'fs' && env.get('NODE_ENV') === 'production') {
      this.logger.error(
        'S3 não está configurado: o disco local não serve para conferir o armazenamento em produção'
      )
      this.exitCode = 1
      return
    }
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
    } catch (error) {
      this.logger.error(`falha no armazenamento: ${(error as Error).message}`)
      this.exitCode = 1
    } finally {
      try {
        await disk.delete(key)
      } catch {
        this.logger.error('falha ao apagar o arquivo de teste no armazenamento')
        this.exitCode = 1
      }
    }
    if (!this.exitCode) {
      this.logger.success(
        s3Options
          ? `armazenamento ok (s3, bucket ${s3Options.bucket}, ${s3Options.region})`
          : 'armazenamento ok (disco local)'
      )
    }
  }
}
