/*
  Revisão (#23; C19, C20). Sobre [data-revisao]:
  - Salva sozinho a cada pausa na digitação: POST /mensagens/:id/rascunho com
    os trechos alterados e a revisão do rascunho que a página leu
    (data-numero). O servidor recusa (409) se outra gravação veio antes, ou se
    outra pessoa assumiu: a página para de salvar, marca os trechos não
    salvos e oferece copiá-los antes de carregar o texto salvo.
  - Localizar e substituir sobre os trechos, salvando pelo mesmo caminho.
  - Descartar, concluir, aprovar, assumir e voltar para revisão por POST com
    CSRF (/js/csrf.js); com sucesso, a página recarrega.
  Só textContent, createElement e Range: nada de innerHTML com dado (C20).
*/
;(function () {
  var root = document.querySelector('[data-revisao]')
  if (!root) return

  var PAUSE_MS = 1200
  /* O mesmo teto do servidor (app/validators/draft.ts). */
  var MAX_LENGTH = 20000
  var base = '/mensagens/' + root.dataset.id
  var revision = Number(root.dataset.numero)
  var version = root.dataset.versao ? Number(root.dataset.versao) : null
  var editing = root.hasAttribute('data-editando')

  var notice = root.querySelector('[data-aviso]')
  var noticeTitle = notice.querySelector('[data-aviso-titulo]')
  var noticeDetail = notice.querySelector('[data-aviso-detalhe]')
  var copyButton = notice.querySelector('[data-copiar]')
  var takeButton = notice.querySelector('[data-aviso-assumir]')

  function json(response) {
    var type = response.headers.get('content-type') || ''
    if (type.indexOf('application/json') === -1) return Promise.resolve({})
    return response.json().catch(function () {
      return {}
    })
  }

  /* Pedido que muda estado. Resolve com o corpo se deu certo; senão, rejeita com { status, body }. */
  function send(path, body) {
    return window.postJson(base + path, body).then(function (response) {
      return json(response).then(function (data) {
        if (response.ok) return data
        throw { status: response.status, body: data }
      })
    })
  }

  var leaving = false
  function reload() {
    leaving = true
    window.location.reload()
  }

  function showNotice(error, options) {
    var body = (error && error.body) || {}
    noticeTitle.textContent = body.erro || 'Não foi possível concluir o pedido.'
    noticeDetail.textContent = body.detalhe || (error && error.status ? 'Recarregue a página.' : 'Confira a conexão e tente de novo.')
    copyButton.hidden = !(options && options.copy)
    takeButton.hidden = body.motivo !== 'assumida'
    notice.hidden = false
    notice.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }

  /* Confirmações: [data-abrir=x] mostra [data-confirmar=x]; [data-cancelar] fecha. */
  Array.prototype.forEach.call(root.querySelectorAll('[data-abrir]'), function (button) {
    button.addEventListener('click', function () {
      Array.prototype.forEach.call(root.querySelectorAll('[data-confirmar]'), function (box) {
        box.hidden = box.dataset.confirmar !== button.dataset.abrir
      })
      var box = root.querySelector('[data-confirmar="' + button.dataset.abrir + '"]')
      var first = box && box.querySelector('button')
      if (first) first.focus()
    })
  })
  Array.prototype.forEach.call(root.querySelectorAll('[data-cancelar]'), function (button) {
    button.addEventListener('click', function () {
      button.closest('[data-confirmar]').hidden = true
    })
  })

  function busy(button, on) {
    button.disabled = on
    button.setAttribute('aria-busy', String(on))
  }

  function act(button, path, body) {
    busy(button, true)
    return send(path, typeof body === 'function' ? body() : body)
      .then(reload)
      .catch(function (error) {
        busy(button, false)
        showNotice(error)
      })
  }

  Array.prototype.forEach.call(root.querySelectorAll('[data-assumir]'), function (button) {
    button.addEventListener('click', function () {
      act(button, '/revisao/assumir', {})
    })
  })
  var reopenButton = root.querySelector('[data-voltar]')
  if (reopenButton) {
    reopenButton.addEventListener('click', function () {
      act(reopenButton, '/voltar-para-revisao', {})
    })
  }
  notice.querySelector('[data-recarregar]').addEventListener('click', reload)

  if (!editing) return

  /* ---------- Rascunho e salvamento automático ---------- */

  var saved = root.querySelector('[data-salvo]')
  var trechos = Array.prototype.slice.call(root.querySelectorAll('[data-trecho]'))
  var lastSaved = new Map()
  var dirty = new Set()
  var timer = null
  var inFlight = null
  var blocked = false
  /* Descarte em curso: nada muda o texto nem agenda gravação até a resposta. */
  var discarding = false

  /* O servidor grava o texto sem espaços nas pontas; a página compara do mesmo jeito. */
  function textOf(element) {
    return element.textContent.trim()
  }

  trechos.forEach(function (element) {
    lastSaved.set(element, textOf(element))
  })

  function positionOf(element) {
    return Number(element.closest('[data-posicao]').dataset.posicao)
  }

  function setGroup(name) {
    Array.prototype.forEach.call(root.querySelectorAll('[data-grupo]'), function (element) {
      element.hidden = element.dataset.grupo !== name
    })
  }

  function setSaved(text, failed) {
    saved.textContent = text
    saved.classList.toggle('nao-salvo-texto', !!failed)
  }

  function markUnsaved() {
    dirty.forEach(function (element) {
      var segment = element.closest('.segmento')
      if (segment.classList.contains('nao-salvo')) return
      segment.classList.add('nao-salvo')
      var label = document.createElement('span')
      label.className = 'nao-salvo-rotulo'
      label.textContent = 'Não salvo'
      element.parentNode.insertBefore(label, element)
    })
  }

  function changed(element) {
    if (blocked || discarding) return
    dirty.add(element)
    setGroup('editando')
    /* As confirmações do estado "concluída" falam de um texto que acabou de mudar. */
    Array.prototype.forEach.call(
      root.querySelectorAll('[data-confirmar="aprovar"], [data-confirmar="transcricao"]'),
      function (box) {
        box.hidden = true
      }
    )
    setSaved('Salvando…')
    schedule(PAUSE_MS)
  }

  /* Gravação agendada: a recusa já aparece na tela, e o erro de rede reagenda. */
  function schedule(delay) {
    clearTimeout(timer)
    timer = setTimeout(function () {
      save().catch(function () {})
    }, delay)
  }

  /* Grava o que mudou; resolve quando não há mais nada a gravar. */
  function save() {
    clearTimeout(timer)
    timer = null
    if (blocked) return Promise.reject({ status: 409, body: {} })
    if (inFlight) return inFlight.then(save)

    var sent = []
    dirty.forEach(function (element) {
      if (textOf(element) === lastSaved.get(element)) dirty.delete(element)
      else sent.push({ element: element, texto: textOf(element) })
    })
    var tooLong = sent.some(function (one) {
      return one.texto.length > MAX_LENGTH
    })
    if (tooLong) {
      setSaved('Não salvo', true)
      showNotice({
        body: {
          erro: 'Um trecho passou de 20.000 caracteres.',
          detalhe: 'Encurte o trecho para o rascunho voltar a ser salvo.',
        },
      })
      return Promise.reject({})
    }
    notice.hidden = true
    if (!sent.length) {
      if (!dirty.size && saved.textContent === 'Salvando…') setSaved('Rascunho salvo')
      return Promise.resolve()
    }

    inFlight = send('/rascunho', {
      revisao: revision,
      trechos: sent.map(function (one) {
        return { posicao: positionOf(one.element), texto: one.texto }
      }),
    })
      .then(function (data) {
        revision = data.revisao
        sent.forEach(function (one) {
          lastSaved.set(one.element, one.texto)
          if (textOf(one.element) === one.texto) dirty.delete(one.element)
        })
        setSaved(dirty.size ? 'Salvando…' : 'Rascunho salvo às ' + data.salvoAs)
      })
      .catch(function (error) {
        /* Recusa do servidor: nada mais é gravado até a pessoa decidir. Erro de rede: tenta na próxima pausa. */
        if (error && error.status) {
          blocked = true
          markUnsaved()
          setSaved('Não salvo', true)
          showNotice(error, { copy: dirty.size > 0 })
        } else {
          setSaved('Não salvo: sem conexão. Tentando de novo.', true)
          schedule(PAUSE_MS * 5)
        }
        throw error
      })
      .finally(function () {
        inFlight = null
      })
    return inFlight.then(function () {
      return dirty.size ? save() : undefined
    })
  }

  trechos.forEach(function (element) {
    element.addEventListener('input', function () {
      changed(element)
      if (!finder.hidden) find()
    })
    /* Um trecho é um parágrafo: Enter não quebra o texto em dois. */
    element.addEventListener('keydown', function (event) {
      if (event.key === 'Enter') event.preventDefault()
    })
    /* Colar ou soltar texto entra numa linha só, como texto: o trecho fica num nó de texto único. */
    function insertPlain(event, data) {
      event.preventDefault()
      var text = (data ? data.getData('text/plain') : '').replace(/\s*[\r\n]+\s*/g, ' ')
      document.execCommand('insertText', false, text)
    }
    element.addEventListener('paste', function (event) {
      insertPlain(event, event.clipboardData)
    })
    element.addEventListener('drop', function (event) {
      element.focus()
      insertPlain(event, event.dataTransfer)
    })
  })

  window.addEventListener('beforeunload', function (event) {
    if (!leaving && (dirty.size || inFlight)) {
      event.preventDefault()
      event.returnValue = ''
    }
  })

  /*
    #72: um link para a leitura desta mensagem ("Ver como leitura", onde
    estiver) grava o que falta antes de sair, em vez do aviso do navegador.
    Se a gravação falha (recusa, rede, trecho longo demais), segue para o link
    sem marcar a saída: o aviso do navegador deixa a pessoa ficar ou sair
    sabendo. Recusada antes, ou com descarte em curso, nada se grava aqui.
  */
  Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (link) {
    if (link.pathname !== base || link.origin !== window.location.origin) return
    function go() {
      /* O contexto de agora, não o do clique: a gravação pode ter demorado. */
      if (window.EscribaContinuidade) window.EscribaContinuidade.carry(link)
      window.location.href = link.href
    }
    link.addEventListener('click', function (event) {
      var modified = event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      if (event.defaultPrevented || modified) return
      /* Descartando: sair agora gravaria por cima do descarte o que ele joga fora. */
      if (discarding) return event.preventDefault()
      if (blocked || (!dirty.size && !inFlight)) return
      event.preventDefault()
      save()
        .then(function () {
          leaving = true
          go()
        })
        .catch(go)
    })
  })

  copyButton.addEventListener('click', function () {
    var text = []
    dirty.forEach(function (element) {
      var time = element.closest('.segmento').querySelector('.tempo span')
      text.push((time ? time.textContent + '\n' : '') + element.textContent)
    })
    navigator.clipboard.writeText(text.join('\n\n')).then(function () {
      copyButton.textContent = 'Trechos copiados'
    })
  })

  /* Ações que gravam a partir do rascunho salvo: primeiro grava o que falta. */
  function afterSave(button, path, body) {
    busy(button, true)
    save()
      .then(function () {
        return act(button, path, body)
      })
      .catch(function () {
        busy(button, false)
      })
  }

  var concludeButton = root.querySelector('[data-concluir]')
  concludeButton.addEventListener('click', function () {
    afterSave(concludeButton, '/versoes', function () {
      return { revisao: revision }
    })
  })

  var approveButton = root.querySelector('[data-aprovar]')
  if (approveButton) {
    approveButton.addEventListener('click', function () {
      afterSave(approveButton, '/aprovar', function () {
        return { revisao: revision, versao: version }
      })
    })
  }

  /*
    Descartar não grava o que está na tela: espera só a gravação em curso.
    data-destino diz para onde o rascunho volta ("versao" ou "transcricao");
    sem ele, o servidor volta à última versão (ou ao motor, sem versão).
  */
  function setEditable(on) {
    trechos.forEach(function (element) {
      element.setAttribute('contenteditable', on ? 'plaintext-only' : 'false')
    })
  }

  var discardButtons = Array.prototype.slice.call(root.querySelectorAll('[data-descartar]'))
  discardButtons.forEach(function (button) {
    button.addEventListener('click', function () {
      clearTimeout(timer)
      /* Enquanto descarta, o texto não aceita edição: nada a salvar por cima do descarte. */
      discarding = true
      setEditable(false)
      discardButtons.forEach(function (one) {
        busy(one, true)
      })
      Promise.resolve(inFlight)
        .catch(function () {})
        .then(function () {
          return act(button, '/rascunho/descartar', function () {
            var body = { revisao: revision }
            if (button.dataset.destino) body.destino = button.dataset.destino
            return body
          })
        })
        .then(function () {
          /* Com sucesso a página recarrega; na recusa, os botões voltam. */
          if (!leaving) {
            discarding = false
            setEditable(true)
            discardButtons.forEach(function (one) {
              busy(one, false)
            })
          }
        })
    })
  })

  /* ---------- Localizar e substituir ---------- */

  var finder = root.querySelector('[data-localizar]')
  var openFinder = root.querySelector('[data-abrir-localizar]')
  var term = finder.querySelector('[data-termo]')
  var replacement = finder.querySelector('[data-substituto]')
  var caseSensitive = finder.querySelector('[data-maiusculas]')
  var count = finder.querySelector('[data-contagem]')
  var replaceAllButton = finder.querySelector('[data-substituir-todas]')
  var highlights = window.CSS && CSS.highlights && window.Highlight
  var matches = []
  var current = -1

  function pattern() {
    var escaped = term.value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    return new RegExp(escaped, caseSensitive.checked ? 'g' : 'gi')
  }

  function range(match) {
    var node = match.element.firstChild
    /* Sem um nó de texto que caiba a ocorrência, não pinta (nunca IndexSizeError). */
    if (!node || node.nodeType !== 3 || node.length < match.index + match.length) return null
    var r = document.createRange()
    r.setStart(node, match.index)
    r.setEnd(node, match.index + match.length)
    return r
  }

  function paint() {
    if (!highlights) return
    CSS.highlights.delete('localizar')
    CSS.highlights.delete('localizar-atual')
    if (!matches.length) return
    var ranges = matches.map(range).filter(Boolean)
    if (ranges.length) CSS.highlights.set('localizar', new Highlight(...ranges))
    var active = current >= 0 ? range(matches[current]) : null
    if (active) CSS.highlights.set('localizar-atual', new Highlight(active))
  }

  function describe() {
    if (!term.value) count.textContent = ''
    else if (!matches.length) count.textContent = 'Nenhuma ocorrência'
    else count.textContent = current + 1 + ' de ' + matches.length + (matches.length === 1 ? ' ocorrência' : ' ocorrências')
    replaceAllButton.textContent = matches.length > 1 ? 'Substituir as ' + matches.length : 'Substituir todas'
  }

  function find(keep) {
    matches = []
    if (term.value) {
      var regex = pattern()
      trechos.forEach(function (element) {
        /* Um nó de texto só: o editor é plaintext-only e Enter não quebra o trecho. */
        element.normalize()
        var text = element.textContent
        var found
        regex.lastIndex = 0
        while ((found = regex.exec(text))) {
          matches.push({ element: element, index: found.index, length: found[0].length })
        }
      })
    }
    current = matches.length ? Math.min(Math.max(keep || 0, 0), matches.length - 1) : -1
    paint()
    describe()
  }

  function show(index) {
    if (!matches.length) return
    current = (index + matches.length) % matches.length
    paint()
    describe()
    matches[current].element.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }

  function replaceIn(element, from, length) {
    var text = element.textContent
    element.textContent = text.slice(0, from) + replacement.value + text.slice(from + length)
    changed(element)
  }

  openFinder.addEventListener('click', function () {
    finder.hidden = !finder.hidden
    openFinder.setAttribute('aria-expanded', String(!finder.hidden))
    if (!finder.hidden) {
      term.focus()
      find()
    } else if (highlights) {
      CSS.highlights.clear()
    }
  })
  finder.querySelector('[data-fechar-localizar]').addEventListener('click', function () {
    finder.hidden = true
    openFinder.setAttribute('aria-expanded', 'false')
    if (highlights) CSS.highlights.clear()
    openFinder.focus()
  })
  finder.addEventListener('submit', function (event) {
    event.preventDefault()
    show(current + 1)
  })
  term.addEventListener('input', function () {
    find()
  })
  caseSensitive.addEventListener('change', function () {
    find()
  })
  finder.querySelector('[data-proxima]').addEventListener('click', function () {
    show(current + 1)
  })
  finder.querySelector('[data-anterior]').addEventListener('click', function () {
    show(current - 1)
  })
  finder.querySelector('[data-substituir]').addEventListener('click', function () {
    if (current < 0 || blocked || discarding) return
    var match = matches[current]
    replaceIn(match.element, match.index, match.length)
    find(current)
    if (matches.length) show(current)
  })
  replaceAllButton.addEventListener('click', function () {
    if (!matches.length || blocked || discarding) return
    /* De trás para a frente, para os índices do mesmo trecho continuarem valendo. */
    for (var i = matches.length - 1; i >= 0; i--) {
      replaceIn(matches[i].element, matches[i].index, matches[i].length)
    }
    find()
  })
})()
