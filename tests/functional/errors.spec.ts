import { test } from '@japa/runner'

test.group('páginas de erro', () => {
  test('rota inexistente responde 404 com a página própria', async ({ client }) => {
    const response = await client.get('/nao-existe')
    response.assertStatus(404)
    response.assertTextIncludes('Página não encontrada')
  })
})
