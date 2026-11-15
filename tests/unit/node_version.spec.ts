import { readFileSync } from 'node:fs'
import { test } from '@japa/runner'

/**
 * A versão do Node está escrita em quatro lugares, um por ferramenta:
 * `.tool-versions` (asdf, e o Railpack, que constrói produção com ele),
 * `.nvmrc` (nvm e o setup-node do CI), `mise.toml` (mise) e `engines` no
 * package.json. Se divergirem, quem desenvolve roda um Node e produção outro.
 */
const root = new URL('../../', import.meta.url)

function read(path: string): string {
  return readFileSync(new URL(path, root), 'utf8')
}

/** A linha `nodejs` do `.tool-versions`, como o asdf lê. */
function toolVersionsNode(): string | undefined {
  for (const line of read('.tool-versions').split('\n')) {
    const [tool, version] = line.replace(/#.*/, '').trim().split(/\s+/)
    if (tool === 'nodejs') return version
  }
}

function miseNode(): string | undefined {
  return /^\s*node\s*=\s*"([^"]+)"/m.exec(read('mise.toml'))?.[1]
}

test.group('Versão do Node', () => {
  test('.tool-versions fixa uma versão exata', ({ assert }) => {
    assert.match(toolVersionsNode() ?? '', /^\d+\.\d+\.\d+$/)
  })

  test('.nvmrc diz a mesma versão do .tool-versions', ({ assert }) => {
    assert.equal(read('.nvmrc').trim().replace(/^v/, ''), toolVersionsNode())
  })

  test('mise.toml diz a mesma versão do .tool-versions', ({ assert }) => {
    assert.equal(miseNode(), toolVersionsNode())
  })

  test('engines aceita a major fixada', ({ assert }) => {
    const major = toolVersionsNode()!.split('.')[0]
    const engines = JSON.parse(read('package.json')).engines?.node
    assert.equal(engines, `>=${major}.0.0`)
  })
})
