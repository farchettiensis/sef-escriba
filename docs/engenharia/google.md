# Google (login)

**Leia antes de** mexer no cliente OAuth, na tela de consentimento ou na lista de usuários de teste.

O Escriba entra **só com Google** ([ADR 0004](../adr/0004-acesso-por-convite-com-google.md)). O cliente OAuth fica num projeto Google Cloud do autor. Quem
pode entrar é decidido pelo Escriba (convite aceito ou admin pré-autorizado); o Google só prova de quem é a conta.

## Roteiro de criação

### 1. Projeto

[console.cloud.google.com](https://console.cloud.google.com), seletor de projetos, **New project**: nome
`sef-escriba`. Sem organização (ou a do autor, se houver).

### 2. Tela de consentimento (Google Auth Platform)

APIs & Services, **OAuth consent screen** (Google Auth Platform):

- **Branding**: nome do app `Escriba`, e-mail de suporte do autor, logo nenhum. Domínios autorizados: nenhum
  enquanto o app estiver em `*.up.railway.app`; depois, `sefpatobranco.com.br`
- **Audience**: tipo **External**, status **Testing**. Em teste, só os e-mails da lista de **Test users** entram
  (até 100), e nenhuma verificação do Google é exigida. Basta para a SEF
- **Data access**: escopos `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. Nenhum escopo
  sensível

**Test users**: cada pessoa convidada precisa estar aqui **e** ter um convite no Escriba. Fluxo: o admin cria o
convite no Escriba e adiciona o e-mail aqui. Sem a lista, o Google mostra "Access blocked" antes de chegar ao
Escriba.

> Publicar o app (status **In production**) dispensa a lista de teste. Com escopos básicos, a publicação não pede
> verificação.

> **Por que o Google mostra o domínio e não "Escriba".** Enquanto a marca (Branding) não é verificada, a tela do
> Google diz "Fazer login no serviço <domínio>". O nome e o logo só aparecem depois da verificação da marca, que
> pede domínio autorizado comprovado no Search Console, página inicial e política de privacidade no mesmo domínio.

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
2. Uma conta que não está na lista de teste: o Google bloqueia
3. Uma conta na lista, sem convite: volta para `/entrar` com "Seu acesso ainda não foi liberado"
4. O admin (pré-autorizado por `node build/ace.js admin <email>`): entra

## Quando o domínio chegar

O domínio é `escriba.sefpatobranco.com.br`, registrado no Registro.br, com o DNS do próprio Registro.br
([deploy.md](./deploy.md)).

1. Feito: redirect `https://escriba.sefpatobranco.com.br/auth/google/callback` e origem
   `https://escriba.sefpatobranco.com.br` no cliente
2. Feito: `APP_URL` no Railway aponta para o domínio, e o cliente só tem o URI do domínio
3. Branding: domínio autorizado `sefpatobranco.com.br`, comprovado no Google Search Console (um registro TXT no
   Registro.br); página inicial e política de privacidade no domínio; **verificar a marca**
4. Audience: **Publish app**
