/*
  JS só para os mock-ups: alternar tema e estados de demonstração.
  Nada aqui vai para o app como está.
*/
(function () {
  const root = document.documentElement
  /* Os mock-ups novos carregam o tema.js publicado; aí o tema é dele. */
  const publishedTheme = !!document.querySelector('script[src$="public/js/tema.js"]')
  const saved = localStorage.getItem('escriba-tema')
  if (saved && !publishedTheme) root.dataset.theme = saved

  function currentTheme() {
    if (root.dataset.theme) return root.dataset.theme
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro'
  }

  function syncThemeButtons() {
    if (publishedTheme) return
    document.querySelectorAll('[data-tema]').forEach((b) => {
      b.textContent = currentTheme() === 'escuro' ? 'Tema claro' : 'Tema escuro'
    })
  }

  document.addEventListener('click', (event) => {
    const demoTitle = event.target.closest('.demo strong')
    if (demoTitle) {
      demoTitle.parentElement.classList.toggle('fechada')
      return
    }

    const themeButton = publishedTheme ? null : event.target.closest('[data-tema]')
    if (themeButton) {
      root.dataset.theme = currentTheme() === 'escuro' ? 'claro' : 'escuro'
      localStorage.setItem('escriba-tema', root.dataset.theme)
      const small = matchMedia('(max-width: 40rem)').matches
  if (small) {
    document.querySelectorAll('.demo').forEach((d) => d.classList.add('fechada'))
    document.querySelectorAll('details.filtros-caixa').forEach((d) => (d.open = false))
  }

  syncThemeButtons()
      return
    }

    /* Estados de demonstração: <button data-estado="x"> mostra [data-quando~="x"] */
    const stateButton = event.target.closest('[data-estado]')
    if (stateButton) {
      setState(stateButton.dataset.estado)
      return
    }

    /* Clique-para-ouvir: marca o segmento e move a cabeça do player */
    const listen = event.target.closest('.ouvir')
    const segment = listen ?? event.target.closest('.segmento p:not([contenteditable])')
    if (segment) {
      document.querySelectorAll('.segmento.tocando').forEach((s) => s.classList.remove('tocando'))
      const row = segment.closest('.segmento')
      row.classList.add('tocando')
      const time = row.querySelector('.tempo')?.textContent ?? ''
      const now = document.querySelector('[data-agora]')
      if (now && time) now.textContent = time.trim()
      const pct = row.dataset.pct
      if (pct) {
        document.querySelectorAll('[data-cabeca]').forEach((h) => (h.style.left = pct + '%'))
        document.querySelectorAll('[data-feito]').forEach((f) => (f.style.width = pct + '%'))
      }
      setPlaying(true)
      return
    }

    const play = event.target.closest('[data-tocar]')
    if (play) {
      setPlaying(play.getAttribute('aria-pressed') !== 'true')
      return
    }

    /* Sugestões: aceitar / rejeitar */
    const decide = event.target.closest('[data-decidir]')
    if (decide) {
      const card = decide.closest('.sugestao')
      card.dataset.decisao = decide.dataset.decidir
      const counter = document.querySelector('[data-pendentes]')
      if (counter) {
        const left = document.querySelectorAll('.sugestao:not([data-decisao])').length
        counter.textContent = left
      }
      return
    }

    /* Abas */
    const tab = event.target.closest('[role="tab"]')
    if (tab) {
      const list = tab.closest('[role="tablist"]')
      list.querySelectorAll('[role="tab"]').forEach((t) => {
        const on = t === tab
        t.setAttribute('aria-selected', String(on))
        document.getElementById(t.getAttribute('aria-controls')).hidden = !on
      })
      return
    }

    const copy = event.target.closest('[data-copiar]')
    if (copy) {
      copy.textContent = 'Link copiado'
      setTimeout(() => (copy.textContent = 'Copiar link'), 1800)
    }
  })

  const toggleTimes = document.querySelector('[data-alternar-tempo]')
  toggleTimes?.addEventListener('change', (e) => {
    document.querySelector('.texto-mensagem').classList.toggle('sem-tempo', !e.target.checked)
  })

  function setPlaying(on) {
    document.querySelectorAll('[data-tocar]').forEach((b) => {
      b.setAttribute('aria-pressed', String(on))
      b.setAttribute('aria-label', on ? 'Pausar' : 'Tocar')
      b.innerHTML = on
        ? '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/></svg>'
        : '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5Z"/></svg>'
    })
  }

  function setState(name) {
    document.querySelectorAll('[data-estado]').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.estado === name))
    })
    document.querySelectorAll('[data-quando]').forEach((el) => {
      el.hidden = !el.dataset.quando.split(' ').includes(name)
    })
  }

  const small = matchMedia('(max-width: 40rem)').matches
  if (small) {
    document.querySelectorAll('.demo').forEach((d) => d.classList.add('fechada'))
    document.querySelectorAll('details.filtros-caixa').forEach((d) => (d.open = false))
  }

  syncThemeButtons()
  /* #estado na URL abre direto naquele estado. */
  const fromHash = decodeURIComponent(location.hash.slice(1))
  const first = document.querySelector('[data-estado]')
  if (fromHash && document.querySelector(`[data-estado="${fromHash}"]`)) setState(fromHash)
  else if (first) setState(first.dataset.estado)
  setPlaying(false)
})()
