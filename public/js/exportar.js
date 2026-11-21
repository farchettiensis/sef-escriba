/* As rotas vêm do formulário. Escape recolhe as opções e volta ao resumo. */
document.querySelectorAll('[data-exportacao]').forEach(function (details) {
  details.addEventListener('keydown', function (event) {
    if (event.key !== 'Escape' || !details.open) return
    details.open = false
    details.querySelector('summary').focus()
  })
})
