/*
|--------------------------------------------------------------------------
| Rotas
|--------------------------------------------------------------------------
*/

import router from '@adonisjs/core/services/router'

/* Saúde para o Railway: sem auth, sem banco. */
router.get('/up', ({ response }) => response.type('text/plain').send('ok'))
