document.querySelectorAll('[data-confirmacao]').forEach(function (form) {
  var dialog = document.createElement('dialog')
  if (typeof dialog.showModal !== 'function') return

  var opener = form.querySelector('[data-abrir-confirmacao]')
  var fallback = form.querySelector('details')
  var panel = fallback.querySelector('[data-painel-confirmacao]')
  var cancel = panel.querySelector('[data-cancelar-confirmacao]')
  var confirm = panel.querySelector('button[type="submit"]')
  var submitting = false

  dialog.className = 'confirmacao'
  dialog.setAttribute('aria-labelledby', panel.dataset.titulo)
  dialog.setAttribute('aria-describedby', panel.dataset.descricao)
  dialog.append(panel)
  fallback.replaceWith(dialog)
  cancel.hidden = false
  cancel.autofocus = true
  opener.hidden = false
  opener.addEventListener('click', function () {
    dialog.showModal()
    cancel.focus()
  })

  cancel.addEventListener('click', function () {
    if (!submitting) dialog.close()
  })
  dialog.addEventListener('cancel', function (event) {
    if (submitting) event.preventDefault()
  })
  dialog.addEventListener('close', function () {
    opener.focus()
  })

  form.addEventListener('submit', function (event) {
    if (!dialog.open || event.submitter !== confirm || submitting) {
      event.preventDefault()
      return
    }
    submitting = true
    confirm.setAttribute('aria-disabled', 'true')
    cancel.disabled = true
    form.setAttribute('aria-busy', 'true')
  })

  window.addEventListener('pageshow', function (event) {
    if (!event.persisted || !submitting) return
    submitting = false
    confirm.removeAttribute('aria-disabled')
    cancel.disabled = false
    form.removeAttribute('aria-busy')
    dialog.close()
  })
})
