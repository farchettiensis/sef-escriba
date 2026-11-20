/*
  Player da leitura (#22, C17). Pede a URL do áudio a GET [data-audio] (JSON,
  assinada na hora, vale 1 h) e pede outra quando ela vence ou o áudio dá erro,
  voltando ao mesmo ponto. A URL só vive no <audio>: não vai para o HTML, nem
  para o console. Clicar num trecho toca daquele ponto; na revisão, o botão
  [data-ouvir] do trecho.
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
  var segments = Array.prototype.slice.call(document.querySelectorAll('[data-inicio]'))

  var expiresAt = 0
  var loading = null
  var retried = false
  /* Se a pessoa quer ouvir: um erro de mídia pode pausar o <audio> antes de a URL nova chegar. */
  var wanted = false

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0))
    var h = Math.floor(seconds / 3600)
    var m = Math.floor((seconds % 3600) / 60)
    var s = String(seconds % 60).padStart(2, '0')
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  }

  function say(text) {
    notice.textContent = text
    notice.hidden = !text
  }

  /* Pede uma URL nova e a põe no <audio>, mantendo o ponto e o play. */
  function load() {
    if (loading) return loading
    var position = audio.currentTime
    loading = fetch(root.dataset.audio, {
      headers: { Accept: 'application/json' },
      credentials: 'same-origin',
    })
      .then(function (response) {
        if (!response.ok) throw new Error(String(response.status))
        return response.json()
      })
      .then(function (data) {
        expiresAt = Date.now() + data.validoPor * 1000 - MARGIN_MS
        audio.src = data.url
        audio.playbackRate = Number(speed.value)
        if (position) audio.currentTime = position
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
    fresh().then(function () {
      audio.currentTime = seconds
      if (andPlay) {
        wanted = true
        start()
      }
    })
  }

  function setPlaying(on) {
    play.setAttribute('aria-pressed', String(on))
    play.setAttribute('aria-label', on ? 'Pausar' : 'Tocar')
  }

  function highlight(seconds) {
    var current = null
    for (var i = 0; i < segments.length; i++) {
      if (Number(segments[i].dataset.inicio) / 1000 <= seconds + 0.05) current = segments[i]
      else break
    }
    segments.forEach(function (one) {
      one.classList.toggle('tocando', one === current && !audio.paused)
    })
  }

  audio.addEventListener('play', function () {
    setPlaying(true)
    highlight(audio.currentTime)
  })
  audio.addEventListener('pause', function () {
    setPlaying(false)
    highlight(audio.currentTime)
  })
  audio.addEventListener('loadedmetadata', function () {
    if (Number.isFinite(audio.duration)) total.textContent = clock(audio.duration)
  })
  audio.addEventListener('timeupdate', function () {
    var duration = audio.duration
    var share = duration ? (audio.currentTime / duration) * 100 : 0
    now.textContent = clock(audio.currentTime)
    done.style.width = share + '%'
    head.style.left = share + '%'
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
    if (!audio.duration) return
    var box = track.getBoundingClientRect()
    var share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width))
    seek(share * audio.duration, false)
  })

  segments.forEach(function (segment) {
    /* Na revisão o texto se edita: quem toca o trecho é o botão "Ouvir este trecho". */
    var listen = segment.querySelector('[data-ouvir]')
    if (listen) {
      listen.addEventListener('click', function () {
        seek(Number(segment.dataset.inicio) / 1000, true)
      })
      return
    }
    var text = segment.querySelector('p')
    text.tabIndex = 0
    text.setAttribute('role', 'button')
    function start() {
      seek(Number(segment.dataset.inicio) / 1000, true)
    }
    text.addEventListener('click', start)
    text.addEventListener('keydown', function (event) {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        start()
      }
    })
  })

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
