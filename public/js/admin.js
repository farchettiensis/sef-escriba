/* Painel de admin: copiar link, confirmar ações, salvar papel ao escolher. */
document.addEventListener('click', function (event) {
  var copy = event.target.closest('[data-copiar]')
  if (copy) {
    var input = document.getElementById(copy.dataset.copiar)
    input.select()
    navigator.clipboard.writeText(input.value).then(function () {
      copy.textContent = 'Link copiado'
      setTimeout(function () {
        copy.textContent = 'Copiar link'
      }, 2000)
    })
  }
})

document.addEventListener('submit', function (event) {
  var message = event.target.dataset.confirmar
  if (message && !window.confirm(message)) event.preventDefault()
})

document.addEventListener('change', function (event) {
  var select = event.target.closest('select[data-salvar-ao-mudar]')
  if (select) select.form.requestSubmit()
})

document.querySelectorAll('[data-sem-js]').forEach(function (el) {
  el.hidden = true
})
