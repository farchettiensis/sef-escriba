/*
  Acervo e leitura (#22).
  - [data-situacao]: pergunta GET <url> a cada 5 s enquanto a mensagem está
    em `enviada` ou `processando`, e para quando ela sai. No acervo, troca o
    rótulo; na leitura ([data-recarregar]), recarrega a página.
  - [data-tentar]: "Tentar de novo" por POST com CSRF (C6, /js/csrf.js).
  Só textContent e createElement: nada de innerHTML com dado (C20).
*/
;(function () {
  var INTERVAL_MS = 5000
  var PENDING = ['enviada', 'processando']
  var CSS = {
    enviada: 'estado-processando',
    processando: 'estado-processando',
    pronta: 'estado-pronta',
    em_revisao: 'estado-revisao',
    aprovada: 'estado-aprovada',
    falhou: 'estado-falhou',
  }

  function setLabel(label, data) {
    label.textContent = data.rotulo
    label.className = 'estado ' + (CSS[data.status] || '')
  }

  function retryButton(url) {
    var button = document.createElement('button')
    button.type = 'button'
    button.className = 'botao botao-discreto botao-pequeno'
    button.dataset.tentar = url
    button.textContent = 'Tentar de novo'
    return button
  }

  function rowParts(element) {
    var row = element.closest('[data-mensagem]')
    return row
      ? { label: row.querySelector('[data-rotulo]'), actions: row.querySelector('[data-acoes]') }
      : null
  }

  function watch(element) {
    var url = element.dataset.situacao
    var reload = element.hasAttribute('data-recarregar')
    var last = element.dataset.status

    function tick() {
      fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (response) {
          /* 404: excluída ou fora do escopo; a página para de perguntar. */
          if (!response.ok) throw new Error(String(response.status))
          return response.json()
        })
        .then(function (data) {
          if (reload) {
            if (last && data.status !== last) return window.location.reload()
            last = data.status
          } else {
            var parts = rowParts(element)
            if (parts) {
              setLabel(parts.label, data)
              if (PENDING.indexOf(data.status) === -1) {
                parts.actions.replaceChildren()
                if (data.podeTentarDeNovo) {
                  parts.actions.appendChild(retryButton(url.replace(/\/situacao$/, '/tentar-de-novo')))
                }
              }
            }
          }
          if (PENDING.indexOf(data.status) !== -1) setTimeout(tick, INTERVAL_MS)
        })
        .catch(function (error) {
          /* 404 para de vez; rede caída ou erro do servidor, tenta de novo com calma. */
          if (error.message !== '404') setTimeout(tick, INTERVAL_MS * 3)
        })
    }

    setTimeout(tick, INTERVAL_MS)
  }

  document.querySelectorAll('[data-situacao]').forEach(watch)

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-tentar]')
    if (!button || button.disabled) return
    button.disabled = true
    var url = button.dataset.tentar

    window
      .postJson(url)
      .then(function (response) {
        return response.json().then(function (data) {
          return { ok: response.ok, data: data }
        })
      })
      .then(function (result) {
        if (button.hasAttribute('data-recarregar')) {
          if (result.ok) return window.location.reload()
          var detail = document.querySelector('[data-detalhe]')
          if (detail) detail.textContent = [result.data.erro, result.data.detalhe].join(' ')
          button.remove()
          return
        }

        var parts = rowParts(button)
        if (!parts) return
        if (result.ok) {
          setLabel(parts.label, { status: 'enviada', rotulo: 'Na fila' })
          parts.label.dataset.situacao = url.replace(/\/tentar-de-novo$/, '/situacao')
          button.remove()
          watch(parts.label)
        } else {
          var note = document.createElement('small')
          note.textContent = [result.data.erro, result.data.detalhe].join(' ')
          button.replaceWith(note)
        }
      })
      .catch(function () {
        button.disabled = false
      })
  })
})()
