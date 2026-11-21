document.querySelectorAll('[data-confirmacao]').forEach(function (form) {
  var opener = form.querySelector('[data-abrir-confirmacao]')
  var dialog = form.querySelector('dialog')
  var cancel = dialog.querySelector('[data-cancelar-confirmacao]')
  var confirm = dialog.querySelector('button[type="submit"]')
  var submitting = false

  if (typeof dialog.showModal !== 'function') return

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
