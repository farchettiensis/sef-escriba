/*
  Player da leitura e da revisão (#22, #68; C17). Pede a URL do áudio a GET
  [data-audio] (JSON, assinada na hora, vale 1 h) e pede outra quando ela vence
  ou o áudio dá erro, voltando ao mesmo ponto. A URL só vive no <audio>: não vai
  para o HTML, nem para o console.

  Escuta por trecho:
  - Leitura: cada .trecho do texto é o alvo. Apontar ou focar mostra "Ouvir a
    partir de 14:07"; clique, toque, Enter ou Espaço ouvem (ou pausam o trecho
    que já toca). O texto é uma parada de Tab só: ← → passam de trecho em
    trecho, ↑ ↓ de parágrafo em parágrafo, Home e End vão às pontas.
  - Revisão: o texto se edita; quem ouve é o botão [data-ouvir] de cada linha.

  Um ponto pedido antes de o navegador ter os metadados (o iOS só os carrega no
  play) fica guardado e é aplicado quando eles chegam. window.EscribaPlayer
  expõe o tempo e o trecho atual para a retomada (public/js/continuidade.js).
  Só textContent e propriedades: nada de innerHTML com dado (C20).
*/
;(function () {
  var root = document.querySelector('[data-player]')
  if (!root) return

  /* Pede outra URL um pouco antes de a de 1 h vencer. */
  var MARGIN_MS = 5 * 60 * 1000

  var audio = new Audio()
  audio.preload = 'metadata'
  var play = root.querySelector('[data-tocar]')
  var now = root.querySelector('[data-agora]')
  var total = root.querySelector('[data-total]')
  var track = root.querySelector('[data-trilha]')
  var done = root.querySelector('[data-feito]')
  var head = root.querySelector('[data-cabeca]')
  var speed = root.querySelector('[data-velocidade]')
  var notice = root.querySelector('[data-player-aviso]')
  var text = document.querySelector('[data-texto]')
  var segments = Array.prototype.slice.call(document.querySelectorAll('[data-texto] [data-inicio]'))
  /* Duração do servidor, para a trilha antes dos metadados. */
  var knownDuration = Number(root.dataset.duracao) / 1000 || 0

  var expiresAt = 0
  var loading = null
  var retried = false
  /* Se a pessoa quer ouvir: um erro de mídia pode pausar o <audio> antes de a URL nova chegar. */
  var wanted = false
  /* Ponto pedido antes dos metadados. */
  var pending = null
  var current = null

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0))
    var h = Math.floor(seconds / 3600)
    var m = Math.floor((seconds % 3600) / 60)
    var s = String(seconds % 60).padStart(2, '0')
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  }

  function say(message) {
    notice.textContent = message
    notice.hidden = !message
  }

  function duration() {
    return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : knownDuration
  }

  function time() {
    return pending !== null ? pending : audio.currentTime
  }

  function paint(seconds) {
    var length = duration()
    var share = length ? Math.min(100, (seconds / length) * 100) : 0
    now.textContent = clock(seconds)
    done.style.width = share + '%'
    head.style.left = share + '%'
  }

  /* Põe o áudio num ponto, sem tocar. Sem metadados, guarda para depois. */
  function setTime(seconds) {
    var length = duration()
    seconds = Math.max(0, length ? Math.min(seconds, length) : seconds)
    if (audio.readyState >= 1) {
      audio.currentTime = seconds
      pending = null
    } else {
      pending = seconds
    }
    paint(seconds)
    highlight(seconds)
  }

  /* Pede uma URL nova e a põe no <audio>, mantendo o ponto e o play. */
  function load() {
    if (loading) return loading
    loading = fetch(root.dataset.audio, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(function (response) {
        if (!response.ok) throw new Error(String(response.status))
        return response.json()
      })
      .then(function (data) {
        var position = time()
        expiresAt = Date.now() + data.validoPor * 1000 - MARGIN_MS
        audio.src = data.url
        audio.playbackRate = Number(speed.value)
        if (position) setTime(position)
        play.disabled = false
        say('')
        if (wanted) start()
      })
      .catch(function () {
        say('Não foi possível carregar o áudio. Recarregue a página.')
      })
      .finally(function () {
        loading = null
      })
    return loading
  }

  /* O navegador pode recusar o play (sem gesto da pessoa): volta ao botão de tocar, sem aviso de erro. */
  function start() {
    var playing = audio.play()
    if (playing) {
      playing.catch(function () {
        wanted = false
        setPlaying(false)
      })
    }
  }

  function fresh() {
    return Date.now() < expiresAt ? Promise.resolve() : load()
  }

  function seek(seconds, andPlay) {
    if (andPlay) wanted = true
    fresh().then(function () {
      setTime(seconds)
      if (andPlay) start()
    })
  }

  function setPlaying(on) {
    play.setAttribute('aria-pressed', String(on))
    play.setAttribute('aria-label', on ? 'Pausar' : 'Tocar')
  }

  function startOf(segment) {
    return Number(segment.dataset.inicio) / 1000
  }

  function highlight(seconds) {
    var found = null
    for (var i = 0; i < segments.length; i++) {
      if (startOf(segments[i]) <= seconds + 0.05) found = segments[i]
      else break
    }
    current = found
    segments.forEach(function (one) {
      one.classList.toggle('tocando', one === found && !audio.paused)
    })
    /* Quem chega ao texto pelo Tab cai no trecho que está tocando. */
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
  audio.addEventListener('loadedmetadata', function () {
    if (Number.isFinite(audio.duration)) total.textContent = clock(audio.duration)
    if (pending !== null) {
      audio.currentTime = pending
      pending = null
    }
  })
  audio.addEventListener('timeupdate', function () {
    if (pending !== null) return
    paint(audio.currentTime)
    highlight(audio.currentTime)
  })
  audio.addEventListener('ended', function () {
    wanted = false
  })
  /* A URL nova tocou: a próxima que vencer também merece uma troca. */
  audio.addEventListener('loadeddata', function () {
    retried = false
  })
  /* URL vencida (403 do S3) ou rede: uma URL nova, uma vez. */
  audio.addEventListener('error', function () {
    /* Sem fonte (o pageshow abaixo a tira para recarregar): não é falha. */
    if (!audio.getAttribute('src')) return
    if (retried) return say('Não foi possível tocar o áudio. Recarregue a página.')
    retried = true
    expiresAt = 0
    load()
  })

  play.addEventListener('click', function () {
    if (!audio.paused) {
      wanted = false
      return audio.pause()
    }
    wanted = true
    fresh().then(start)
  })

  speed.addEventListener('change', function () {
    audio.playbackRate = Number(speed.value)
  })

  track.addEventListener('click', function (event) {
    var length = duration()
    if (!length) return
    var box = track.getBoundingClientRect()
    var share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    seek(share * length, false)
  })

  /* ---------- Revisão: o botão "Ouvir a partir de" de cada linha ---------- */

  segments.forEach(function (segment) {
    var listen = segment.querySelector('[data-ouvir]')
    if (!listen) return
    listen.addEventListener('click', function () {
      seek(startOf(segment), true)
    })
  })

  /* ---------- Leitura: o próprio trecho é o alvo ---------- */

  var spans = segments.filter(function (one) {
    return one.classList.contains('trecho')
  })
  var roving = spans.length > 0
  var active = null
  var hint = document.querySelector('[data-dica-ouvir]')
  var hintLabel = hint && hint.querySelector('[data-dica-texto]')

  function activate(span, focus) {
    if (active && active !== span) active.tabIndex = -1
    active = span
    span.tabIndex = 0
    if (focus) {
      span.focus({ preventScroll: true })
      span.scrollIntoView({ block: 'nearest' })
    }
  }

  function showHint(span) {
    if (!hint) return
    var line = span.getClientRects()[0]
    if (!line) return
    var box = text.getBoundingClientRect()
    hintLabel.textContent = 'Ouvir a partir de ' + clock(startOf(span))
    hint.hidden = false
    var left = Math.min(line.left - box.left, box.width - hint.offsetWidth)
    hint.style.left = Math.max(0, left) + 'px'
    hint.style.top = line.top - box.top - 4 + 'px'
  }

  function hideHint() {
    if (!hint) return
    var focused = document.activeElement
    if (!touching && focused && focused.classList && focused.classList.contains('trecho') && text.contains(focused)) {
      showHint(focused)
    } else {
      hint.hidden = true
    }
  }

  /* Ouvir a partir do trecho; no trecho que já toca, pausar. */
  function toggle(span) {
    if (span === current && !audio.paused) {
      wanted = false
      audio.pause()
    } else {
      seek(startOf(span), true)
    }
  }

  /* Quem arrasta para selecionar texto não quer ouvir. */
  function selecting() {
    var selection = window.getSelection()
    return !!selection && !selection.isCollapsed && selection.toString().trim() !== ''
  }

  /* No toque, a dica atrapalha: aparece só com mouse ou teclado. Sem mouse, começa como toque (a retomada foca o trecho). */
  var touching = !!(window.matchMedia && window.matchMedia('(hover: none)').matches)
  if (roving) {
    text.addEventListener('pointerdown', function (event) {
      touching = event.pointerType !== 'mouse'
    })
    document.addEventListener('keydown', function () {
      touching = false
    })
    text.classList.add('com-escuta')
    var starts = Array.prototype.map.call(text.querySelectorAll('.paragrafo'), function (paragraph) {
      return paragraph.querySelector('.trecho')
    })
    spans.forEach(function (span, index) {
      span.tabIndex = -1
      span.setAttribute('role', 'button')
      if (hint) span.setAttribute('aria-describedby', hint.id)
      span.addEventListener('click', function () {
        if (selecting()) return
        activate(span, false)
        toggle(span)
      })
      span.addEventListener('keydown', function (event) {
        var first = span.closest('.paragrafo').querySelector('.trecho')
        var paragraph = starts.indexOf(first)
        var to = null
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          return toggle(span)
        }
        /* Com modificador, a tecla é do navegador (Alt+← volta) ou da seleção (Shift). */
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
        if (event.key === 'ArrowRight') to = spans[index + 1]
        else if (event.key === 'ArrowLeft') to = spans[index - 1]
        else if (event.key === 'ArrowDown') to = starts[paragraph + 1]
        else if (event.key === 'ArrowUp') to = span === first ? starts[paragraph - 1] : first
        else if (event.key === 'Home') to = spans[0]
        else if (event.key === 'End') to = spans[spans.length - 1]
        else return
        event.preventDefault()
        if (to) activate(to, true)
      })
      span.addEventListener('focus', function () {
        if (active !== span) activate(span, false)
        if (touching) hideHint()
        else showHint(span)
      })
      span.addEventListener('blur', hideHint)
      span.addEventListener('pointerenter', function (event) {
        if (event.pointerType === 'mouse') showHint(span)
      })
      span.addEventListener('pointerleave', hideHint)
    })
    activate(spans[0], false)
  }

  /*
    Voltando pelo navegador com a página guardada (bfcache), o Chrome descarta
    o áudio e o põe em 0 logo depois do pageshow. Recarrega a fonte, parada, a
    partir do ponto em que estava (ou do que a retomada pedir depois).
  */
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return
    var at = time()
    wanted = false
    audio.pause()
    audio.removeAttribute('src')
    audio.load()
    setPlaying(false)
    pending = at
    paint(at)
    expiresAt = 0
    load()
  })

  window.EscribaPlayer = {
    time: time,
    setTime: setTime,
    paused: function () {
      return audio.paused
    },
    /* O trecho do ponto atual do áudio (o que toca, ou onde parou). */
    current: function () {
      return current
    },
    /* Leitura: deixa o Tab chegar a este trecho. */
    activate: function (span) {
      if (roving && spans.indexOf(span) !== -1) activate(span, false)
    },
    onPause: function (listener) {
      audio.addEventListener('pause', listener)
      audio.addEventListener('seeked', listener)
    },
  }

  paint(0)
  load()
})()

/* "Mostrar marcação de tempo" vale também sem áudio. */
;(function () {
  var toggle = document.querySelector('[data-alternar-tempo]')
  var text = document.querySelector('[data-texto]')
  if (!toggle || !text) return
  toggle.addEventListener('change', function () {
    text.classList.toggle('sem-tempo', !toggle.checked)
  })
})()
