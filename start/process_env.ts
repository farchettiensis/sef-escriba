/*
|--------------------------------------------------------------------------
| Que segredos cada processo tem (C29)
|--------------------------------------------------------------------------
|
| O mesmo código roda em dois processos: o `web` (servidor HTTP e os comandos
| do ace) e o `worker` (`queue:work`). Cada um exige só o que usa. Em produção,
| um segredo do outro processo é erro de boot: a variável que vazou para o
| serviço errado no Railway aparece na subida, não depois de um incidente.
|
| O papel sai da linha de comando, não de uma variável: não há o que configurar
| errado. `bin/console.ts` o lê antes de o ace consumir o `process.argv`; o
| servidor HTTP e os testes ficam no padrão, `web`.
|
*/

export type ProcessRole = 'web' | 'worker'

export function processRole(argv: readonly string[]): ProcessRole {
  return argv.slice(2).includes('queue:work') ? 'worker' : 'web'
}

let current: ProcessRole = 'web'

/** Chamado uma vez, em `bin/console.ts`, antes do boot. */
export function setProcessRole(role: ProcessRole): void {
  current = role
}

export function currentProcessRole(): ProcessRole {
  return current
}

type Values = Record<string, unknown>

const present = (values: Values, name: string) => {
  const value = values[name]
  if (value === undefined || value === null) return false
  /* `Env.schema.secret` embrulha o valor; o que importa é se veio. */
  const raw =
    typeof value === 'object' && 'release' in value
      ? (value as { release(): unknown }).release()
      : value
  return raw !== ''
}

/** O que falta ou sobra no ambiente deste processo; vazio quando está certo. */
export function processEnvProblems(role: ProcessRole, values: Values): string[] {
  const production = values.NODE_ENV === 'production'
  const problems: string[] = []
  const require = (name: string) => {
    if (!present(values, name)) problems.push(`${name} é obrigatória no ${role}`)
  }
  const forbid = (name: string) => {
    if (present(values, name)) problems.push(`${name} não pode estar no ${role} (C29)`)
  }

  /* ADR 0011: a entrada sem Google abriria qualquer conta. Em produção, nunca. */
  if (production && values.DEV_LOGIN === true) {
    problems.push('DEV_LOGIN não pode estar ligada em produção (ADR 0011)')
  }

  if (role === 'web') {
    require('APP_KEY')
    require('GOOGLE_CLIENT_ID')
    require('GOOGLE_CLIENT_SECRET')
    if (production) forbid('GROQ_API_KEY')
  } else if (production) {
    /* Sem S3, o worker gravaria o convertido num disco que some (config/drive.ts). */
    require('S3_BUCKET')
    require('GROQ_API_KEY')
    forbid('APP_KEY')
    forbid('GOOGLE_CLIENT_SECRET')
  }
  return problems
}

/** Falha o boot com todos os problemas de uma vez, pelo nome da variável. */
export function assertProcessEnv(role: ProcessRole, values: Values): void {
  const problems = processEnvProblems(role, values)
  if (problems.length > 0) {
    throw new Error(`Ambiente inválido para o processo ${role}:\n- ${problems.join('\n- ')}`)
  }
}
