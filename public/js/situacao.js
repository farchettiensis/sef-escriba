/*
  Acervo e leitura (#22).
  - [data-situacao]: pergunta GET <url> a cada 5 s enquanto a mensagem está
    em `enviada` ou `processando`, e para quando ela sai. No acervo, troca o
    rótulo e atualiza o atalho de edição; na leitura ([data-recarregar]), recarrega a página.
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

  function editorLink(url) {
    var link = document.createElement('a')
    link.className = 'botao botao-discreto botao-pequeno'
    link.href = url.replace(/\/situacao$/, '/revisao')
    link.textContent = 'Editar transcrição'
    return link
  }

  function isJson(response) {
    return (response.headers.get('content-type') || '').indexOf('application/json') !== -1
  }

  var UNKNOWN = { erro: 'Não foi possível tentar de novo.', detalhe: 'Recarregue a página.' }

  function rowParts(element) {
    var row = element.closest('[data-mensagem]')
    return row
      ? { label: row.querySelector('[data-rotulo]'), actions: row.querySelector('[data-acoes]') }
      : null
  }

  function watch(element) {
    var url = element.dataset.situacao
    var reload = element.hasAttribute('data-recarregar')
    /* O rótulo também conta: "Preparando o áudio" vira "Transcrevendo" sem sair de processando. */
    var last = element.dataset.status ? element.dataset.status + '|' + element.dataset.rotulo : null

    function tick() {
      fetch(url, { headers: { Accept: 'application/json' }, credentials: 'same-origin' })
        .then(function (response) {
          /* 404: excluída ou fora do escopo. Sessão vencida redireciona para /entrar, que não é JSON. */
          if (response.status === 404 || response.redirected || !isJson(response)) {
            throw new Error('parar')
          }
          if (!response.ok) throw new Error(String(response.status))
          return response.json()
        })
        .then(function (data) {
          if (reload) {
            var now = data.status + '|' + data.rotulo
            if (last && now !== last) {
              // Preserve a confirmação enquanto a pessoa está decidindo.
              if (document.querySelector('[data-confirmacao] dialog[open], .confirmacao-alternativa[open]')) {
                setTimeout(tick, INTERVAL_MS)
                return
              }
              return window.location.reload()
            }
            last = now
          } else {
            var parts = rowParts(element)
            if (parts) {
              setLabel(parts.label, data)
              if (PENDING.indexOf(data.status) === -1) {
                parts.actions.replaceChildren()
                if (data.podeEditar) {
                  parts.actions.appendChild(editorLink(url))
                } else if (data.podeTentarDeNovo) {
                  parts.actions.appendChild(retryButton(url.replace(/\/situacao$/, '/tentar-de-novo')))
                }
              }
            }
          }
          if (PENDING.indexOf(data.status) !== -1) setTimeout(tick, INTERVAL_MS)
        })
        .catch(function (error) {
          /* Rede caída ou erro do servidor: tenta de novo com calma. O resto para de vez. */
          if (error.message !== 'parar') setTimeout(tick, INTERVAL_MS * 3)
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
        /* Sessão vencida ou erro sem JSON: a mensagem genérica, não o botão mudo. */
        if (response.redirected || !isJson(response)) return { ok: false, data: UNKNOWN }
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
