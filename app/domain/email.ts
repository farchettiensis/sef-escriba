/**
 * Forma canônica de um e-mail para comparar convite, usuário e conta Google.
 *
 * Só trim e minúsculas. Nenhuma outra normalização: tirar pontos ou "+sufixo"
 * do Gmail juntaria contas que o Google trata como iguais, mas o convite foi
 * para um endereço escrito por uma pessoa, e é esse que vale.
 */
export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase()
}
