/**
 * Pessoa cujos dados foram removidos (política de privacidade, seção 6).
 *
 * `users.email` e `invitations.email` são não nulos (e o de `users`, único):
 * no lugar do e-mail fica um marcador com o id. Sem `@`, nenhum e-mail do
 * Google, normalizado, chega a ser igual a ele, e o login não o encontra.
 */
export const REMOVED_NAME = 'pessoa removida'

const PREFIX = 'removida:'

export function removedEmail(userId: string): string {
  return `${PREFIX}${userId}`
}

export function isRemovedEmail(email: string): boolean {
  return email.startsWith(PREFIX)
}
