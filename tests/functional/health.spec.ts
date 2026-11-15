import { test } from '@japa/runner'

test.group('Saúde', () => {
  test('GET /up responde 200 sem tocar no banco', async ({ client }) => {
    const response = await client.get('/up')
    response.assertStatus(200)
    response.assertTextIncludes('ok')
  })
})
