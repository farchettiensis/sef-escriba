/*
  Retomada entre leitura e edição da mesma mensagem (#72).

  O texto ([data-texto]) diz a mensagem (data-mensagem) e a tela (data-tela,
  "leitura" ou "edicao"). O contexto é o ponto do áudio (t, em segundos), o
  trecho visível (a posição do segmento) e a altura dele na tela (y):
  - Um link para a outra tela da mesma mensagem (/mensagens/:id <->
    /mensagens/:id/revisao), esteja onde estiver na página, leva o contexto no
    fragmento (#t=…&trecho=…&y=…). O destino o aplica e limpa o endereço.
  - A aba guarda uma cópia por mensagem (sessionStorage), usada só ao
    recarregar ou ao voltar e avançar pelo navegador.
  Abrir a página por outro caminho (acervo, link colado, outra mensagem)
  começa do início. Nada sai do navegador; guarda-se só números, nunca texto.
  O áudio chega parado no ponto: o navegador não deixa tocar sem um gesto, e
  quem abre o editor quer achar o trecho, não continuar ouvindo.
*/
;(function () {
  var text = document.querySelector('[data-texto][data-mensagem]')
  if (!text) return

  var id = text.dataset.mensagem
  var reading = text.dataset.tela === 'leitura'
  var KEY = 'escriba:escuta:' + id
  var counterpart = reading ? '/mensagens/' + id + '/revisao' : '/mensagens/' + id
  var status = document.querySelector('[data-retomada]')
  var lastWrite = 0

  function player() {
    return window.EscribaPlayer || null
  }

  function clock(seconds) {
    seconds = Math.max(0, Math.floor(seconds || 0))
    var h = Math.floor(seconds / 3600)
    var m = Math.floor((seconds % 3600) / 60)
    var s = String(seconds % 60).padStart(2, '0')
    return h ? h + ':' + String(m).padStart(2, '0') + ':' + s : m + ':' + s
  }

  function anchors() {
    return Array.prototype.slice.call(
      text.querySelectorAll(reading ? '.trecho[data-posicao]' : '.segmento[data-posicao]')
    )
  }

  function visible(element) {
    var box = element.getBoundingClientRect()
    return box.bottom > 0 && box.top < window.innerHeight - 90
  }

  /* Na edição, a última linha em que se escreveu ou pôs o cursor. */
  var touched = null
  if (!reading) {
    text.addEventListener('focusin', function (event) {
      if (event.target.matches && event.target.matches('[data-trecho]')) touched = event.target.closest('[data-posicao]')
    })
  }

  /*
    A passagem: na edição, a linha que se corrigia, se está na tela; depois, o
    trecho do ponto do áudio (tocando ou parado), se está na tela; senão, o
    primeiro trecho que passa de um quarto da tela.
  */
  function anchor() {
    if (touched && visible(touched)) return touched
    var audio = player()
    var heard = audio && audio.time() > 0 && audio.current()
    if (heard && visible(heard)) return heard
    var line = window.innerHeight * 0.25
    var list = anchors()
    for (var i = 0; i < list.length; i++) {
      if (list[i].getBoundingClientRect().bottom > line) return list[i]
    }
    return list[list.length - 1] || null
  }

  function snapshot() {
    var element = anchor()
    var audio = player()
    return {
      t: audio ? Math.round(audio.time() * 10) / 10 : 0,
      trecho: element ? Number(element.dataset.posicao) : 0,
      y: element ? Math.round(element.getBoundingClientRect().top) : null,
      em: Date.now(),
    }
  }

  function remember() {
    var state = snapshot()
    try {
      sessionStorage.setItem(KEY, JSON.stringify(state))
    } catch (error) {}
    lastWrite = state.em
    return state
  }

  /* Só números dentro dos limites; o resto é ignorado. */
  function valid(state) {
    if (!state || typeof state !== 'object') return null
    var t = Number(state.t)
    var position = Number(state.trecho)
    var y = state.y === null || state.y === undefined || state.y === '' ? NaN : Number(state.y)
    if (!Number.isFinite(t) || t < 0 || t > 24 * 3600) return null
    if (!Number.isInteger(position) || position < 0) return null
    return { t: t, trecho: position, y: Number.isFinite(y) ? y : null, em: Number(state.em) || 0 }
  }

  function fromHash() {
    if (location.hash.length < 2) return null
    var params = new URLSearchParams(location.hash.slice(1))
    if (!params.has('trecho')) return null
    return valid({ t: params.get('t'), trecho: params.get('trecho'), y: params.get('y') })
  }

  function stored() {
    try {
      return valid(JSON.parse(sessionStorage.getItem(KEY)))
    } catch (error) {
      return null
    }
  }

  function apply(state) {
    /* O trecho, ou o último antes dele (um trecho esvaziado não aparece na leitura). */
    var list = anchors()
    var element = null
    for (var i = 0; i < list.length; i++) {
      if (Number(list[i].dataset.posicao) <= state.trecho) element = list[i]
      else break
    }
    element = element || list[0]
    if (!element) return
    if ('scrollRestoration' in history) history.scrollRestoration = 'manual'
    var y = state.y === null ? window.innerHeight * 0.25 : Math.min(Math.max(state.y, 120), window.innerHeight * 0.5)
    function place() {
      window.scrollTo(0, element.getBoundingClientRect().top + window.scrollY - y)
    }
    place()
    /* As fontes podem chegar depois e mudar a altura do texto. */
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(place)

    var audio = player()
    if (audio && state.t > 0) audio.setTime(state.t)

    element.classList.remove('retomado')
    void element.offsetWidth
    element.classList.add('retomado')
    setTimeout(function () {
      element.classList.remove('retomado')
    }, 4500)

    /* O foco fica no trecho: na leitura, o próprio; na edição, o botão de ouvir da linha (sem abrir teclado no celular). */
    if (reading) {
      if (audio) audio.activate(element)
      if (element.tabIndex >= 0) element.focus({ preventScroll: true })
    } else {
      var button = element.querySelector('[data-ouvir]')
      if (button) button.focus({ preventScroll: true })
    }
    if (status) {
      status.textContent =
        audio && state.t > 0 ? 'Você estava aqui. Áudio parado em ' + clock(state.t) + '.' : 'Você estava aqui.'
    }
    lastWrite = Date.now()
  }

  /* Links para a outra tela desta mensagem levam o contexto, onde quer que estejam. */
  function carryOn(link) {
    var state = remember()
    link.hash = 't=' + state.t + '&trecho=' + state.trecho + (state.y === null ? '' : '&y=' + state.y)
  }
  /* revisao.js chama de novo depois de gravar, com o contexto daquele momento. */
  window.EscribaContinuidade = { carry: carryOn }
  Array.prototype.forEach.call(document.querySelectorAll('a[href]'), function (link) {
    if (link.pathname !== counterpart || link.origin !== location.origin) return
    function carry() {
      carryOn(link)
    }
    link.addEventListener('click', carry)
    link.addEventListener('auxclick', carry)
    link.addEventListener('contextmenu', carry)
  })

  var scrollTimer = null
  window.addEventListener(
    'scroll',
    function () {
      clearTimeout(scrollTimer)
      scrollTimer = setTimeout(remember, 300)
    },
    { passive: true }
  )
  window.addEventListener('pagehide', remember)
  if (player()) player().onPause(remember)

  var navigation = performance.getEntriesByType ? performance.getEntriesByType('navigation')[0] : null
  var arrived = fromHash()
  if (arrived) {
    history.replaceState(history.state, '', location.pathname + location.search)
    apply(arrived)
  } else if (navigation && (navigation.type === 'reload' || navigation.type === 'back_forward')) {
    var kept = stored()
    if (kept) apply(kept)
  }
  /* Voltar pelo navegador com a página guardada inteira (bfcache): vale o que a outra tela gravou depois. */
  window.addEventListener('pageshow', function (event) {
    if (!event.persisted) return
    var kept = stored()
    if (kept && kept.em > lastWrite) apply(kept)
  })
})()
