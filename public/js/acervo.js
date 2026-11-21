document.querySelectorAll('[data-renomear-linha]').forEach(function (opener) {
  var row = opener.closest('[data-mensagem]')
  var title = row.querySelector('.mensagem-titulo')
  var form = row.querySelector('[data-form-renomear]')
  var input = form.elements.titulo
  var cancel = form.querySelector('[data-cancelar-renomear]')
  var save = form.querySelector('button[type="submit"]')
  var error = form.querySelector('[role="alert"]')
  var status = document.querySelector('[data-status-renomear]')
  var saving = false
  var openerTop

  opener.setAttribute('role', 'button')
  opener.setAttribute('aria-controls', form.id)
  opener.setAttribute('aria-expanded', 'false')

  function toggle(open) {
    var active = document.activeElement
    var returnFocus = active === opener || form.contains(active)
    if (open) openerTop = opener.getBoundingClientRect().top
    form.hidden = !open
    opener.setAttribute('aria-expanded', String(open))
    error.hidden = true
    if (open) {
      status.textContent = ''
      input.value = title.textContent
      input.focus()
      input.select()
    } else if (returnFocus) {
      opener.focus({ preventScroll: true })
      window.scrollBy(0, opener.getBoundingClientRect().top - openerTop)
    }
  }

  opener.addEventListener('click', function (event) {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (!saving) toggle(form.hidden)
  })
  opener.addEventListener('keydown', function (event) {
    if (event.key !== ' ') return
    event.preventDefault()
    if (!saving) toggle(form.hidden)
  })
  cancel.addEventListener('click', function () {
    toggle(false)
  })
  form.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !saving) toggle(false)
  })
  form.addEventListener('submit', async function (event) {
    event.preventDefault()
    if (saving) return

    saving = true
    save.setAttribute('aria-disabled', 'true')
    cancel.disabled = true
    input.readOnly = true
    error.hidden = true
    try {
      var response = await window.postJson(form.action, { titulo: input.value, somenteTitulo: true })
      if (response.status === 422) {
        error.hidden = false
        error.textContent = (await response.json()).erro
        if (form.contains(document.activeElement)) input.focus()
        return
      }
      if (!response.ok || response.redirected) throw new Error()
      var result = await response.json()
      title.textContent = result.titulo
      toggle(false)
      status.textContent = 'Título salvo. ' + result.titulo
    } catch {
      error.hidden = false
      error.textContent = 'Não foi possível salvar o título. Recarregue a página se o problema continuar.'
    } finally {
      saving = false
      save.removeAttribute('aria-disabled')
      cancel.disabled = false
      input.readOnly = false
    }
  })
})
