import { test } from '@japa/runner'
import { readdir, readFile } from 'node:fs/promises'
import { join, sep } from 'node:path'

/*
 * C20 em docs/threat-model.md. `{{ }}` escapa; `{{{ }}}` não. Ele só pode
 * aparecer nos layouts, para o conteúdo das próprias views ($slots). Fora
 * deles, um título, um trecho de mensagem ou um nome viraria HTML.
 */
const VIEWS = join(import.meta.dirname, '../../../resources/views')
const LAYOUTS = join('components', 'layout') + sep
const SLOT = /^\{\{\{\s*await \$slots\.\w+\(\)\s*\}\}\}$/

test('{{{ só nos layouts, e só para os $slots (C20)', async ({ assert }) => {
  const entries = await readdir(VIEWS, { withFileTypes: true, recursive: true })
  const files = entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.edge'))
    .map((entry) => join(entry.parentPath, entry.name))
  assert.isAbove(files.length, 0)

  const found: string[] = []
  for (const file of files) {
    const relative = file.slice(VIEWS.length + 1)
    const source = await readFile(file, 'utf8')
    for (const match of source.matchAll(/\{\{\{[\s\S]*?\}\}\}/g)) {
      if (!relative.startsWith(LAYOUTS) || !SLOT.test(match[0])) {
        found.push(`${relative}: ${match[0]}`)
      }
    }
    /* Um `{{{` sem fechamento escaparia da busca acima. */
    if ((source.match(/\{\{\{/g) ?? []).length !== (source.match(/\}\}\}/g) ?? []).length) {
      found.push(`${relative}: {{{ sem fechamento`)
    }
  }
  assert.deepEqual(found, [])
})
