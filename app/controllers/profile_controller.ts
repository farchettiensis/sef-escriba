import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'
import { profileValidator } from '#validators/profile'
import { audit } from '#services/audit'

export default class ProfileController {
  async show({ request, view }: HttpContext) {
    return view.render('pages/perfil', { welcome: request.input('bem-vindo') === '1' })
  }

  async update({ auth, request, response, session }: HttpContext) {
    const { name } = await request.validateUsing(profileValidator)
    const user = auth.getUserOrFail()
    await db.transaction(async (trx) => {
      user.useTransaction(trx)
      user.name = name
      await user.save()
      await audit(
        { action: 'profile_updated', actorId: user.id, subjectType: 'user', subjectId: user.id },
        trx
      )
    })

    if (request.input('bem_vindo') === '1') return response.redirect('/')
    session.flash('perfilSalvo', true)
    return response.redirect('/perfil')
  }
}
