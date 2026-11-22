document.querySelectorAll('[data-confirmacao]').forEach(function (form) {
  var opener = form.querySelector('[data-abrir-confirmacao]')
  var fallback = form.querySelector('details')
  var panel = fallback.querySelector('[data-painel-confirmacao]')
  var cancel = panel.querySelector('[data-cancelar-confirmacao]')
  var confirm = panel.querySelector('button[type="submit"]')
  var dialog = document.createElement('dialog')
  var surface = fallback
  var submitting = false

  if (typeof dialog.showModal === 'function') {
    dialog.className = 'confirmacao'
    dialog.setAttribute('aria-labelledby', panel.dataset.titulo)
    dialog.setAttribute('aria-describedby', panel.dataset.descricao)
    dialog.append(panel)
    fallback.replaceWith(dialog)
    surface = dialog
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
  } else {
    fallback.querySelector('summary').addEventListener('click', function (event) {
      if (submitting) event.preventDefault()
    })
  }

  form.addEventListener('submit', function (event) {
    // O painel tem um único botão de envio, inclusive sem SubmitEvent.submitter.
    var anotherSubmitter = event.submitter && event.submitter !== confirm
    if (!surface.open || anotherSubmitter || submitting) {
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
    if (surface === dialog) dialog.close()
    else fallback.open = false
  })
})
