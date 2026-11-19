import { readFile } from 'node:fs/promises'
import { GroqClient } from '#services/groq_client'

/*
 * Nenhum teste chama a Groq de verdade (#21): o cliente recebe um `fetch`
 * falso que responde com as fixtures de `tests/fixtures/groq/`.
 */

export type GroqFixture = 'sucesso' | 'silencio' | 'malformada' | 'erro_400' | 'erro_429'

export async function groqFixture(name: GroqFixture): Promise<string> {
  return readFile(new URL(`./fixtures/groq/${name}.json`, import.meta.url), 'utf8')
}

export type Call = { url: string; init: RequestInit; form: FormData }

type Reply = () => Response | Promise<Response>

/** Um cliente que devolve `reply` e guarda cada pedido em `calls`. */
export function fakeGroq(reply: Reply, options: { apiKey?: string | undefined } = {}) {
  const calls: Call[] = []
  const apiKey = 'apiKey' in options ? options.apiKey : 'gsk_teste'
  const client = new GroqClient({
    apiKey: () => apiKey,
    fetch: async (url, init = {}) => {
      calls.push({ url: String(url), init, form: init.body as FormData })
      return reply()
    },
  })
  return { client, calls }
}

export async function groqReplying(name: GroqFixture, status = 200) {
  const body = await groqFixture(name)
  return fakeGroq(
    () =>
      new Response(body, {
        status,
        headers: { 'content-type': 'application/json', 'x-request-id': `req_${name}` },
      })
  )
}
