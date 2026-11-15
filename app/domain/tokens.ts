import { createHash, randomBytes } from 'node:crypto'

/** Token de 32 bytes aleatórios em base64url e o hash que vai para o banco. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashToken(token) }
}

/** SHA-256 em hex. Basta: o token tem 256 bits de entropia, não é senha. */
export function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}
