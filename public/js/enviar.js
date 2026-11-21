/*
  Envio de áudios (C15). Para cada arquivo: pede a URL ao servidor, manda o
  arquivo direto ao armazenamento por PUT com XHR (para ter o progresso) e
  confirma. Um arquivo com erro mostra o motivo e não para os outros.
  Depende de /js/csrf.js (postJson).
*/
;(function () {
  var root = document.getElementById('envio')
  if (!root) return

  var EXTENSIONS = root.dataset.extensoes.split(',')
  /* Os mesmos textos de recusa do servidor (uploads_controller.ts). */
  var REFUSALS = JSON.parse(root.dataset.recusas)
  var MAX_BYTES = Number(root.dataset.maxBytes)
  var TODAY = root.dataset.hoje
  /* A URL assinada vale 15 minutos; depois disso, pede outra. */
  var URL_TTL_MS = 14 * 60 * 1000
  var WHATSAPP = /^WhatsApp Audio (\d{4}-\d{2}-\d{2}) at \d{2}\.\d{2}\.\d{2}(?:\.[a-z0-9]+)?$/i

  var input = document.getElementById('arquivos')
  var drop = root.querySelector('[data-soltar]')
  var list = root.querySelector('[data-lista]')
  var footer = root.querySelector('[data-rodape]')
  var summary = root.querySelector('[data-resumo]')
  var sendButton = root.querySelector('[data-enviar]')
  var failures = root.querySelector('[data-aviso-falhas]')
  var done = root.querySelector('[data-concluido]')
  var template = document.getElementById('modelo-arquivo')

  var items = []
  var counter = 0
  var sending = false

  function extensionOf(name) {
    var dot = name.lastIndexOf('.')
    return dot > 0 ? name.slice(dot + 1).toLowerCase() : ''
  }

  function megabytes(bytes) {
    if (bytes < 1024 * 1024) return Math.max(1, Math.round(bytes / 1024)) + ' KB'
    var value = bytes / (1024 * 1024)
    return value.toLocaleString('pt-BR', { maximumFractionDigits: value < 10 ? 1 : 0 }) + ' MB'
  }

  /* AAAA-MM-DD que existe no calendário (31/02 não). */
  function validDate(iso) {
    var date = new Date(iso + 'T12:00:00Z')
    return !isNaN(date) && date.toISOString().slice(0, 10) === iso
  }

  function brDate(iso) {
    var parts = iso.split('-')
    return parts[2] + '/' + parts[1] + '/' + parts[0]
  }

  function plural(n, one, many) {
    return n + ' ' + (n === 1 ? one : many)
  }

  function find(item, name) {
    return item.el.querySelector('[data-' + name + ']')
  }

  function setProgress(item, text, percent) {
    find(item, 'progresso').hidden = false
    find(item, 'progresso-texto').textContent = text
    find(item, 'progresso-barra').style.width = percent + '%'
  }

  function setReason(item, title, detail) {
    var reason = find(item, 'motivo')
    reason.hidden = !title
    find(item, 'motivo-titulo').textContent = title || ''
    find(item, 'motivo-detalhe').textContent = detail || ''
  }

  /* Estados: pronto, recusado, enviando, interrompido, enviada. */
  function render(item) {
    var status = item.status
    var editable = status === 'pronto'
    item.el.classList.toggle('arquivo-recusado', status === 'recusado' || status === 'interrompido')
    find(item, 'campo-data').hidden = !editable
    find(item, 'data-fixa').hidden = status !== 'enviando' && status !== 'enviada'
    find(item, 'data-texto').textContent = item.date ? brDate(item.date) : ''
    find(item, 'enviada').hidden = status !== 'enviada'
    find(item, 'ver').hidden = status !== 'enviada'
    find(item, 'remover').hidden = status === 'enviando' || status === 'enviada'
    find(item, 'tentar').hidden = status !== 'interrompido'
    find(item, 'progresso').hidden = status === 'recusado' || status === 'enviada'
    find(item, 'progresso').classList.toggle('progresso-parado', status === 'interrompido')
    if (status === 'pronto') {
      setReason(item, null)
      setProgress(item, 'Pronto para enviar', 0)
    }
    if (status === 'enviada') setReason(item, null)
  }

  function refresh() {
    var ready = items.filter(function (item) {
      return item.status === 'pronto'
    })
    var refused = items.filter(function (item) {
      return item.status === 'recusado'
    }).length
    list.hidden = items.length === 0
    footer.hidden = ready.length === 0 || sending
    var bytes = ready.reduce(function (sum, item) {
      return sum + item.file.size
    }, 0)
    summary.textContent =
      plural(ready.length, 'arquivo', 'arquivos') +
      ', ' +
      megabytes(bytes) +
      '.' +
      (refused ? ' ' + plural(refused, 'recusado não será enviado.', 'recusados não serão enviados.') : '') +
      ' Confira as datas e toque em Enviar. Mantenha esta página aberta até a confirmação.'
    sendButton.textContent = 'Enviar ' + plural(ready.length, 'mensagem', 'mensagens')
  }

  function refuse(item, title, detail) {
    item.status = 'recusado'
    find(item, 'meta').textContent = megabytes(item.file.size)
    render(item)
    setReason(item, title, detail)
  }

  function interrupt(item, text, percent) {
    item.status = 'interrompido'
    render(item)
    setProgress(item, text, percent)
  }

  function add(file) {
    var el = template.content.firstElementChild.cloneNode(true)
    var id = 'data-' + ++counter
    var item = { file: file, el: el, status: 'pronto', date: TODAY, upload: null, percent: 0 }
    var match = WHATSAPP.exec(file.name)
    var fromName = match && validDate(match[1]) && match[1] <= TODAY
    if (fromName) item.date = match[1]

    find(item, 'nome').textContent = file.name
    find(item, 'meta').textContent =
      megabytes(file.size) +
      (fromName ? ' · data lida do nome do arquivo' : ' · sem data no nome; usamos a data de hoje')
    var label = find(item, 'campo-data').querySelector('label')
    var date = find(item, 'data')
    label.htmlFor = id
    date.id = id
    date.max = TODAY
    date.value = item.date
    date.addEventListener('change', function () {
      item.date = date.value
    })
    find(item, 'remover').addEventListener('click', function () {
      if (item.status === 'enviando') return
      items.splice(items.indexOf(item), 1)
      el.remove()
      refresh()
    })
    find(item, 'tentar').addEventListener('click', function () {
      if (sending) return
      item.status = 'pronto'
      render(item)
      sendAll([item])
    })

    items.push(item)
    list.appendChild(el)
    render(item)

    if (EXTENSIONS.indexOf(extensionOf(file.name)) === -1) {
      refuse(item, REFUSALS.formato.erro, REFUSALS.formato.detalhe)
    } else if (file.size > MAX_BYTES) {
      refuse(item, REFUSALS.tamanho.erro, REFUSALS.tamanho.detalhe)
    } else if (file.size === 0) {
      refuse(item, 'Arquivo vazio', 'Escolha o arquivo de novo.')
    }
  }

  function addFiles(files) {
    if (sending) return
    done.hidden = true
    for (var i = 0; i < files.length; i++) add(files[i])
    refresh()
  }

  function readJson(response) {
    return response.json().catch(function () {
      return {}
    })
  }

  /* Pede a URL; devolve true se pode seguir para o PUT. */
  function requestUrl(item) {
    if (item.upload && Date.now() - item.upload.at < URL_TTL_MS) return Promise.resolve(true)
    item.upload = null
    return window
      .postJson('/enviar/arquivos', {
        nome: item.file.name,
        tamanho: item.file.size,
        dataReuniao: item.date,
      })
      .then(function (response) {
        return readJson(response).then(function (body) {
          if (response.status === 201) {
            item.upload = {
              id: body.id,
              url: body.url,
              contentType: body.contentType,
              at: Date.now(),
            }
            return true
          }
          if (body.motivo === 'formato' || body.motivo === 'tamanho') {
            refuse(item, body.erro, body.detalhe)
          } else if (body.motivo === 'data') {
            /* A data pode ser corrigida aqui mesmo. */
            item.status = 'pronto'
            render(item)
            setReason(item, body.erro, body.detalhe)
          } else {
            /* Limite do dia, envio desligado, sessão vencida, erro do servidor: dá para tentar de novo. */
            interrupt(
              item,
              (body.erro || 'Não foi possível enviar') +
                '. ' +
                (body.detalhe || 'Recarregue a página e tente de novo.'),
              0
            )
          }
          return false
        })
      })
      .catch(function () {
        interrupt(item, 'Não foi possível falar com o servidor.', 0)
        return false
      })
  }

  function put(item) {
    return new Promise(function (resolve) {
      var xhr = new XMLHttpRequest()
      xhr.open('PUT', item.upload.url)
      xhr.setRequestHeader('Content-Type', item.upload.contentType)
      xhr.upload.onprogress = function (event) {
        if (!event.lengthComputable) return
        item.percent = Math.floor((event.loaded / event.total) * 100)
        setProgress(item, 'Enviando, ' + item.percent + '%', item.percent)
      }
      xhr.onload = function () {
        if (xhr.status >= 200 && xhr.status < 300) {
          /* Chegou: uma nova tentativa só confirma, sem mandar de novo. */
          item.upload.sent = true
          return resolve(true)
        }
        /* Assinatura vencida ou recusada: a próxima tentativa pede outra URL. */
        item.upload = null
        interrupt(item, 'O armazenamento recusou o arquivo.', item.percent)
        resolve(false)
      }
      xhr.onerror = xhr.onabort = xhr.ontimeout = function () {
        interrupt(item, 'Interrompido aos ' + item.percent + '%: a conexão caiu.', item.percent)
        resolve(false)
      }
      xhr.send(item.file)
    })
  }

  function confirm(item) {
    return window
      .postJson('/enviar/arquivos/' + item.upload.id + '/confirmar')
      .then(function (response) {
        return readJson(response).then(function (body) {
          if (response.ok) {
            item.status = 'enviada'
            item.upload = null
            render(item)
            return
          }
          /* Descartado ou vencido: a próxima tentativa começa do zero. Outro erro: só confirma de novo. */
          if (response.status === 422 || response.status === 404) item.upload = null
          interrupt(item, body.erro || 'Não foi possível confirmar o envio.', 100)
        })
      })
      .catch(function () {
        interrupt(item, 'Enviado, mas não foi possível confirmar.', 100)
      })
  }

  function sendOne(item) {
    item.status = 'enviando'
    item.percent = 0
    render(item)
    setProgress(item, 'Enviando, 0%', 0)
    if (item.upload && item.upload.sent) {
      setProgress(item, 'Confirmando', 100)
      return confirm(item)
    }
    return requestUrl(item)
      .then(function (ok) {
        return ok && put(item)
      })
      .then(function (ok) {
        return ok && confirm(item)
      })
  }

  function sendAll(queue) {
    sending = true
    sendButton.disabled = true
    failures.hidden = true
    refresh()
    var chain = Promise.resolve()
    queue.forEach(function (item) {
      item.status = 'enviando'
      render(item)
      setProgress(item, 'Na fila deste envio', 0)
      chain = chain.then(function () {
        return sendOne(item)
      })
    })
    return chain.then(function () {
      sending = false
      sendButton.disabled = false
      var sent = items.filter(function (item) {
        return item.status === 'enviada'
      }).length
      var stopped = items.filter(function (item) {
        return item.status === 'interrompido'
      }).length
      failures.hidden = stopped === 0
      root.querySelector('[data-falhas-titulo]').textContent =
        plural(stopped, 'arquivo não foi enviado.', 'arquivos não foram enviados.')
      done.hidden = sent === 0
      root.querySelector('[data-concluido-titulo]').textContent =
        plural(sent, 'mensagem enviada.', 'mensagens enviadas.')
      refresh()
    })
  }

  sendButton.addEventListener('click', function () {
    var ready = items.filter(function (item) {
      return item.status === 'pronto'
    })
    var invalid = ready.filter(function (item) {
      return !item.date || !validDate(item.date) || item.date > TODAY
    })
    if (invalid.length) {
      invalid[0].el.querySelector('[data-data]').reportValidity()
      return
    }
    if (ready.length) sendAll(ready)
  })

  var exitDialog = root.querySelector('[data-saida]')
  var destination
  document.addEventListener('click', function (event) {
    var link = event.target.closest('a[href]')
    if (!link || link.target || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    if (!items.some(function (item) {
      return ['pronto', 'enviando', 'interrompido'].includes(item.status)
    })) return
    event.preventDefault()
    destination = link.href
    exitDialog.returnValue = ''
    exitDialog.showModal()
  })
  exitDialog.addEventListener('close', function () {
    if (exitDialog.returnValue === 'sair') window.location.assign(destination)
  })

  input.addEventListener('change', function () {
    addFiles(input.files)
    input.value = ''
  })

  drop.addEventListener('dragover', function (event) {
    event.preventDefault()
  })
  drop.addEventListener('drop', function (event) {
    event.preventDefault()
    addFiles(event.dataTransfer.files)
  })
})()
