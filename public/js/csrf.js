/*
  postJson(url, body): POST com corpo JSON e o token CSRF no cabeçalho
  X-CSRF-TOKEN, lido da <meta name="csrf-token"> do layout. Todo pedido por
  fetch que muda estado passa por aqui (C6 em docs/threat-model.md).
  A página que usa inclui <script src="/js/csrf.js" defer></script>.
*/
;(function () {
  function token() {
    var meta = document.querySelector('meta[name="csrf-token"]')
    return meta ? meta.content : ''
  }

  window.postJson = function (url, body) {
    return fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        'Accept': 'application/json',
        'Content-Type': 'application/json',
        'X-CSRF-TOKEN': token(),
      },
      body: JSON.stringify(body === undefined ? {} : body),
    })
  }
})()
