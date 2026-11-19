/*
|--------------------------------------------------------------------------
| Agenda do worker
|--------------------------------------------------------------------------
|
| Só no `worker` (`queue:work`): no `web` e nos comandos, como o
| `migration:run` do pre-deploy, as tabelas da fila podem nem existir ainda.
| Definir de novo a cada subida atualiza a agenda sem zerá-la.
|
*/

import { currentProcessRole } from '#start/process_env'

if (currentProcessRole() === 'worker') {
  const { default: Sweep } = await import('#jobs/sweep')
  await Sweep.schedule({}).id('varredura').every('1h')
}
