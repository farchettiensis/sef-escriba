import { test } from '@japa/runner'
import { readdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'

/*
 * A CSP (C7) bloqueia script e estilo inline. Uma view com um deles quebraria
 * em silêncio no navegador: este teste pega antes.
 */
const VIEWS = join(import.meta.dirname, '../../../resources/views')

async function edgeFiles(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true })
  return entries
    .filter((entry) => entry.isFile() && entry.name.endsWith('.edge'))
    .map((entry) => join(entry.parentPath, entry.name))
}

const FORBIDDEN: [string, RegExp][] = [
  ['<script> sem src', /<script(?![^>]*\ssrc=)/i],
  ['<style>', /<style[\s>]/i],
  ['atributo style', /\sstyle\s*=/i],
  ['atributo on*', /\son[a-z]+\s*=/i],
  ['javascript: em link', /javascript:/i],
]

test('nenhuma view tem script ou estilo inline', async ({ assert }) => {
  const files = await edgeFiles(VIEWS)
  assert.isAbove(files.length, 0)

  const found: string[] = []
  for (const file of files) {
    const source = await readFile(file, 'utf8')
    for (const [label, pattern] of FORBIDDEN) {
      if (pattern.test(source)) found.push(`${file.slice(VIEWS.length + 1)}: ${label}`)
    }
  }
  assert.deepEqual(found, [])
})
