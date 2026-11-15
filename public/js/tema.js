/*
  Tema claro/escuro. Carregado no <head> (sem defer) para aplicar o tema
  salvo antes da primeira pintura; o botão é ligado quando o DOM existe.
*/
;(function () {
  var root = document.documentElement
  var saved = null
  try {
    saved = localStorage.getItem('escriba-tema')
  } catch (e) {}
  if (saved === 'claro' || saved === 'escuro') root.dataset.theme = saved

  function current() {
    if (root.dataset.theme) return root.dataset.theme
    return matchMedia('(prefers-color-scheme: dark)').matches ? 'escuro' : 'claro'
  }

  function label() {
    document.querySelectorAll('[data-tema]').forEach(function (b) {
      b.textContent = current() === 'escuro' ? 'Tema claro' : 'Tema escuro'
    })
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest('[data-tema]')
    if (!button) return
    root.dataset.theme = current() === 'escuro' ? 'claro' : 'escuro'
    try {
      localStorage.setItem('escriba-tema', root.dataset.theme)
    } catch (e) {}
    label()
  })

  document.addEventListener('DOMContentLoaded', label)
})()
