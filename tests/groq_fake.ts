import { readFile } from 'node:fs/promises'
import { GroqClient } from '#services/groq_client'

/*
 * Nenhum teste chama a Groq de verdade (#21): o cliente recebe um `fetch`
 * falso que responde com as fixtures de `tests/fixtures/groq/`.
 *
 * As de 429 (#41) trazem status, cabeçalhos e corpo. Os nomes e o formato dos
 * cabeçalhos `x-ratelimit-*` são os de uma resposta real de 2026-11-20
 * (`docs/engenharia/groq.md`); os valores e o `retry-after` são montados: a
 * cota do dia não foi esgotada para gravar um 429 de verdade.
 */

export type GroqFixture = 'sucesso' | 'silencio' | 'malformada' | 'erro_400'
export type GroqLimitFixture = 'erro_429_hora' | 'erro_429_dia'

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

/** A resposta 429 de uma fixture, com os cabeçalhos dela; `''` tira um cabeçalho. */
export async function groqLimitResponse(
  name: GroqLimitFixture,
  headers: Record<string, string> = {}
): Promise<Response> {
  const fixture = JSON.parse(
    await readFile(new URL(`./fixtures/groq/${name}.json`, import.meta.url), 'utf8')
  )
  const merged = new Headers(fixture.headers)
  for (const [header, value] of Object.entries(headers)) {
    if (value === '') merged.delete(header)
    else merged.set(header, value)
  }
  return new Response(JSON.stringify(fixture.body), { status: fixture.status, headers: merged })
}

/** Um cliente que responde com uma fixture de 429. */
export function groqLimited(name: GroqLimitFixture, headers: Record<string, string> = {}) {
  return fakeGroq(() => groqLimitResponse(name, headers))
}
