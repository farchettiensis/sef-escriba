/*
  Exportar texto, na ficha da leitura (#24, C25).
  - [data-abrir-exportar]: abre e fecha o menu (aria-expanded); Esc fecha.
  - [data-exportar]: o formulário; o formato escolhido vira a action
    (<base>.docx, .txt, .srt) e o nome do botão. O SRT tem sempre os tempos.
  O servidor decide o texto de cada papel (C13); aqui só se escolhe o formato.
*/
;(function () {
  document.querySelectorAll('[data-exportar]').forEach(function (form) {
    var base = form.dataset.exportar
    var opener = document.querySelector('[aria-controls="' + form.id + '"]')
    var submit = form.querySelector('[data-baixar]')
    var timestamps = form.querySelector('[data-tempo]')

    function update() {
      var checked = form.querySelector('input[name="formato"]:checked')
      var format = checked ? checked.value : 'docx'
      form.action = base + '.' + format
      submit.textContent = 'Baixar ' + format.toUpperCase()
      if (timestamps) timestamps.disabled = format === 'srt'
    }

    form.addEventListener('change', update)
    if (opener) {
      opener.addEventListener('click', function () {
        var opening = form.hidden
        form.hidden = !opening
        opener.setAttribute('aria-expanded', String(opening))
        if (opening) form.querySelector('input[name="formato"]:checked').focus()
      })
      /* Esc fecha o menu e devolve o foco ao botão. */
      form.addEventListener('keydown', function (event) {
        if (event.key !== 'Escape') return
        form.hidden = true
        opener.setAttribute('aria-expanded', 'false')
        opener.focus()
      })
    }
    update()
  })
})()
