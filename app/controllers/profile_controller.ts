import type { HttpContext } from '@adonisjs/core/http'
import { profileValidator } from '#validators/profile'
import { audit } from '#services/audit'

export default class ProfileController {
  async show({ request, view }: HttpContext) {
    return view.render('pages/perfil', { welcome: request.input('bem-vindo') === '1' })
  }

  async update({ auth, request, response, session }: HttpContext) {
    const { name } = await request.validateUsing(profileValidator)
    const user = auth.getUserOrFail()
    user.name = name
    await user.save()
    await audit({
      action: 'profile_updated',
      actorId: user.id,
      subjectType: 'user',
      subjectId: user.id,
    })

    if (request.input('bem_vindo') === '1') return response.redirect('/')
    session.flash('perfilSalvo', true)
    return response.redirect('/perfil')
  }
}
