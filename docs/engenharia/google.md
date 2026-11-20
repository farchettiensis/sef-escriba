# Google (login)

**Leia antes de** mexer no cliente OAuth, na tela de consentimento ou na marca (Branding).

O Escriba entra **só com Google** ([ADR 0004](../adr/0004-acesso-por-convite-com-google.md)). O cliente OAuth fica num projeto Google Cloud do autor. Quem
pode entrar é decidido pelo Escriba (convite aceito ou admin pré-autorizado); o Google só prova de quem é a conta.

## Roteiro de criação

### 1. Projeto

[console.cloud.google.com](https://console.cloud.google.com), seletor de projetos, **New project**: nome
`sef-escriba`. Sem organização (ou a do autor, se houver).

### 2. Tela de consentimento (Google Auth Platform)

APIs & Services, **OAuth consent screen** (Google Auth Platform):

- **Branding**: nome do app `Escriba`, e-mail de suporte do autor, logo nenhum. Página inicial
  `https://escriba.sefpatobranco.com.br/sobre`, política de privacidade `https://escriba.sefpatobranco.com.br/privacidade`,
  termos de serviço nenhum. Domínio autorizado só `sefpatobranco.com.br`. Marca verificada (ver
  [Marca verificada](#marca-verificada))
- **Audience**: tipo **External**, status **In production** desde 19/11/2026. Qualquer conta Google chega ao
  callback; quem entra continua sendo decidido pelo convite do Escriba
- **Data access**: escopos `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Nenhum escopo
  sensível

**Test users**: não valem mais com o app publicado. A lista ficou com um e-mail; só voltaria a importar se o app
voltasse para **Testing**, e aí cada pessoa convidada precisaria estar nela **e** ter convite no Escriba.

> Com escopos básicos, sem logo e com até 10 domínios, publicar o app não pede a verificação do app pelo Google. A
> verificação da **marca** é outra coisa, e só existe com o app publicado: em **Testing** o Google diz que a
> verificação "não é necessária" e a tela de login mostra o domínio no lugar do nome.

### 3. Cliente OAuth

Google Auth Platform, **Clients**, **Create client**: tipo **Web application**, nome `escriba-web`.

- **Authorized redirect URIs**: só `https://escriba.sefpatobranco.com.br/auth/google/callback`
- **Authorized JavaScript origins**: `https://escriba.sefpatobranco.com.br`

Copie o **Client ID** e o **Client secret** para o gerenciador de senhas e para as variáveis do `web` no Railway
(`GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`).

**Desenvolvimento local** usa um cliente à parte, `escriba-dev`, no mesmo projeto, com o redirect
`http://localhost:3333/auth/google/callback`, e o ID e o segredo dele no `.env`. Assim o cliente de produção não
aceita `localhost`, e o segredo que fica no computador não serve para produção. Crie quando precisar entrar com
Google no app local; os testes não precisam.

O redirect que o app usa é `${APP_URL}/auth/google/callback` (`config/ally.ts`): **o `APP_URL` do Railway precisa
ser exatamente a origem cadastrada aqui**, senão o Google responde `redirect_uri_mismatch`.

### 4. Conferir

1. Abrir `https://<app>/entrar`, **Entrar com Google**
2. A tela do Google mostra o nome **Escriba** (não o domínio) e liga a política de privacidade
3. Uma conta sem convite: volta para `/entrar` com "Seu acesso ainda não foi liberado"
4. O admin (pré-autorizado por `node build/ace.js admin <email>`): entra

## Marca verificada

Feito em 19/11/2026 (#7). A tela do Google mostra "Escriba" no lugar do domínio.

- **Domínio comprovado** no [Google Search Console](https://search.google.com/search-console), propriedade do tipo
  **Domínio** `sefpatobranco.com.br` (cobre todos os subdomínios), pela conta do autor que é dona do projeto
  `sef-escriba`. A prova é o TXT `google-site-verification` na raiz ([dns.md](./dns.md)): **apagar o registro
  desfaz a verificação**. O Google exige que quem comprova o domínio seja Owner ou Editor do projeto
- **Página inicial é `/sobre`**, não `/` nem `/entrar`: o Google recusa página inicial que seja só login, e `/`
  leva ao login. `/sobre` é pública, descreve o app e liga a política de privacidade. Mudar o texto dela pede
  cuidado: precisa continuar dizendo o que o Escriba faz e para quem
- **Todo domínio autorizado precisa estar comprovado.** O antigo `*.up.railway.app` saiu da lista: não há como
  comprová-lo
- **Mudar a marca** (nome, logo, página inicial, política) pede nova verificação. A primeira avaliação leva minutos;
  o resultado aprovado vale 7 dias, e só aparece para as pessoas depois de **Publish branding**. Durante a
  verificação, o Branding não pode ser editado
- **Logo**: nenhum. Se um dia entrar, quadrado de 120×120 px, até 1 MB, e passa por nova verificação

Requisitos do Google: [Brand verification requirements](https://support.google.com/cloud/answer/13464321) e
[Manage app verification](https://support.google.com/cloud/answer/15549049).

## Entrar sem Google no desenvolvimento

O Google recusa entrar num navegador automatizado, e ver uma tela como leitor exigiria um convite aceito. Com
`DEV_LOGIN=true` no `.env`, `/dev/entrar` (ligada também em `/entrar`) lista as pessoas do banco local para entrar
como uma delas, e cria pessoas de teste revisor ou leitor. Admin, só com `node ace admin <email>`. Em produção a
página não existe, e `DEV_LOGIN=true` impede o app de subir
([ADR 0011](../adr/0011-entrada-de-desenvolvimento.md), C33 no [modelo de ameaças](../threat-model.md)).
