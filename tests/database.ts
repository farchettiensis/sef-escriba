import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { PGLiteSocketServer } from '@electric-sql/pglite-socket'

/**
 * Boot an in-process Postgres and point DATABASE_URL at it.
 *
 * One instance for the whole run, not one per test file: Japa runs files
 * sequentially in a single process, so there is nothing to isolate against and
 * a second instance would only cost another ~400ms. Tests get their isolation
 * from truncating between them, which is also far cheaper than re-running ten
 * migrations each time.
 */
let stopServer: (() => Promise<void>) | undefined

/**
 * Shut the socket server and the database down.
 *
 * Registered as a Japa teardown hook. Without it the suite finishes in a
 * couple of hundred milliseconds and then hangs forever: the listening socket
 * keeps the event loop alive, and Japa is configured with forceExit: false
 * precisely so that a leak like this shows up rather than being papered over.
 */
export async function stopTestDatabase(): Promise<void> {
  await stopServer?.()
  stopServer = undefined
}

export async function startTestDatabase(): Promise<void> {
  const directory = mkdtempSync(join(tmpdir(), 'escriba-test-'))
  const database = await PGlite.create()

  const server = new PGLiteSocketServer({
    db: database,
    path: join(directory, '.s.PGSQL.5432'),

    /*
     * PGlite is single-connection with a multiplexer above it, and the
     * multiplexer's own documentation stops short of guaranteeing every use
     * case. Four is enough for Lucid's pool, which config/database.ts caps to
     * match. Raising one without the other is how you get a hang rather than
     * an error.
     */
    maxConnections: 4,
  })

  await server.start()

  /*
   * pg wants the *directory* here, not the socket file; it appends
   * .s.PGSQL.<port> itself. Passing the file path gives a connection error that
   * names a path with the suffix doubled, which is confusing enough to be worth
   * this comment.
   */
  process.env.DATABASE_URL = `postgres://postgres@localhost/postgres?host=${directory}`

  stopServer = async () => {
    await server.stop()
    await database.close()
  }

  /* A belt-and-braces net for a crash, where the teardown hook never runs. */
  process.once('SIGINT', () => void stopTestDatabase())
  process.once('SIGTERM', () => void stopTestDatabase())
}
