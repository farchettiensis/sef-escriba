/*
  Protótipo navegável da leitura em parágrafos, da escuta por trecho e da
  retomada entre leitura e edição (#68, #72). Só do mock-up.

  Cada página diz no <body>:
    data-alternativa  a | b | c | d (d = a com "Repetir trecho")
    data-tela         leitura | edicao
    data-prefixo      prefixo dos arquivos do percurso (a, b, c, d, outra)
    data-mensagem     longa | outra (outra mensagem, para conferir que o contexto não passa de uma à outra)

  A retomada é a mesma que a alternativa A propõe para o app: ao seguir o link
  entre leitura e edição da mesma mensagem, o destino recebe no endereço
  (#t=…&trecho=…&y=…) o ponto do áudio, o trecho visível e a altura dele na
  tela. Recarregar ou voltar pelo navegador usa a cópia guardada na aba
  (sessionStorage), uma por mensagem. Abrir a página direto começa do início.
*/
;(function () {
  var M = window.MENSAGEM
  var body = document.body
  var ALT = body.dataset.alternativa
  var TELA = body.dataset.tela
  var PREFIX = body.dataset.prefixo
  var MSG = body.dataset.mensagem || 'longa'
  var READING = PREFIX + '-leitura.html'
  var EDITOR = PREFIX + '-edicao.html'
  var KEY = 'escriba:escuta:' + MSG
  var EDITS_KEY = 'escriba-mock:texto:' + MSG

  var MESSAGES = {
    longa: { title: 'A paciência que trabalha em silêncio', segments: M.segmentos },
    outra: { title: 'O amor que serve (outra mensagem)', segments: M.segmentos.slice(0, 48) },
  }
  var message = MESSAGES[MSG]
  var DURATION = M.duracaoMs / 1000
  var ALT_NAMES = {
    a: 'A · Parágrafos com o trecho como alvo (escolhida)',
    b: 'B · Botão de escuta por parágrafo',
    c: 'C · Marcação de tempo no texto',
    d: 'D · A com “Repetir trecho” (experimento)',
  }

  /* ---------- utilidades ---------- */

  function el(tag, attrs, children) {
    var node = document.createElement(tag)
    Object.keys(attrs || {}).forEach(function (name) {
      var value = attrs[name]
      if (value === false || value === null || value === undefined) return
      if (name === 'text') node.textContent = value
      else if (name === 'class') node.className = value
      else node.setAttribute(name, value === true ? '' : value)
    })
    ;(children || []).forEach(function (child) {
      if (child) node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child)
    })
    return node
  }

  function icon(kind) {
    var paths = {
      tocar: 'M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z',
      repetir:
        'M17 2l4 4-4 4V7H7a3 3 0 0 0-3 3v1H2v-1a5 5 0 0 1 5-5h10V2Zm-10 20l-4-4 4-4v3h10a3 3 0 0 0 3-3v-1h2v1a5 5 0 0 1-5 5H7v3Z',
    }
    var svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg')
    svg.setAttribute('viewBox', '0 0 24 24')
    svg.setAttribute('fill', 'currentColor')
    svg.setAttribute('aria-hidden', 'true')
    var path = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    path.setAttribute('d', paths[kind])
    svg.appendChild(path)
    return svg
  }

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0))
    var h = Math.floor(seconds / 3600)
    var m = Math.floor((seconds % 3600) / 60)
    var s = String(seconds % 60).padStart(2, '0')
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  }

  function edits() {
    try {
      return JSON.parse(sessionStorage.getItem(EDITS_KEY)) || {}
    } catch (e) {
      return {}
    }
  }

  var saved = edits()
  var segments = message.segments.map(function (one) {
    var text = Object.prototype.hasOwnProperty.call(saved, one.posicao) ? saved[one.posicao] : one.texto
    return { posicao: one.posicao, inicioMs: one.inicioMs, fimMs: one.fimMs, texto: text }
  })
  /* A leitura não mostra trecho esvaziado; o editor mostra todos. */
  var shown = TELA === 'leitura' ? segments.filter(function (s) { return s.texto.trim() }) : segments
  var paragraphs = window.Agrupar.pausaEPontuacao(shown)

  /* ---------- página ---------- */

  var main = el('main', { class: 'pagina' })
  body.appendChild(
    el('header', { class: 'topo' }, [
      el('a', { class: 'marca', href: 'index.html' }, [
        el('img', { src: '../../../../public/img/sef-simbolo.png', alt: '', width: 28, height: 28 }),
        'Escriba',
      ]),
      el('nav', { class: 'navegacao', 'aria-label': 'Principal' }, [
        el('a', { href: 'index.html', 'aria-current': 'page', text: 'Acervo' }),
        el('a', { href: 'index.html', text: 'Enviar áudios' }),
      ]),
      el('div', { class: 'conta' }, [el('button', { class: 'tema', type: 'button', 'data-tema': true, text: 'Tema escuro' })]),
    ])
  )
  body.appendChild(main)

  var crumb = el('p', { class: 'data' }, [el('a', { href: 'index.html', text: 'Acervo' }), ' / quarta-feira, 18 de novembro de 2026'])
  var text = el('div', { class: 'texto-mensagem alt-' + ALT, 'data-texto': true })
  var status = el('span', { class: TELA === 'edicao' ? 'retomada-aviso' : 'sr-only', role: 'status', 'data-retomada': true })

  if (TELA === 'leitura') {
    var hints = {
      a: 'Toque num trecho para ouvir a partir dele. Teclado: Tab chega ao texto, ← → passam de trecho, ↑ ↓ de parágrafo, Enter ouve.',
      b: 'Use ▶ ao lado do parágrafo, ou toque num trecho.',
      c: 'Toque numa marcação de tempo para ouvir a partir dela.',
    }
    hints.d = hints.a
    text.classList.add('com-escuta')
    main.appendChild(
      el('div', { class: 'leitura' }, [
        el('article', {}, [
          el('header', { class: 'leitura-cabecalho' }, [
            crumb,
            el('h1', { text: message.title }),
            el('p', {}, [el('span', { class: 'estado estado-revisao', text: 'Em revisão' }), ' ', el('span', { class: 'tag-alternativa', text: ALT_NAMES[ALT] })]),
          ]),
          el('div', { class: 'opcoes-texto' }, [
            el('label', {}, [el('input', { type: 'checkbox', checked: true, 'data-alternar-tempo': true }), ' Mostrar marcação de tempo']),
            el('span', { text: hints[ALT] }),
            status,
          ]),
          text,
        ]),
        el('aside', { class: 'ficha', 'aria-label': 'Sobre a mensagem' }, [
          el('dl', {}, [
            el('div', {}, [el('dt', { text: 'Reunião' }), el('dd', { text: '18/11/2026' })]),
            el('div', {}, [el('dt', { text: 'Duração' }), el('dd', { text: '17 min' })]),
          ]),
          el('div', { class: 'acoes-ficha' }, [
            el('a', { class: 'botao botao-primario', href: EDITOR, text: 'Editar transcrição' }),
            el('a', { class: 'botao botao-discreto', href: MSG === 'outra' ? 'a-leitura.html' : 'outra-leitura.html', text: MSG === 'outra' ? 'Ir para a mensagem longa' : 'Ir para outra mensagem' }),
          ]),
        ]),
      ])
    )
  } else {
    main.appendChild(
      el('div', { class: 'revisao-topo' }, [
        el('div', { class: 'titulo' }, [
          crumb,
          el('h1', { text: message.title }),
          el('p', {}, [el('span', { class: 'estado estado-revisao', text: 'Modo de edição' }), ' ', el('span', { class: 'tag-alternativa', text: ALT_NAMES[ALT] })]),
        ]),
        el('div', { class: 'botoes' }, [
          el('button', { class: 'botao botao-discreto', type: 'button', text: 'Descartar alterações' }),
          el('button', { class: 'botao botao-primario', type: 'button', text: 'Concluir edição' }),
        ]),
      ])
    )
    main.appendChild(el('p', { class: 'rascunho-situacao', text: 'Texto da transcrição automática, salvo sozinho enquanto você escreve.' }))
    var savedLabel = el('span', { class: 'salvo', role: 'status', text: 'Rascunho salvo' })
    main.appendChild(
      el('div', { class: 'leitura' }, [
        el('section', { class: 'editor', 'aria-label': 'Texto da mensagem' }, [
          el('div', { class: 'ferramentas', role: 'toolbar', 'aria-label': 'Edição' }, [
            el('button', { class: 'botao botao-discreto botao-pequeno', type: 'button', text: 'Localizar e substituir' }),
            el('span', { class: 'separador' }),
            status,
            savedLabel,
          ]),
          text,
        ]),
        el('aside', { class: 'ficha', 'aria-label': 'Sobre a mensagem' }, [
          el('dl', {}, [
            el('div', {}, [el('dt', { text: 'Reunião' }), el('dd', { text: '18/11/2026' })]),
            el('div', {}, [el('dt', { text: 'Texto' }), el('dd', { text: 'Rascunho da transcrição automática' })]),
          ]),
          el('div', { class: 'acoes-ficha' }, [el('a', { class: 'botao botao-secundario', href: READING, text: 'Ver como leitura' })]),
        ]),
      ])
    )
  }

  /* ---------- texto ---------- */

  function span(segment, attrs) {
    var a = Object.assign(
      { class: 'trecho', 'data-posicao': segment.posicao, 'data-inicio': segment.inicioMs, 'data-fim': segment.fimMs, text: segment.texto },
      attrs || {}
    )
    return el('span', a)
  }

  function listenButton(ms, extra) {
    return el('button', Object.assign({ class: 'ouvir-tempo', type: 'button', 'aria-label': 'Ouvir a partir de ' + clock(ms / 1000), 'data-ouvir': ms }, extra || {}), [
      icon('tocar'),
      el('span', { text: clock(ms / 1000) }),
    ])
  }

  function joined(nodes) {
    var out = []
    nodes.forEach(function (node, i) {
      if (i) out.push(' ')
      out.push(node)
    })
    return out
  }

  var hint = null
  if (TELA === 'leitura') {
    paragraphs.forEach(function (group) {
      var start = group[0].inicioMs
      if (ALT === 'a' || ALT === 'd') {
        text.appendChild(
          el('div', { class: 'paragrafo' }, [
            el('span', { class: 'tempo', text: clock(start / 1000) }),
            el('p', {}, joined(group.map(function (s) {
              return span(s, { tabindex: '-1', role: 'button', 'aria-describedby': 'dica-ouvir' })
            }))),
          ])
        )
      } else if (ALT === 'b') {
        text.appendChild(
          el('div', { class: 'paragrafo' }, [
            el('span', { class: 'tempo' }, [listenButton(start, { class: 'ouvir-tempo ouvir-paragrafo' })]),
            el('p', {}, joined(group.map(function (s) { return span(s) }))),
          ])
        )
      } else {
        text.appendChild(
          el('div', { class: 'paragrafo', style: 'grid-template-columns:1fr' }, [
            el('p', {}, joined(group.map(function (s) {
              var frag = document.createDocumentFragment()
              frag.appendChild(
                el('button', { class: 'marca-tempo', type: 'button', 'data-ouvir': s.inicioMs, 'aria-label': 'Ouvir a partir de ' + clock(s.inicioMs / 1000) }, [
                  el('span', { text: clock(s.inicioMs / 1000) }),
                ])
              )
              frag.appendChild(span(s))
              return frag
            }))),
          ])
        )
      }
    })
    if (ALT === 'a' || ALT === 'd') {
      hint = el('span', { class: 'dica-ouvir', id: 'dica-ouvir', hidden: true }, [icon('tocar'), el('span', { 'data-dica': true })])
      text.appendChild(hint)
    }
  } else if (ALT === 'b') {
    paragraphs.forEach(function (group) {
      var button = listenButton(group[0].inicioMs, { class: 'ouvir-tempo ouvir-paragrafo' })
      text.appendChild(
        el('div', { class: 'paragrafo' }, [
          el('span', { class: 'tempo' }, [button]),
          el('p', {}, joined(group.map(function (s) {
            return span(s, { contenteditable: 'plaintext-only', spellcheck: 'true', 'data-trecho': true })
          }))),
        ])
      )
    })
  } else {
    paragraphs.forEach(function (group) {
      text.appendChild(
        el('div', { class: 'paragrafo-edicao' }, group.map(function (s) {
          var times = [listenButton(s.inicioMs)]
          if (ALT === 'd') {
            times.push(
              el('button', {
                class: 'repetir',
                type: 'button',
                'data-repetir': true,
                'aria-pressed': 'false',
                'aria-label': 'Repetir de ' + clock(s.inicioMs / 1000) + ' a ' + clock(Math.ceil(s.fimMs / 1000)),
                title: 'Repetir este trecho',
              }, [icon('repetir')])
            )
          }
          return el('div', { class: 'segmento', 'data-posicao': s.posicao, 'data-inicio': s.inicioMs, 'data-fim': s.fimMs, style: ALT === 'd' ? 'grid-template-columns:7rem 1fr' : null }, [
            el('span', { class: 'tempo' }, times),
            el('div', {}, [el('p', { contenteditable: 'plaintext-only', spellcheck: 'true', 'data-trecho': true, text: s.texto })]),
          ])
        }))
      )
    })
  }

  /* ---------- player ---------- */

  var playButton = el('button', { class: 'tocar', type: 'button', 'aria-pressed': 'false', 'aria-label': 'Tocar' }, [])
  playButton.innerHTML =
    '<svg class="icone-tocar" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>' +
    '<svg class="icone-pausar" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
  var now = el('span', { text: '0:00' })
  var done = el('div', { class: 'feito' })
  var head = el('span', { class: 'cabeca' })
  var track = el('div', { class: 'trilha' }, [done, head])
  var speed = el('select', { id: 'velocidade' }, [
    el('option', { value: '0.75', text: '0,75×' }),
    el('option', { value: '1', selected: true, text: '1×' }),
    el('option', { value: '1.25', text: '1,25×' }),
    el('option', { value: '1.5', text: '1,5×' }),
  ])
  var repeatBar = el('div', { class: 'repeticao', hidden: true, role: 'status' })
  var wave = el('span', { class: 'onda onda-sinal', 'aria-hidden': 'true' }, [el('i'), el('i'), el('i'), el('i'), el('i')])
  body.appendChild(
    el('div', { class: 'player', role: 'region', 'aria-label': 'Áudio da mensagem' }, [
      playButton,
      el('div', { class: 'barra' }, [wave, now, track, el('span', { text: clock(DURATION) })]),
      el('label', { class: 'sr-only', for: 'velocidade', text: 'Velocidade' }),
      speed,
      repeatBar,
    ])
  )

  var audio = new Audio('audio/mensagem.m4a')
  audio.preload = 'metadata'
  var pending = null

  function time() {
    return pending !== null ? pending : audio.currentTime
  }

  function paint(t) {
    var share = Math.min(100, (t / (audio.duration || DURATION)) * 100)
    now.textContent = clock(t)
    done.style.width = share + '%'
    head.style.left = share + '%'
  }

  /* Antes dos metadados (o iOS só os carrega no play), guarda o ponto e o aplica depois. */
  function setTime(t) {
    t = Math.min(Math.max(0, t), DURATION)
    if (audio.readyState >= 1) {
      audio.currentTime = t
      pending = null
    } else {
      pending = t
    }
    paint(t)
    highlight(t)
  }

  audio.addEventListener('loadedmetadata', function () {
    if (pending !== null) {
      audio.currentTime = pending
      pending = null
    }
  })

  function play() {
    var p = audio.play()
    if (p) p.catch(function () {})
  }

  function seek(t, andPlay) {
    stopRepeat()
    setTime(t)
    if (andPlay) play()
  }

  function setPlaying(on) {
    playButton.setAttribute('aria-pressed', String(on))
    playButton.setAttribute('aria-label', on ? 'Pausar' : 'Tocar')
  }

  var targets = Array.prototype.slice.call(text.querySelectorAll('[data-inicio]'))
  var current = null

  function highlight(t) {
    var found = null
    for (var i = 0; i < targets.length; i++) {
      if (Number(targets[i].dataset.inicio) / 1000 <= t + 0.05) found = targets[i]
      else break
    }
    current = found
    targets.forEach(function (one) {
      one.classList.toggle('tocando', one === found && !audio.paused)
    })
    if (found && roving && !text.contains(document.activeElement)) activate(found, false)
  }

  audio.addEventListener('play', function () {
    setPlaying(true)
    highlight(time())
  })
  audio.addEventListener('pause', function () {
    setPlaying(false)
    highlight(time())
  })
  audio.addEventListener('timeupdate', function () {
    if (pending !== null) return
    paint(audio.currentTime)
    highlight(audio.currentTime)
  })

  playButton.addEventListener('click', function () {
    if (!audio.paused) {
      clearTimeout(repeatTimer)
      return audio.pause()
    }
    if (repeat && audio.currentTime >= repeat.end - 0.05) audio.currentTime = repeat.start
    play()
  })
  speed.addEventListener('change', function () {
    audio.playbackRate = Number(speed.value)
  })
  track.addEventListener('click', function (event) {
    var box = track.getBoundingClientRect()
    var share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    seek(share * DURATION, false)
  })

  /* ---------- escuta por trecho ---------- */

  function startOf(node) {
    return Number(node.dataset.inicio) / 1000
  }

  function selecting() {
    var selection = window.getSelection()
    return selection && !selection.isCollapsed && selection.toString().trim() !== ''
  }

  var roving = TELA === 'leitura' && (ALT === 'a' || ALT === 'd')
  var active = null

  function activate(node, focus) {
    if (active) active.tabIndex = -1
    active = node
    node.tabIndex = 0
    if (focus) {
      node.focus({ preventScroll: true })
      node.scrollIntoView({ block: 'nearest' })
    }
  }

  function showHint(node) {
    if (!hint) return
    var rect = node.getClientRects()[0]
    if (!rect) return
    var box = text.getBoundingClientRect()
    hint.querySelector('[data-dica]').textContent = 'Ouvir a partir de ' + clock(startOf(node))
    hint.hidden = false
    var left = Math.min(rect.left - box.left, box.width - hint.offsetWidth)
    hint.style.left = Math.max(0, left) + 'px'
    hint.style.top = rect.top - box.top - 4 + 'px'
  }

  function hideHint() {
    if (!hint) return
    var focused = !touching && text.contains(document.activeElement) && document.activeElement.classList.contains('trecho')
    if (focused) showHint(document.activeElement)
    else hint.hidden = true
  }

  function toggle(node) {
    if (node === current && !audio.paused) audio.pause()
    else seek(startOf(node), true)
  }

  /* No toque, a dica atrapalha: só com mouse ou teclado. */
  var touching = false
  if (roving) {
    text.addEventListener('pointerdown', function (event) {
      touching = event.pointerType !== 'mouse'
      if (touching && hint) hint.hidden = true
    })
    document.addEventListener('keydown', function () {
      touching = false
    })
    var spans = targets
    if (spans.length) activate(spans[0], false)
    var paragraphStarts = Array.prototype.map.call(text.querySelectorAll('.paragrafo'), function (p) {
      return p.querySelector('.trecho')
    })
    spans.forEach(function (node, i) {
      node.addEventListener('click', function () {
        if (selecting()) return
        activate(node, false)
        toggle(node)
      })
      node.addEventListener('keydown', function (event) {
        var to = null
        var para = node.closest('.paragrafo')
        var p = paragraphStarts.indexOf(para.querySelector('.trecho'))
        if (event.key === 'ArrowRight') to = spans[i + 1]
        else if (event.key === 'ArrowLeft') to = spans[i - 1]
        else if (event.key === 'ArrowDown') to = paragraphStarts[p + 1]
        else if (event.key === 'ArrowUp') to = node === paragraphStarts[p] ? paragraphStarts[p - 1] : paragraphStarts[p]
        else if (event.key === 'Home') to = spans[0]
        else if (event.key === 'End') to = spans[spans.length - 1]
        else if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          return toggle(node)
        } else return
        event.preventDefault()
        if (to) activate(to, true)
      })
      node.addEventListener('focus', function () {
        if (!touching) showHint(node)
      })
      node.addEventListener('blur', hideHint)
      node.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'mouse') showHint(node)
      })
      node.addEventListener('pointerleave', hideHint)
    })
  } else if (TELA === 'leitura' && ALT === 'b') {
    targets.forEach(function (node) {
      node.addEventListener('click', function () {
        if (!selecting()) seek(startOf(node), true)
      })
    })
  }

  Array.prototype.forEach.call(text.querySelectorAll('[data-ouvir]'), function (button) {
    button.addEventListener('click', function () {
      seek(Number(button.dataset.ouvir) / 1000, true)
    })
  })

  /* B na edição: o botão do parágrafo passa a ouvir do trecho em que está o cursor. */
  if (TELA === 'edicao' && ALT === 'b') {
    Array.prototype.forEach.call(text.querySelectorAll('.trecho'), function (node) {
      node.addEventListener('focus', function () {
        var button = node.closest('.paragrafo').querySelector('[data-ouvir]')
        button.dataset.ouvir = node.dataset.inicio
        button.setAttribute('aria-label', 'Ouvir a partir de ' + clock(startOf(node)))
        button.querySelector('span').textContent = clock(startOf(node))
      })
      node.addEventListener('keydown', function (event) {
        if (event.key === 'Enter') event.preventDefault()
      })
    })
  }

  var toggleTimes = document.querySelector('[data-alternar-tempo]')
  if (toggleTimes) {
    toggleTimes.addEventListener('change', function () {
      text.classList.toggle('sem-tempo', !toggleTimes.checked)
    })
  }

  /* ---------- edição simulada: guarda o texto na aba, para a leitura mostrar a correção ---------- */

  var saveTimer = null
  var unsaved = false
  function flush() {
    if (!unsaved) return
    var all = edits()
    Array.prototype.forEach.call(text.querySelectorAll('[data-trecho]'), function (node) {
      var position = node.closest('[data-posicao]').dataset.posicao
      var original = message.segments.find(function (s) { return String(s.posicao) === position }).texto
      var value = node.textContent.trim()
      if (value !== original) all[position] = value
      else delete all[position]
    })
    sessionStorage.setItem(EDITS_KEY, JSON.stringify(all))
    unsaved = false
    var d = new Date()
    savedLabel.textContent = 'Rascunho salvo às ' + String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0')
  }
  if (TELA === 'edicao') {
    text.addEventListener('input', function () {
      unsaved = true
      savedLabel.textContent = 'Salvando…'
      clearTimeout(saveTimer)
      saveTimer = setTimeout(flush, 1200)
    })
    text.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' && event.target.matches('[data-trecho]')) event.preventDefault()
    })
  }

  /* ---------- D: repetir trecho ---------- */

  var repeat = null
  var repeatTimer = null
  var repeatGap = 0.8
  var repeatMargin = 0.25

  function stopRepeat(announce) {
    if (!repeat) return
    clearTimeout(repeatTimer)
    repeat.row.classList.remove('repetindo')
    repeat.button.setAttribute('aria-pressed', 'false')
    repeat = null
    repeatBar.textContent = announce ? 'Repetição encerrada.' : ''
    if (!announce) repeatBar.hidden = true
    else setTimeout(function () { if (!repeat) repeatBar.hidden = true }, 2500)
  }

  function startRepeat(row, button) {
    stopRepeat()
    var start = Math.max(0, Number(row.dataset.inicio) / 1000 - repeatMargin)
    var end = Math.min(DURATION, Number(row.dataset.fim) / 1000 + repeatMargin)
    repeat = { row: row, button: button, start: start, end: end }
    row.classList.add('repetindo')
    button.setAttribute('aria-pressed', 'true')
    repeatBar.textContent = ''
    repeatBar.appendChild(el('strong', { text: 'Repetindo ' + clock(start) + ' a ' + clock(Math.ceil(end)) }))
    var stop = el('button', { class: 'botao botao-secundario botao-pequeno', type: 'button', text: 'Parar a repetição (Esc)' })
    stop.addEventListener('click', function () {
      stopRepeat(true)
    })
    repeatBar.appendChild(stop)
    repeatBar.hidden = false
    setTime(start)
    play()
  }

  function tick() {
    if (repeat && !audio.paused && audio.currentTime >= repeat.end) {
      audio.pause()
      var again = repeat
      repeatTimer = setTimeout(function () {
        if (repeat !== again) return
        audio.currentTime = again.start
        play()
      }, repeatGap * 1000)
    }
    requestAnimationFrame(tick)
  }

  if (ALT === 'd' && TELA === 'edicao') {
    requestAnimationFrame(tick)
    Array.prototype.forEach.call(text.querySelectorAll('[data-repetir]'), function (button) {
      button.addEventListener('click', function () {
        var row = button.closest('.segmento')
        if (repeat && repeat.row === row) stopRepeat(true)
        else startRepeat(row, button)
      })
    })
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && repeat) {
        event.preventDefault()
        stopRepeat(true)
      }
    })
  }

  /* ---------- retomada entre leitura e edição ---------- */

  var lastWrite = 0

  function anchors() {
    return TELA === 'leitura' || ALT === 'b' ? targets.filter(function (n) { return n.classList.contains('trecho') }) : targets
  }

  function visible(node) {
    var r = node.getBoundingClientRect()
    return r.bottom > 0 && r.top < window.innerHeight - 90
  }

  var touched = null
  if (TELA === 'edicao') {
    text.addEventListener('focusin', function (event) {
      if (event.target.matches('[data-trecho]')) touched = event.target.closest('[data-posicao]')
    })
  }

  function anchor() {
    if (touched && visible(touched)) return touched
    if (current && time() > 0 && visible(current)) return current
    var line = window.innerHeight * 0.25
    var list = anchors()
    for (var i = 0; i < list.length; i++) {
      if (list[i].getBoundingClientRect().bottom > line) return list[i]
    }
    return list[list.length - 1]
  }

  function snapshot() {
    var node = anchor()
    return {
      t: Math.round(time() * 10) / 10,
      trecho: node ? Number(node.dataset.posicao) : 0,
      y: node ? Math.round(node.getBoundingClientRect().top) : 0,
      em: Date.now(),
    }
  }

  function remember() {
    var state = snapshot()
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state))
    } catch (e) {}
    lastWrite = state.em
    return state
  }

  function valid(state) {
    if (!state) return null
    var t = Number(state.t)
    var trecho = Number(state.trecho)
    var y = Number(state.y)
    if (!Number.isFinite(t) || !Number.isInteger(trecho) || t < 0 || t > DURATION) return null
    return { t: t, trecho: trecho, y: Number.isFinite(y) ? y : null, em: Number(state.em) || 0 }
  }

  function fromHash() {
    if (!location.hash) return null
    var params = new URLSearchParams(location.hash.slice(1))
    if (!params.has('trecho')) return null
    return valid({ t: params.get('t'), trecho: params.get('trecho'), y: params.get('y') })
  }

  function stored() {
    try {
      return valid(JSON.parse(sessionStorage.getItem(KEY)))
    } catch (e) {
      return null
    }
  }

  function apply(state) {
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    var list = anchors()
    var node = null
    list.forEach(function (one) {
      if (Number(one.dataset.posicao) <= state.trecho) node = one
    })
    node = node || list[0]
    if (!node) return
    var y = state.y === null ? window.innerHeight * 0.25 : Math.min(Math.max(state.y, 120), window.innerHeight * 0.5)
    function place() {
      window.scrollTo(0, node.getBoundingClientRect().top + window.scrollY - y)
    }
    place()
    if (document.fonts) document.fonts.ready.then(place)
    if (state.t > 0) setTime(state.t)
    node.classList.remove('retomado')
    void node.offsetWidth
    node.classList.add('retomado')
    setTimeout(function () {
      node.classList.remove('retomado')
    }, 4500)
    if (roving) {
      activate(node, false)
      node.focus({ preventScroll: true })
    } else {
      var focusable = node.querySelector('[data-ouvir]') || node
      if (focusable.focus) focusable.focus({ preventScroll: true })
    }
    status.textContent = state.t > 0 ? 'Você estava aqui. Áudio parado em ' + clock(state.t) + '.' : 'Você estava aqui.'
    lastWrite = Date.now()
  }

  /* Os links para a outra tela da mesma mensagem levam o contexto no endereço. */
  var counterpart = TELA === 'leitura' ? EDITOR : READING
  Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (link) {
    if (link.hasAttribute('data-sem-contexto')) return
    if (link.getAttribute('href').split('#')[0] !== counterpart) return
    function carry(event) {
      if (TELA === 'edicao') flush()
      var state = remember()
      link.hash = 't=' + state.t + '&trecho=' + state.trecho + '&y=' + state.y
    }
    link.addEventListener('click', carry)
    link.addEventListener('auxclick', carry)
  })

  var scrollTimer = null
  window.addEventListener('scroll', function () {
    clearTimeout(scrollTimer)
    scrollTimer = setTimeout(remember, 300)
  }, { passive: true })
  audio.addEventListener('pause', remember)
  audio.addEventListener('seeked', remember)
  window.addEventListener('pagehide', function () {
    if (TELA === 'edicao') flush()
    remember()
  })

  var navigation = performance.getEntriesByType && performance.getEntriesByType('navigation')[0]
  var arrived = fromHash()
  if (arrived) {
    history.replaceState(null, '', location.pathname + location.search)
    apply(arrived)
  } else if (navigation && (navigation.type === 'reload' || navigation.type === 'back_forward')) {
    var kept = stored()
    if (kept) apply(kept)
  }
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return
    var kept = stored()
    if (kept && kept.em > lastWrite) apply(kept)
  })

  /* ---------- caixa de demonstração ---------- */

  var contextView = el('p', { class: 'estado-contexto' })
  function refreshContext() {
    var raw = null
    try {
      raw = sessionStorage.getItem(KEY)
    } catch (e) {}
    contextView.textContent = 'Guardado nesta aba (' + MSG + '): ' + (raw || 'nada')
  }
  setInterval(refreshContext, 1000)
  refreshContext()

  var goto = el('button', { class: 'botao botao-discreto botao-pequeno', type: 'button', text: 'Tocar a partir de 14:07' })
  goto.addEventListener('click', function () {
    var target = targets.filter(function (n) { return startOf(n) <= 847.05 }).pop()
    if (target) target.scrollIntoView({ block: 'center' })
    seek(MSG === 'longa' ? 847 : 30, true)
  })
  var clear = el('button', { class: 'botao botao-discreto botao-pequeno', type: 'button', text: 'Esquecer contexto e correções' })
  clear.addEventListener('click', function () {
    sessionStorage.removeItem(KEY)
    sessionStorage.removeItem(EDITS_KEY)
    location.href = location.pathname
  })
  var demoItems = [
    el('strong', { text: 'Demonstração' }),
    el('p', { text: ALT_NAMES[ALT] + ' · ' + (TELA === 'leitura' ? 'leitura' : 'edição') }),
    goto,
    el('a', { href: counterpart, 'data-sem-contexto': true, text: TELA === 'leitura' ? 'Abrir a edição direto (sem contexto)' : 'Abrir a leitura direto (sem contexto)' }),
    clear,
    el('a', { href: 'index.html', text: 'Todas as alternativas' }),
    contextView,
  ]
  if (ALT === 'd' && TELA === 'edicao') {
    var gap = el('select', {}, [
      el('option', { value: '0', text: 'sem pausa' }),
      el('option', { value: '0.8', selected: true, text: '0,8 s' }),
      el('option', { value: '1.5', text: '1,5 s' }),
    ])
    gap.addEventListener('change', function () {
      repeatGap = Number(gap.value)
    })
    var margin = el('select', {}, [
      el('option', { value: '0', text: 'nenhuma' }),
      el('option', { value: '0.25', selected: true, text: '0,25 s' }),
      el('option', { value: '0.5', text: '0,5 s' }),
    ])
    margin.addEventListener('change', function () {
      repeatMargin = Number(margin.value)
    })
    demoItems.splice(3, 0, el('label', {}, ['Pausa entre repetições ', gap]), el('label', {}, ['Folga antes e depois ', margin]))
  }
  var demo = el('div', { class: 'demo' }, demoItems)
  demo.querySelector('strong').addEventListener('click', function () {
    demo.classList.toggle('fechada')
  })
  body.appendChild(demo)
  if (matchMedia('(max-width: 40rem)').matches) document.querySelector('.demo').classList.add('fechada')
})()
