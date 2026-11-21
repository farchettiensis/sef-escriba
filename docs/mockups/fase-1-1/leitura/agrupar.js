/*
  Três jeitos de juntar segmentos em parágrafos, para comparar no mock-up (#68).
  "pausaEPontuacao" é o escolhido e espelha app/domain/paragraphs.ts (mesmas constantes).
  Os outros dois ficam só aqui, para a comparação em agrupamento.html.
*/
;(function () {
  var PAUSE_MS = 1500
  var LONG_PAUSE_MS = 3000
  var MIN_WORDS = 20
  var TARGET_WORDS = 90
  var MAX_WORDS = 160
  var HARD_WORDS = 220
  var SENTENCE_END = /[.!?…]["'”’»)\]]*$/u
  var STARTS_LOWERCASE = /^["'“‘«(]*\p{Ll}/u

  function words(text) {
    var t = text.trim()
    return t ? t.split(/\s+/u).length : 0
  }

  function group(segments, breaks) {
    var groups = []
    var current = []
    var count = 0
    var last = null
    segments.forEach(function (segment) {
      if (last && breaks(last, segment, count, current)) {
        groups.push(current)
        current = []
        count = 0
      }
      current.push(segment)
      count += words(segment.texto)
      if (segment.texto.trim() || !last) last = segment
    })
    if (current.length) groups.push(current)
    return groups
  }

  /* Escolhido: fim de frase com pausa, ou parágrafo comprido; sem ponto, só pausa longa ou teto. */
  function pausaEPontuacao(segments) {
    return group(segments, function (prev, next, count) {
      if (count === 0) return false
      if (count >= HARD_WORDS) return true
      var gap = next.inicioMs - prev.fimMs
      var closed = SENTENCE_END.test(prev.texto.trim())
      var continues = STARTS_LOWERCASE.test(next.texto.trim())
      if (closed && !continues) {
        if (gap >= PAUSE_MS && count >= MIN_WORDS) return true
        if (count >= TARGET_WORDS) return true
      }
      if (!continues && gap >= LONG_PAUSE_MS && count >= 2 * MIN_WORDS) return true
      return count >= MAX_WORDS && gap >= PAUSE_MS / 2
    })
  }

  /* Só pausas: qualquer silêncio de 1 s abre parágrafo, com ou sem ponto. */
  function soPausas(segments) {
    return group(segments, function (prev, next) {
      return next.inicioMs - prev.fimMs >= 1000
    })
  }

  /* Janela de tempo: no primeiro fim de frase depois de 45 s de parágrafo. */
  function janela(segments) {
    return group(segments, function (prev, next, count, current) {
      return next.inicioMs - current[0].inicioMs >= 45000 && SENTENCE_END.test(prev.texto.trim())
    })
  }

  window.Agrupar = { pausaEPontuacao: pausaEPontuacao, soPausas: soPausas, janela: janela }
})()
