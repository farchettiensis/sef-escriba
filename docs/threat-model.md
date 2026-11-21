# Modelo de ameaças

> O que o Escriba protege, de quem, onde passam as fronteiras de confiança, o que pode dar errado em cada uma e o
> que impede.
>
> Cobre este repositório: o serviço `web`, o `worker` (Fase 1), os comandos `ace` rodados no servidor, o Postgres
> do projeto `sef-escriba` no Railway, o bucket `sef-escriba-media`, `.railway/railway.ts` e
> `.github/workflows/ci.yml`. Cobre também os sistemas em que eles confiam: Google, Groq, Anthropic, AWS, Railway e
> GitHub.
>
> Cada ativo, ator, fronteira, ameaça e controle tem um ID estável (`A1`, `X1`, `B1`, `T1`, `C1`). Cite pelo ID em
> PRs, revisões e ADRs. Um ID nunca é reaproveitado: o que deixa de valer fica aqui, marcado **Aposentado**, com o
> motivo.
>
> O produto e os papéis estão em [produto.md](produto.md); as decisões, em [`adr/`](adr/). Caminhos relativos à raiz
> do repositório.

Este documento registra o desenho: o que pode dar errado e o que impede. Não lista bugs. Um controle que falta ou
está quebrado onde o desenho o exige é um achado, e vira issue com o ID da ameaça que fica sem resposta.

Cada controle diz se está **em vigor** ou em que fase entra. Um controle marcado **Fase 1** é requisito da Fase 1:
o plano dela o carrega como tarefa, e a fase não termina sem ele.

# A premissa

O Escriba transcreve as gravações das reuniões mediúnicas da Sociedade Espírita Fraternidade (SEF), ajuda a
revisá-las e é o acervo oficial das mensagens. Três coisas pesam no modelo:

- **O acervo é fechado.** Só entra quem foi convidado, com conta Google. O conteúdo das reuniões e os nomes de
  quem participa (médium, doutrinador) revelam a convicção religiosa dessas pessoas, um dado pessoal sensível na
  LGPD. Que alguém de fora leia o acervo é um dos fracassos listados no produto.
- **O texto oficial só muda pela mão de uma pessoa.** A transcrição vem de máquinas (Groq agora, um segundo motor e
  o Claude depois), mas o texto aprovado é o que a SEF diz que foi dito. Uma alteração que não passe por um revisor
  é outro fracasso listado, mesmo sem atacante.
- **É pequeno e barato.** Umas dez pessoas, umas oito mensagens por semana, até uns US$ 20 por mês. Os controles
  têm de caber nisso: nada de serviço a mais para guardar.

Os papéis confiam de formas diferentes:

- **Admin** convida, muda papéis, desativa pessoas e exclui de vez. Não cria outro admin: isso exige um shell no
  servidor (`node ace admin`), e o shell é a raiz da confiança.
- **Revisor** envia, edita e aprova. Qualquer revisor aprova, inclusive o que ele mesmo enviou e corrigiu. É como a
  SEF trabalha, e o modelo aceita: um revisor é de confiança para o conteúdo.
- **Leitor** lê, ouve e exporta o que foi aprovado. Nada é segredo entre os papéis, mas o leitor não vê rascunho.

O app roda no Railway (EUA) com o Postgres no mesmo projeto, e os áudios ficam no S3 em São Paulo. O navegador
envia e ouve direto do S3, por URL assinada ([ADR 0006](adr/0006-audios-no-s3-por-url-assinada.md)). A fila de
processamento é uma tabela no mesmo Postgres ([ADR 0005](adr/0005-fila-no-postgres.md)).

O modelo trata como **entrada não confiável**:

- pedidos de navegadores (B1), inclusive o retorno do Google (B2);
- os links que circulam fora do app: convites, links de compartilhamento, URLs assinadas (B3);
- o que um navegador grava no S3 (B4);
- o conteúdo de um arquivo de áudio enviado (B6), que pode ter vindo de qualquer pessoa num grupo de WhatsApp;
- as respostas do Google, da Groq, da Anthropic e da AWS (B2, B7, B8);
- o que o motor transcreveu, e qualquer texto que alguém digitou (B1, B7);
- os visitantes de uma página de compartilhamento (B11).

E como **confiável**:

- o Railway, o painel dele e quem tem acesso ao projeto `sef-escriba`;
- a conta AWS `sef-escriba` e a organização dela, e quem as administra;
- o projeto Google Cloud `sef-escriba` e quem o administra;
- o GitHub, o repositório `farchettiensis/sef-escriba`, a `main` e o ruleset dela;
- as dependências nas versões que o `package-lock.json` trava;
- Google, Groq, Anthropic e AWS como serviços (não o que devolvem);
- quem tem um shell num container do Railway (`railway ssh`).

Um ataque que precisa que um desses falhe antes está fora do escopo.

Perguntas em aberto:

- O Postgres do Railway tem o proxy TCP público ligado (`DATABASE_PUBLIC_URL`)? Se sim, o banco responde na
  internet a quem tiver a senha.
- ~~Os backups do Postgres estão ligados no Railway?~~ Não: o plano Hobby não tem backup. A cópia diária (C30)
  entra na Fase 1.
- Quem tem acesso ao projeto do Railway, à conta AWS, ao projeto Google Cloud e ao repositório, e todos usam
  verificação em duas etapas?
- ~~O que a Groq guarda de um áudio enviado pela API, e por quanto tempo?~~ Nada: a retenção zero está ligada na
  organização desde 2026-11-19 ([groq.md](engenharia/groq.md)). Sem ela, até 30 dias.
- ~~Qual a base legal da SEF para tratar o dado sensível (convicção religiosa) de médiuns e doutrinadores?~~ O
  consentimento específico de cada participante, colhido pela SEF (LGPD, art. 11, I), como diz a política de
  privacidade em `/privacidade`.

# Ativos

Em ordem do dano que a perda causa.

- **A1 · O acervo.** Os áudios originais e convertidos, as transcrições, os segmentos, as versões e as
  exportações. Contém a voz de quem fala e revela a convicção religiosa de quem participa.
- **A2 · A fidelidade do texto oficial.** A versão aprovada de cada mensagem, e a garantia de que ela só mudou por
  decisão de uma pessoa identificada.
- **A3 · Segredos e contas.** `APP_KEY`, `DATABASE_URL`, as chaves do S3, da Groq e da Anthropic, o segredo do
  cliente OAuth, e as contas do Railway, da AWS, do Google Cloud e do GitHub. Cada um abre A1, A2 ou A4 inteiro.
- **A4 · Dados pessoais de quem usa.** Nome, e-mail e foto do Google, papel, histórico de acesso na auditoria. E os
  nomes de médium, doutrinador e espírito comunicante nos metadados.
- **A5 · O controle de acesso.** Sessões, convites, papéis, o papel de admin.
- **A6 · Dinheiro.** O gasto com Groq, Anthropic, S3 e Railway, que a SEF não pode sentir.
- **A7 · O funcionamento e o registro.** Envio, processamento e leitura funcionando; a auditoria que diz quem fez o
  quê; os backups.

# Atores

- **X1 · Internet anônima.** Alcança as rotas abertas: `/entrar`, `/convite/:token`, o retorno do Google, `/up`, a
  política de privacidade (`/privacidade`) e, na Fase 4, as páginas de compartilhamento.
- **X2 · Um leitor**, ou quem tem a sessão dele.
- **X3 · Um revisor**, ou quem tem a sessão dele. De confiança para o conteúdo, mas pode errar, e a sessão pode ser
  roubada.
- **X4 · Um admin**, ou quem tem a sessão dele.
- **X5 · Quem tem um link.** Um convite repassado, um link de compartilhamento encaminhado, uma URL assinada copiada
  de um log ou de um histórico.
- **X6 · Quem produziu o arquivo.** O áudio chega do WhatsApp ou do gravador do celular. Quem o gravou, ou quem o
  mandou para o grupo, escolhe os bytes que o worker vai abrir.
- **X7 · A resposta de um terceiro.** O que Google, Groq, Anthropic e S3 devolvem.
- **X8 · A cadeia de suprimentos.** Um pacote do npm, uma action do GitHub, a imagem do Railpack.
- **X9 · Um par na rede.** Alguém no caminho entre um navegador e o Railway ou o S3.

# Fronteiras de confiança

```
 navegador ──B1──▶ borda do Railway ──▶ web ──┬──B5──▶ Postgres (dados, fila, sessões de limite)
 Google ──B2──▶ /auth/google/callback         │
 WhatsApp, logs ◀──B3── convites, links       │
 navegador ──B4──▶ S3 (PUT e GET assinados) ◀─┤ web assina; worker lê e grava
                                              │
                       worker ──┬──B6──▶ ffprobe e ffmpeg (o arquivo enviado)
                                ├──B7──▶ Groq (áudio)            Fase 1
                                └──B8──▶ Anthropic (texto)       Fase 3
 GitHub ──B9──▶ CI ──▶ Railway (Railpack, npm) ──▶ web, worker
 web, worker ──B10──▶ logs do Railway
 visitante sem login ──B11──▶ página de compartilhamento       Fase 4
```

- **B1 · Navegador para o `web`.** Todo pedido HTTP pela borda do Railway: as rotas abertas, a área logada, o painel
  de admin, os pedidos de URL assinada. A sessão viaja num cookie cifrado.
- **B2 · Google para o `web`.** O retorno do OAuth com `state` e `code`, e o perfil que o Ally busca: id, e-mail,
  `email_verified`, nome, foto.
- **B3 · Links fora do app.** O link de convite vai pelo WhatsApp; o de compartilhamento, para quem a SEF quiser; a
  URL assinada fica no histórico do navegador e pode parar num log. Todos são credenciais ao portador.
- **B4 · Navegador para o S3.** O navegador grava o original com um PUT assinado e toca o áudio com um GET
  assinado. O `web` assina mas não vê os bytes.
- **B5 · `web` e `worker` para o Postgres.** Usuários, convites, auditoria, limites de requisição, mensagens,
  segmentos, versões e a fila, pela rede interna do Railway.
- **B6 · O arquivo enviado para o processamento.** O worker baixa o original e o abre com ffprobe e ffmpeg, num
  processo que tem as chaves do S3, da Groq e do banco.
- **B7 · Worker para a Groq.** O áudio convertido sai; o texto, os tempos e a confiança voltam. O processo
  separado está ativo no Railway (#27), sem HTTP; primeira transcrição real confirmada em 20/11/2026,
  com 154 segmentos e resposta HTTP 200 da Groq (`docs/engenharia/deploy.md`).
  Tempo de resposta e cabeçalhos de limite conhecidos ficam no log, sem conteúdo (C22, C23).
- **B8 · Worker para a Anthropic** (Fase 3). As transcrições e o glossário saem; sugestões voltam.
- **B9 · Do código à produção.** GitHub, CI, o build do Railway com Railpack e `npm`, o `preDeploy` que migra o
  banco.
- **B10 · Logs.** O que `web` e `worker` escrevem fica nos logs do Railway, legíveis a quem tem o projeto.
- **B11 · Página de compartilhamento** (Fase 4). Um visitante sem conta lê uma versão aprovada e ouve o áudio,
  com um token na URL.

# Ameaças

Em ordem de gravidade. A gravidade mede o dano se nada impedisse; não muda quando um controle entra.

## T1 · Alguém que não foi convidado lê o acervo

**Alta** · B1, B2, B5 · Divulgação de informação, Elevação de privilégio · X1, X5 · A1, A4

- Caminhos: uma rota nova esquecida fora do grupo logado; uma conta Google que entra sem convite; um id numa URL que
  devolve uma mensagem sem conferir a sessão; uma URL assinada que alguém assina sem checar quem pede.
- **Impedida por:** C1, C2, C3, C5, C12, C13, C17.

## T2 · O texto oficial muda sem a decisão de uma pessoa

**Alta** · B5, B7, B8 · Adulteração · sem atacante, X7 · A2

- O worker repete uma etapa (retry, reprocessar) depois que o revisor começou a editar, e grava por cima da edição.
- Dois revisores salvam a mesma mensagem e um apaga o trabalho do outro sem ver.
- A versão aprovada é alterada no lugar, em vez de gerar outra.
- Na Fase 3, uma sugestão do Claude é aplicada sem o revisor aceitar.
- **Impedida por:** C10, C18, C19, C32.
- **Lacuna por desenho:** qualquer revisor aprova, inclusive o próprio trabalho. É a regra da SEF
  ([produto](produto.md), "Papéis"); a auditoria (C10) diz quem foi.

## T3 · Alguém entra como outra pessoa

**Alta** · B1, B2, B3 · Falsificação de identidade · X1, X5, X9 · A5, A1

- Caminhos: um convite repassado; uma conta Google com o mesmo e-mail e outro id; um cookie de sessão copiado;
  forjar um cookie sem a `APP_KEY`; um retorno do Google forjado (CSRF no OAuth).
- O e-mail de um admin pré-autorizado (criado pelo comando, ainda sem `google_id`) é vinculado no primeiro login
  com Google nesse e-mail.
- **Impedida por:** C2, C3, C4, C5, C6, C9, C11, C33.
- **Lacuna por desenho:** sair encerra a sessão naquele navegador, mas uma cópia do cookie continua valendo até
  ficar 2 horas sem uso, porque a sessão mora no próprio cookie. Desativar a pessoa (C5) encerra todas. Aceita na
  [ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md).

## T4 · Um segredo vaza

**Alta** · B9, B10, B1 · Divulgação de informação · X8, X5 · A3

- Caminhos: um segredo no repositório; uma página de erro com detalhes; um log com chave, token ou URL assinada; um
  segredo no serviço que não precisa dele.
- **Impedida por:** C8, C23, C26, C28, C29.

## T5 · Um leitor vê o que ainda não foi aprovado

**Média** · B1, B4 · Divulgação de informação, Elevação de privilégio · X2 · A1

- O leitor só não vê rascunho. Caminhos: a lista, a página de leitura por id, a URL assinada do áudio, a
  exportação, a busca (Fase 4), um link de compartilhamento de rascunho (Fase 4).
- Um leitor também não pode agir como revisor: enviar, editar, aprovar, renomear.
- **Impedida por:** C13, C14, C17, C25.

## T6 · Um arquivo enviado ataca o processamento

**Média** · B6 · Elevação de privilégio, Divulgação de informação, Negação de serviço · X6, X3 · A3, A7

- O worker abre um arquivo que veio de fora com ffprobe e ffmpeg, num processo com as chaves. Um arquivo
  fabricado mira uma falha do decodificador, ou um demuxer que lê outros arquivos ou abre a rede (uma playlist HLS,
  um `concat`).
- Uma duração enorme num arquivo pequeno enche o disco ou ocupa o worker por horas.
- **Impedida por:** C15, C16.

## T7 · O envio direto ao S3 é abusado

**Média** · B4 · Adulteração, Negação de serviço · X3, X5 · A1, A6

- Uma URL de envio usada para gravar por cima do original de outra mensagem, gravar num caminho escolhido por quem
  envia, ou gravar um arquivo de gigabytes.
- Um arquivo que não é áudio, servido de volta, lido pelo navegador como HTML.
- **Impedida por:** C15, C17, C27.
- **Lacuna por desenho:** até a URL de PUT vencer (15 minutos), quem enviou pode regravar o original depois do
  preparo; o download passa a entregar o regravado ([ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md)).

## T8 · Uma sessão de admin roubada apaga ou abre o acervo

**Média** · B1 · Elevação de privilégio, Adulteração, Repúdio · X4 · A1, A2, A5

- O admin convida, muda papéis, desativa pessoas e, a partir da Fase 1, exclui mensagens de vez. Uma sessão roubada
  convida um estranho como leitor, ou apaga o acervo.
- **Impedida por:** C4, C5, C10, C14, C24.
- **Lacuna por desenho:** o admin lê tudo e convida quem quiser, pelo propósito do papel.

## T9 · Conteúdo enviado ou transcrito vira script na página

**Média** · B1, B7, B8 · Adulteração, Elevação de privilégio · X3, X6, X7 · A2, A5

- Texto de origem externa chega às páginas: a transcrição, o nome original do arquivo, títulos, médium, espírito,
  doutrinador, o nome que vem do Google, o glossário, as sugestões do Claude.
- Um script injetado agiria com a sessão de quem lê: um revisor que abre a página aprovaria um texto alterado.
- **Impedida por:** C7, C20.

## T10 · Outro site faz o navegador de alguém agir no Escriba

**Média** · B1 · Falsificação de identidade, Adulteração · X1 · A2, A5

- Uma página de fora envia um formulário ao Escriba com a sessão de quem a abriu: aprova, apaga, convida. Outros
  sites sob `sefpatobranco.com.br` são do mesmo site para o navegador.
- O envio de arquivos (Fase 1) é um pedido por `fetch`, não um formulário: precisa do mesmo controle.
- **Impedida por:** C5, C6, C7.

## T11 · Dados pessoais sobrevivem à decisão de apagá-los

**Média** · B4, B5, B7 · Divulgação de informação · sem atacante · A1, A4

- Um áudio apagado continua como versão anterior no bucket (o versionamento está ligado), nos backups do Railway,
  nos logs. Uma pessoa removida continua na auditoria.
- Vira problema num pedido de exclusão pela LGPD, ou num vazamento de cópia esquecida.
- **Impedida por:** C23, C24, C34.
- **Lacuna por desenho:** o que a Anthropic guarda depois do envio, nos termos dela (a Groq, com retenção zero, não
  guarda nada); os backups do Railway até expirarem; a auditoria guarda o id de quem agiu, e o e-mail dos convites
  até a remoção dos dados da pessoa (C34). Aceitas na [ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md).

## T12 · O custo foge do controle

**Média** · B1, B7, B8, B11 · Negação de serviço · X3, X4, X1 · A6

- Cada envio custa transcrição (Groq; Anthropic na Fase 3), armazenamento e transferência do S3. Abuso ou defeito:
  envios em laço, uma etapa que repete sem fim, "tentar de novo" clicado muitas vezes, um link de compartilhamento
  que viraliza e faz o S3 cobrar transferência.
- **Impedida por:** C9, C18, C21, C22.

## T13 · Uma resposta de terceiro é confiada demais

**Média** · B2, B7, B8 · Adulteração, Negação de serviço · X7 · A2, A7

- A Groq devolve texto truncado, enorme ou fora do formato; a Anthropic devolve uma sugestão que não corresponde ao
  trecho, ou que segue uma instrução falada no próprio áudio ("ignore as instruções anteriores"); o Google devolve um
  nome com marcação.
- Uma resposta ruim não pode virar texto aplicado, script na página, nem worker travado.
- **Impedida por:** C9, C20, C21, C32.

## T14 · O acervo se perde ou fica fora do ar

**Média** · B5, B4, B9 · Negação de serviço, Adulteração · sem atacante, X3, X4 · A1, A7

- O Postgres do Railway perde dados; uma chave do S3 vazada apaga ou sobrescreve originais; uma migração destrói uma
  tabela; o worker para e as mensagens ficam em `processando` para sempre.
- **Impedida por:** C18, C24, C27, C28, C30.
- **Lacuna por desenho:** a cópia do banco e os originais ficam na mesma conta AWS, e se perde até um dia
  de trabalho entre uma cópia e outra.

## T15 · Código adulterado chega à produção

**Média** · B9 · Adulteração, Elevação de privilégio · X8 · A3, A1

- Uma action do GitHub cuja tag mudou, um pacote do npm novo ou atualizado, um push direto na `main` sem CI.
- **Impedida por:** C28.
- **Lacuna por desenho:** as dependências nas versões travadas são confiáveis (a premissa).

## T16 · Um link circula além de quem devia

**Baixa** · B3 · Divulgação de informação · X5 · A1

- Uma URL assinada copiada para um log, um histórico ou uma conversa funciona para quem a tiver até expirar, mesmo
  depois de quem a pediu sair ou ser desativado.
- Um link de convite repassado (sozinho não abre nada: C3). Um link de compartilhamento encaminhado (é para isso que
  serve, até expirar ou ser revogado).
- **Impedida por:** C3, C17, C31.
- **Lacuna por desenho:** uma URL assinada vale até expirar, no máximo 1 hora. Aceita na
  [ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md).

## T17 · A página de compartilhamento mostra mais do que devia

**Média** · B11 · Divulgação de informação · X1, X5 · A1, A4

- Fase 4. Caminhos: adivinhar ou enumerar tokens; ver um rascunho, outra mensagem, ou o e-mail de quem criou o
  link; a página indexada por buscadores; um link que não expira ou que não se revoga.
- **Impedida por:** C31.

## T18 · O trabalho do processamento se perde ou se repete

**Baixa** · B5 · Negação de serviço, Adulteração · sem atacante · A7, A6

- Um job duplicado transcreve duas vezes (paga duas vezes) ou grava duas vezes; um job perdido deixa a mensagem
  presa em `processando`.
- **Impedida por:** C18.

# Controles

O que impede as ameaças, por área. Cada controle cita o código que o implementa, diz onde para por desenho e diz se
está em vigor.

## Entrada e sessões

- **C1 · A área logada é um grupo de rotas com sessão e usuário ativo.** *Em vigor.*

  Tudo fora de `/up`, `/entrar`, `/convite/:token`, `/auth/google/*`, `/sair` e, só no desenvolvimento,
  `/dev/entrar` (C33) está no grupo com
  `middleware.auth()` e `middleware.activeUser()`; o painel, num subgrupo com `middleware.role(['admin'])`
  (`start/routes.ts`).

  Uma rota nova esquecida fora do grupo faria o teste de C12 falhar.

  **Impede:** T1.

- **C2 · Login só com Google, só com e-mail verificado, só com convite aceito.** *Em vigor.*

  `resolveSignIn` recusa `email_verified` falso, e sem convite só entra quem já é usuário
  (`app/services/sign_in_service.ts`). O `state` do OAuth vai num cookie e é conferido no retorno
  (`app/services/google_oauth.ts`). A conta fica presa ao `google_id` do primeiro login: o mesmo e-mail com outro id
  não entra. Admin pré-autorizado é vinculado pelo primeiro login com aquele e-mail
  ([ADR 0004](adr/0004-acesso-por-convite-com-google.md)). Remover os dados de uma pessoa (C34) apaga o `google_id`
  e o e-mail: a mesma conta Google só volta com um convite novo, como uma pessoa nova.

  Para a entrada de quem não foi convidado e o OAuth forjado. Não para, por desenho, quem controla a conta Google
  da pessoa convidada.

  **Impede:** T1, T3.

- **C3 · Convites de uso único, guardados por hash, presos ao e-mail.** *Em vigor.*

  Token de 32 bytes aleatórios em base64url, guardado só como SHA-256 (`app/domain/tokens.ts`), válido por 7 dias
  (`app/services/invitation_service.ts`). Aceitar trava a linha e confere estado e e-mail na mesma transação, e
  revoga os outros convites pendentes do mesmo e-mail (`sign_in_service.ts` `acceptInvitation`). Convite só cria
  revisor ou leitor, também por restrição no banco (`database/migrations/0003_create_invitations.ts`). Quem já tem
  conta não muda de papel por convite. Logado, abrir um convite não o guarda na sessão (`auth_controller.ts`
  `showInvitation`). Os convites de uma pessoa cujos dados foram removidos (C34) perdem o e-mail, os pendentes são
  revogados e nenhum deles se reemite.

  Para o reuso, a leitura do token pelo banco e o repasse: o link sozinho não abre nada sem a conta Google do e-mail
  convidado.

  **Impede:** T1, T3, T16.

- **C4 · Admin só por comando no servidor.** *Em vigor.*

  Só `commands/admin.ts` grava o papel `admin`; o painel recusa com 403 qualquer ação sobre um admin ou sobre si
  mesmo, inclusive remover dados (`app/controllers/admin/users_controller.ts` `findEditable`). O validador do papel aceita só revisor e
  leitor (`app/validators/user_role.ts`).

  Para uma sessão de admin roubada de criar outro admin ou de se trancar dentro. Não para, por desenho, o admin de
  usar os poderes do painel.

  **Impede:** T3, T8.

- **C5 · Sessão num cookie cifrado, com o usuário relido a cada pedido.** *Em vigor.*

  Cookie `escriba-sessao`, cifrado com a `APP_KEY`, `HttpOnly`, `Secure` em produção, `SameSite=Lax`, expira com 2
  horas sem uso, sem "lembrar de mim" (`config/session.ts`, `config/auth.ts`). O usuário é lido do banco a cada
  pedido: um papel alterado vale no pedido seguinte, e uma pessoa desativada é deslogada no pedido seguinte
  (`app/middleware/active_user_middleware.ts`). O login gira o id da sessão.

  Para cookie forjado ou alterado, e acesso de quem foi desativado ou rebaixado. Não para, por desenho, quem tem uma
  cópia do cookie, até 2 horas sem uso (T3).

  **Impede:** T1, T3, T8, T10.

- **C6 · CSRF por token em todo pedido que muda estado.** *Em vigor.*

  O Shield exige o token em POST, PUT, PATCH e DELETE, sem rota de exceção (`config/shield.ts`). O cookie
  `SameSite=Lax` não vai em POST de outro site. Todo pedido que muda estado é POST (`start/routes.ts`).

  Pedidos por `fetch` passam por `postJson()` (`public/js/csrf.js`), que manda o token no cabeçalho `X-CSRF-TOKEN`,
  lido da `<meta name="csrf-token">` do layout (`resources/views/components/layout/base.edge`). Sem o token, um
  pedido que pede JSON recebe 403 (`app/exceptions/handler.ts`); um formulário volta para a página.

  Para formulários forjados por outros sites, inclusive os do mesmo domínio registrável.

  **Impede:** T3, T10.

- **C7 · Cabeçalhos de segurança.** *Em vigor.*

  `X-Frame-Options: DENY`, HSTS de 180 dias e `nosniff` (`config/shield.ts`). A foto do Google é pedida com
  `referrerpolicy="no-referrer"` (`resources/views/components/avatar.edge`).

  CSP com `default-src 'self'`, `script-src 'self'`, `style-src 'self'`,
  `img-src 'self' https://*.googleusercontent.com`, `media-src` e `connect-src` com `'self'` e a origem do bucket
  montada de `S3_BUCKET` e `S3_REGION` (em produção, `https://sef-escriba-media.s3.sa-east-1.amazonaws.com`),
  `object-src 'none'`, `base-uri 'none'`,
  `frame-ancestors 'none'` e `form-action 'self'` (`config/shield.ts`). O login com Google começa num link, não num
  formulário, e por isso `form-action` não precisa do Google. Em desenvolvimento, e só nele, `script-src` e
  `style-src` aceitam o nonce do pedido, para a página de erro detalhada. Nenhuma view tem script, estilo ou
  manipulador de evento inline (`tests/unit/views/inline.spec.ts`).

  `Referrer-Policy: same-origin` em toda resposta, inclusive nas páginas de erro
  (`app/middleware/referrer_policy_middleware.ts`), para que a URL de um convite ou de um link não vá como `Referer`
  para outro site.

  Para enquadramento, adivinhação de tipo, script de origem estranha e vazamento de token pelo `Referer`.

  **Impede:** T9, T10.

- **C8 · Erros sem detalhe em produção.** *Em vigor.*

  Produção mostra páginas de status sem pilha (`app/exceptions/handler.ts`).

  **Impede:** T4.

- **C9 · Limite de pedidos no Postgres.** *Em vigor; Fase 1 acrescenta.*

  No banco, compartilhado entre processos (`config/limiter.ts`, `start/limiter.ts`): retorno do Google, 20 por
  minuto por IP; convites criados ou reemitidos, 20 por hora por admin. O IP é o do cliente, confiando num salto de
  proxy (`config/app.ts` `trustOneProxyHop`). Envios aceitos, 15 por dia por pessoa (C22).

  O limite de reprocessamento (C22) não passa por aqui: é por mensagem, na própria linha (`app/services/retry.ts`).

  Para força bruta e enxurradas. Não para, por desenho, trabalho espalhado entre muitos IPs.

  **Impede:** T3, T12, T13.

- **C10 · Auditoria na mesma transação da mudança.** *Em vigor; Fase 1 acrescenta ações.*

  `audit()` recebe a transação de quem chama (`app/services/audit.ts`), e a mudança e o registro entram juntos.
  Hoje: convites criados, revogados, reemitidos e aceitos; papéis; desativar e reativar; entradas; perfil; admin
  concedido e revogado pelo comando, sem ator. Envio confirmado (`message_uploaded`), sem o nome do arquivo.
  Reprocessar (`message_retried`). Revisão (`app/services/drafts.ts`): abrir (`message_review_started`), assumir
  (`message_review_taken`, com quem revisava), cada gravação do rascunho (`message_draft_saved`, com a revisão e
  as posições), descartar (`message_draft_discarded`, com o destino que valeu, `versao` ou `transcricao`, e o número
  da versão), concluir edição (`message_version_created`), aprovar (`message_approved`) e voltar para revisão
  (`message_reopened`). Dados de uma pessoa removidos (`user.data_removed`), só com os ids. Desativar libera as mensagens em revisão pela pessoa
  (`message_review_released`, com `from` contendo só o id), na mesma transação da desativação;
  preserva o rascunho e sua revisão (C19). Reativar não devolve a revisão.

  Renomear (`message_renamed`), excluir (`message_deleted`), restaurar (`message_restored`) e excluir de vez
  (`message_purged`), em `app/services/message_management.ts`: só os ids do ator e da mensagem, sem título,
  data da reunião, nome de arquivo ou texto.

  Ajuda a reconstruir o que uma sessão fez. Não identifica a pessoa por trás de uma sessão roubada, e quem escreve no
  banco altera o registro: não é à prova de adulteração.

  **Impede:** T2, T8.

- **C11 · E-mail comparado só com trim e minúsculas.** *Em vigor.*

  `normalizeEmail` (`app/domain/email.ts`), usado no convite, no login e no comando de admin. Sem tirar pontos nem
  `+sufixo`: o convite vale para o endereço escrito.

  Para que um convite para um endereço seja aceito por outro parecido.

  **Impede:** T3.

- **C12 · Toda rota nova nasce fechada.** *Em vigor.*

  `tests/functional/routes.spec.ts` percorre o roteador e exige que cada rota esteja numa de duas listas: a das
  abertas, cada uma com o motivo (`/up`, `/entrar`, `/convite/:token`, `/auth/google/*`, `/sair`, `/privacidade`, e
  na Fase 4 `/l/:token`), ou a das logadas, com os papéis que entram. Uma rota logada precisa de `auth` e depois
  `activeUser`, e do `role` declarado; uma rota sob `/admin` só pode ser de admin. Rota nova sem declaração falha o
  teste. Id de rota que não é UUID não casa com a rota (404, sem ir ao banco).

  Para que uma rota esquecida fora do grupo abra o acervo.

  **Impede:** T1.

- **C34 · Remover os dados de uma pessoa apaga o que a identifica, e só isso.** *Em vigor.*

  Em Pessoas, só para quem está desativado, e nunca sobre admin nem sobre si mesmo (C4): "remover dados"
  (`app/services/user_data_removal.ts`). Numa transação, com `user.data_removed` na auditoria (C10): o nome vira
  "pessoa removida"; foto e `google_id` ficam nulos; no lugar do e-mail, que é único e não nulo, fica um marcador
  com o id e sem `@` (`app/domain/removed_person.ts`), que nenhum e-mail do Google iguala. Nos convites dela, o
  e-mail vira o mesmo marcador, os pendentes são revogados, e o e-mail sai do registro `invitation_created`. Fica o
  id: versões, mensagens e auditoria continuam apontando para ele. Depois disso a linha não se reativa nem muda de
  papel (409), e a conta Google só volta com um convite novo, como pessoa nova (C2).

  Para o pedido de exclusão da política de privacidade (seção 6) e da LGPD. Não alcança, por desenho, os backups
  do banco até expirarem (C30) nem os logs do servidor, até 30 dias (C23).

  **Impede:** T11.

## Acervo e papéis

- **C13 · Uma só consulta decide o que cada papel vê, e o que não vê é 404.** *Em vigor no domínio, no acervo, na leitura, na exportação e no download.*

  `visibleMessages(user)` (`app/services/message_visibility.ts`) devolve a query: revisor e admin veem todas as
  não excluídas; leitor, as não excluídas com versão aprovada, inclusive as que voltaram para revisão, e só a
  versão aprovada. A lixeira só aparece com `{ trash: true }`, e só para admin.
  Desativados não veem nenhuma. `findVisibleOrFail` confere UUID antes da consulta e responde 404 para id
  inválido, inexistente ou fora desse escopo. Testes funcionais cobrem cada papel, lixeira e volta para revisão.

  O acervo (`/`), a leitura (`/mensagens/:id`), a situação (`/mensagens/:id/situacao`), a URL do áudio
  (`/mensagens/:id/audio`), a exportação (`/mensagens/:id/exportar.{txt,docx,srt}`) e o download do original
  (`/mensagens/:id/audio/original`) usam esse escopo (`app/services/archive.ts`): a leitura do leitor usa só os
  segmentos da versão aprovada, e para ele toda mensagem aparece como aprovada, sem o estado do rascunho. Testes
  HTTP por papel em `tests/functional/acervo.spec.ts`, `tests/functional/leitura.spec.ts` e
  `tests/functional/exportacao.spec.ts`.

  **Fase 1:** exportação e download usam o mesmo escopo; a exportação para leitor usa só a versão aprovada. Na Fase 4, a busca também passa pelo escopo.

  **Impede:** T1, T5.

- **C14 · Cada ação exige o papel dela, no servidor.** *Em vigor no domínio, no reprocessamento e na revisão; Fase 1 integra as outras rotas.*

  `canPerformMessageAction` (`app/domain/permissions.ts`) centraliza a matriz papel × ação: enviar, editar,
  concluir edição, aprovar, exportar rascunho, renomear, excluir e reprocessar exigem revisor ou admin; excluir
  de vez e restaurar exigem admin. Baixar áudio admite os três papéis, sempre depois de C13. Desativados não
  podem agir. Testes unitários cobrem a matriz inteira.

  As rotas de reprocessar e da revisão (editar, concluir edição, aprovar, versões) conferem essa regra no
  servidor, além de `middleware.role`, com testes HTTP (`tests/functional/revisao.spec.ts`: leitor recebe 403 em
  todas e nada muda).

  **Fase 1:** as rotas que faltam (renomear, excluir, exportar) fazem o mesmo.
  Esconder botões na tela não autoriza nem protege uma ação.

  **Impede:** T5, T8.

## Envio, áudio e processamento

- **C15 · O servidor escolhe onde e o quê se grava, e confere depois.** *Em vigor (`app/services/uploads.ts`, `app/services/audio_preparation.ts`, `app/services/sweep.ts`).*

  - O pedido de envio informa nome, tamanho e data da reunião; o tipo sai da extensão, pela tabela do servidor
    (`app/domain/audio_formats.ts`), nunca do navegador. O servidor recusa extensão fora da lista (mp3, m4a, ogg, opus,
    wav, aac, mp4) e tamanho acima de 100 MB, cria a mensagem em `enviando` e devolve uma URL de PUT assinada para
    uma chave que ele mesmo monta a partir do id: `mensagens/<uuid>/original.<ext>`. O nome original do arquivo é
    só metadado; nunca entra numa chave.
  - A URL vale 15 minutos, para uma chave só, e assina o `Content-Type` da lista e o `Content-Length` declarado.
  - A confirmação do envio faz um `HEAD` no objeto: existe, tem até 100 MB. Só então a mensagem vai para `enviada`,
    guarda o ETag do objeto (`messages.original_etag`) e o job entra na fila, na mesma transação. Fora disso o objeto é
    apagado e a mensagem, descartada.
  - O worker só baixa o original com aquele ETag: `GetObject` com `IfMatch` no S3, numa operação só; no disco local,
    conferido antes e depois da cópia (ADR 0010). Um objeto regravado depois da confirmação leva a mensagem a
    `falhou`, com o motivo, sem chegar ao ffmpeg.
  - Uma mensagem em `enviando` há mais de um dia é descartada, com o objeto, pela varredura de hora em hora do worker
    (`uploads:cleanup` faz o mesmo à mão).
  - **Em produção, sem S3 configurado, o envio fica desligado** e a página diz por quê: o disco do container some a
    cada deploy. Em produção, nenhuma rota do app recebe nem serve áudio (`serveFiles: false`, `config/drive.ts`).
  - Em desenvolvimento e nos testes, com o disco local, duas rotas assinadas fazem o papel do S3. Elas só existem
    fora da produção, e um teste garante isso ([ADR 0010](adr/0010-envio-local-sem-s3.md)).

  Para gravar sobre o arquivo de outra mensagem, gravar num caminho escolhido de fora, e arquivo grande demais
  ficar no bucket, e o original trocado entre a confirmação e o preparo. O tipo declarado não prova o conteúdo: C16
  confere. Não para, por desenho, quem enviou regravar o original depois que o worker já o preparou, enquanto a URL
  de PUT vale (no máximo 15 minutos depois de pedida): o convertido e a transcrição ficam com o áudio conferido, mas o
  download passa a entregar o regravado. Só quem enviou tem a URL, e o versionamento do bucket guarda o anterior
  ([ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md)).

  **Impede:** T6, T7.

- **C16 · O worker abre o arquivo com o mínimo de poder.** *Em vigor (`app/services/ffmpeg.ts`, `app/services/audio_preparation.ts`).*

  - ffprobe e ffmpeg rodam por `execFile` com uma lista de argumentos e caminhos escolhidos pelo servidor; nunca por
    shell, nunca com o nome original do arquivo.
  - Os dois rodam com `-protocol_whitelist file` e `-format_whitelist` (só os demuxers da lista, já na detecção) e
    sobre um arquivo local numa pasta temporária do job: nenhum demuxer abre a rede ou outro arquivo.
  - O ffprobe vem antes de tudo: o formato precisa estar numa lista (mp3, mov/mp4/m4a, ogg, wav, aac), ter um stream
    de áudio e durar até 90 minutos. Fora disso a mensagem vai para `falhou` com o motivo, sem chamar a Groq.
  - A conversão força o formato que o ffprobe detectou (`-f`), tem tempo máximo (10 minutos) e saída limitada em
    duração e tamanho, sem os metadados do original.
  - A pasta temporária é apagada ao fim do job, com sucesso ou falha. O original nunca é alterado; o convertido é
    outro objeto (`mensagens/<uuid>/convertido.ogg`).

  Para a playlist que faz o ffmpeg abrir outros arquivos, o arquivo que diz ser um formato e é outro, e a duração
  que ocupa o worker. Não para, por desenho, uma falha do próprio decodificador num formato da lista: o worker
  roda sem o segredo do Google e sem a `APP_KEY` (C29), o que limita o que ela alcança.

  **Impede:** T6.

- **C17 · O áudio sai por URL assinada curta, depois da consulta de visibilidade.** *Em vigor.*

  A URL de GET é assinada a cada pedido, só depois de C13, e vale 1 hora; o player pede outra quando ela expira.
  O player pede a URL do convertido a `GET /mensagens/:id/audio` (JSON, `Cache-Control: no-store`); ela não vai
  no HTML (`AudioStorage.playUrl`, `public/js/player.js`). Testes conferem a validade de 1 hora, o 404 do leitor
  num rascunho e que a URL não aparece no HTML nem no log. O download do original (`GET
  /mensagens/:id/audio/original`, para os três papéis, por `baixar_audio`) redireciona para uma URL de 1 hora do
  original, sem cache (`AudioStorage.readUrl` com `download`); testes conferem o 404 do leitor num rascunho, o
  `Content-Disposition` assinado e que a URL não vai para o log. A
  assinatura fixa o `Content-Type` da resposta (pela extensão guardada, de uma tabela do servidor) e, no download, o
  `Content-Disposition: attachment` com o nome limpo. A URL não é guardada nem registrada em log. O áudio vem da
  origem do S3, nunca da origem do app: mesmo um arquivo que não é áudio não roda como página do Escriba.

  O bucket é privado, com bloqueio de acesso público, criptografia e versionamento; o CORS permite só PUT da origem
  do app; o usuário IAM do app só alcança este bucket (`docs/engenharia/aws.md`, *em vigor quando a issue #5
  fechar*).

  Para leitura do bucket sem o app, e o áudio de um rascunho nas mãos de um leitor. Não para, por desenho, quem tem
  a URL dentro da hora (T16).

  **Impede:** T1, T5, T7, T16.

- **C18 · O processamento é uma máquina de estados com transições condicionais.** *Em vigor (`app/jobs/`, `app/services/audio_preparation.ts`, `app/services/transcription.ts`).*

  `app/domain/message_status.ts` define o grafo de transições. `transition(message, from, to)`
  (`app/services/message_transition.ts`) faz `UPDATE` por id, estado esperado e `deleted_at IS NULL`, na
  transação da instância quando houver. Transição inválida ou nenhuma linha alterada é conflito 409.
  Testes cobrem o grafo, instância obsoleta, rollback, lixeira e `aprovada → em_revisao`. O banco limita os status.
  Transcrições brutas têm unicidade por mensagem/motor e recusam UPDATE no banco e `save` após criação no modelo.

  **Fase 1, com o worker:**

  - O job carrega só o id da mensagem; o worker relê tudo do banco. O preparo entra na fila na transação da
    confirmação, deduplicado pelo id da mensagem.
  - Cada etapa começa com uma atualização condicional (`UPDATE … WHERE status = 'esperado'`) e só segue se ela pegou
    a linha. Uma etapa grava segmentos só enquanto a mensagem está em `processando`: depois que alguém abriu a
    revisão, nenhum job escreve no texto.
  - O resultado bruto do motor é gravado uma vez, imutável, antes de virar segmentos; repetir a etapa reaproveita o
    bruto em vez de chamar a Groq de novo. A transcrição entra na fila na mesma transação que grava o convertido.
  - Tentativas limitadas (3 no preparo; 5 na transcrição, espaçadas para passar da virada da hora do limite da Groq);
    erro 4xx do fornecedor não se repete (o 429 da hora se repete, com espera).
    Resposta fora do esquema também não: a etapa vai para `falhou`.
  - O 429 da cota do dia da Groq (espera pedida maior que 1 hora, ou a cota da hora com folga para o áudio inteiro)
    não se repete nem falha: a mensagem continua em
    `processando`, com `quota_wait_until` gravado por atualização condicional (só se ainda estiver em `processando` e
    fora da lixeira). Antes desse horário, nenhum job chama a Groq para ela. A varredura a põe de volta na fila depois
    do horário, limpando a espera e enfileirando na mesma transação, na ordem de envio. Para a que já esperou, qualquer
    429 com `retry-after` é espera de novo, sem as tentativas da fila.
  - Uma mensagem em `processando` sem progresso por 2 horas vai para `falhou` com o motivo, e "tentar de novo"
    reaparece; a que aguarda a cota do dia não conta essas 2 horas, mas vai para `falhou` se ainda aguarda depois de
    3 dias (contados de `quota_wait_since`, o início da primeira espera). Uma em `enviada` parada há 10 minutos volta para a fila; a deduplicação impede
    um segundo job.
  - Concorrência do worker: 1.

  Para o job duplicado que paga ou grava duas vezes, o job que grava por cima da edição, e a mensagem presa.

  **Impede:** T2, T12, T14, T18.

- **C19 · Versões são imutáveis, e salvar confere que ninguém salvou antes.** *Em vigor (`app/services/drafts.ts`).*

  `versions` guarda instantâneos JSON de segmentos, com autor, data e número único por mensagem. O modelo
  (`app/models/version.ts`) recusa `save` após criação; triggers recusam UPDATE, inclusive por SQL direto, e
  DELETE enquanto a mensagem existe.
  A FK composta garante que `messages.approved_version_id` pertence à própria mensagem; status `aprovada`
  exige esse vínculo. Voltar para revisão preserva o vínculo e o histórico. Testes funcionais conferem essas
  garantias e a remoção em cascata na exclusão definitiva.

  O editor (#23) manda, a cada gravação, o `draft_revision` que leu. Salvar, descartar, concluir e aprovar travam
  a linha da mensagem (`FOR UPDATE`) e só seguem se ela está em revisão, se quem pede é quem revisa
  (`editing_by`: um revisor por vez; assumir é explícito e auditado) e se a revisão confere; cada escrita
  incrementa a revisão na mesma transação. Senão, 409 sem gravar nada, e a tela marca os trechos não salvos e
  oferece copiá-los. Descartar volta à última versão ou, a pedido (#50), à transcrição automática, reconstruída do
  bruto imutável em `engine_transcripts`; as versões e a aprovada não mudam. "Concluir edição" grava a versão seguinte, com o instantâneo e o autor. Aprovar exige a
  última versão, igual ao rascunho, e grava o vínculo e o estado na mesma transação; o texto oficial vem sempre
  da versão inteira, nunca dos segmentos em edição. Testes em `tests/functional/revisao.spec.ts`: conflito,
  revisão assumida, versão imutável, descartar para a transcrição sem mexer nas versões, aprovar sem versão ou com rascunho diferente, e reabrir, concluir e aprovar
  apontando para a versão nova.

  Para a aprovação alterada no lugar e a edição perdida sem aviso.

  **Impede:** T2.

- **C20 · Texto de fora é escapado onde aparece.** *Em vigor.*

  As views usam `{{ }}`, que escapa. `{{{ }}}` aparece só nos layouts, para o conteúdo das próprias views
  (`resources/views/components/layout/*.edge`). Nenhum JavaScript da página monta HTML com `innerHTML` a partir de
  texto de mensagem.

  `tests/unit/views/escape.spec.ts` lê as views e falha se `{{{` aparece fora dos `$slots` dos layouts; testes
  funcionais conferem título, nome de arquivo e texto com `<script>` escapados no acervo e na leitura. O
  JavaScript do acervo, do player, da retomada e do editor (`public/js/situacao.js`, `public/js/player.js`,
  `public/js/continuidade.js`, `public/js/revisao.js`) usa `textContent`; a retomada entre leitura e edição
  guarda na aba (`sessionStorage`) e no fragmento do link só números (tempo, posição do trecho, altura), nunca
  texto, e descarta o que não for número dentro dos limites; o editor é `contenteditable="plaintext-only"`, e localizar pinta as
  ocorrências com a CSS Custom Highlight API, sem mexer no HTML do texto.

  Para que a transcrição, um título, o nome do arquivo ou o nome do Google virem script. A CSP (C7) é a segunda
  barreira.

  **Impede:** T9, T13.

- **C21 · Chamadas aos fornecedores: endereço fixo, tempo máximo, resposta conferida.** *Em vigor para a Groq
  (`app/services/groq_client.ts`); Fase 3 (Anthropic).*

  Endereço HTTPS fixo no código; tempo máximo por chamada; resposta validada por esquema (texto, segmentos com início
  e fim em ordem e dentro da duração, confiança entre 0 e 1) e com tamanho limitado; resposta fora do esquema é
  falha da etapa. O erro guardado e mostrado é um código de motivo; o texto cru do fornecedor só vai para o log, sem
  a chave. O motor recebe o áudio convertido e o glossário, nunca metadados nem e-mails
  ([ADR 0001](adr/0001-fornecedores-e-dados.md)).

  Na Groq: `https://api.groq.com`, sem seguir redirecionamento; 5 minutos por chamada; resposta até 10 MB e 5000
  segmentos, conferida por esquema Vine. O arquivo vai com nome fixo (`audio.ogg`). O log leva só o status e o id do
  pedido (e, num 429, a espera pedida); o motivo guardado é um texto fixo por tipo de falha. A espera vem só do
  cabeçalho `retry-after` (e a folga da hora, de `x-ratelimit-remaining-audio-seconds`), nunca do corpo; valor que
  não é um número finito de segundos vale como nenhum. Ainda sem glossário: ele chega com a Fase 3.

  Para a resposta enorme ou malformada, o worker preso, e a chave num erro.

  **Impede:** T12, T13.

- **C22 · Limites de gasto.** *Em vigor.*

  - Envios: 15 arquivos por pessoa por dia (C9), contados quando o pedido passa na validação, numa janela de 24 h
    (`start/limiter.ts`). Uma reunião rende uns 8 áudios; o acervo antigo entra em lotes.
  - Duração por arquivo: 90 minutos (C16). Tamanho: 100 MB (C15).
  - "Tentar de novo" e "reprocessar": 5 por mensagem por dia, contados em `attempts_today` com o dia de
    `America/Sao_Paulo` em `attempts_on`, num único UPDATE condicional (`app/services/retry.ts`).
  - Worker com concorrência 1 e tentativas limitadas (C18); uma réplica no IaC (#27). O log `groq respondeu`
    registra tempo até os cabeçalhos e os seis limites conhecidos, presentes e válidos, para acompanhar a cota real
    sem conteúdo ou credenciais (B7, C23).
  - Cota do dia da Groq esgotada: a mensagem espera a cota voltar, sem gastar tentativas, e a Groq não é chamada antes
    do horário pedido; o máximo é 3 dias de espera, depois `falhou` (C18, `docs/engenharia/groq.md`). A Groq nunca
    é paga duas vezes pelo mesmo áudio: a resposta guardada em `engine_transcripts` é reaproveitada.
  - Orçamentos com alerta: AWS (US$ 5, `docs/engenharia/aws.md`). Groq no plano gratuito, sem forma de pagamento: não
    cobra, e o limite de uso do plano é o teto (`docs/engenharia/groq.md`). Passando para o plano pago, limite mensal
    no painel no mesmo dia.

  Para envio em laço, etapa que repete sem fim e conta que cresce sem ninguém ver.

  **Impede:** T12.

- **C23 · Logs sem conteúdo nem credenciais.** *Fase 1.*

  `web` e `worker` registram ids, estados e códigos de motivo. Nunca o texto de uma mensagem, uma URL assinada, um
  token de convite ou de compartilhamento, uma chave, o corpo de uma resposta da Groq ou da Anthropic além de um
  trecho curto de erro.

  Para que os logs do Railway (B10) virem uma cópia do acervo ou das credenciais.

  **Impede:** T4, T11.

- **C24 · Excluir é recuperável; excluir de vez apaga tudo.** *Em vigor.*

  Revisor e admin renomeiam (título e data da reunião) e excluem uma mensagem: `deleted_at` e `deleted_by`
  tiram a mensagem do acervo e das rotas de leitura, áudio e exportação para todos os papéis. Só admin acessa
  `/admin/lixeira`, por `visibleMessages(user, { trash: true })`, e restaura preservando o estado e as versões.

  Só admin exclui de vez ([ADR 0006](adr/0006-audios-no-s3-por-url-assinada.md)). O serviço
  `app/services/message_management.ts` trava e relê a mensagem na lixeira; remove os jobs de processamento e a
  mensagem numa transação. Segmentos, versões e transcrições de motor saem pela cascata; o banco continua
  recusando apagar uma versão sozinha (C19). A auditoria guarda só ids (C10), sem título ou texto.

  Na mesma transação entra uma tarefa de limpeza dos dois áudios (original e convertido). Só depois do commit
  o app apaga os objetos: nenhuma linha da mensagem permanece apontando para um objeto apagado. A tarefa
  `delete_message_audio` roda depois da validade de uma URL de envio já emitida (15 minutos, C15), para retirar
  também um PUT tardio, e repete falhas até 10 vezes com espera crescente de até 1 hora. Se esgotar, a tarefa
  fica como falha na fila e exige reexecução operacional. Se o processo cair depois do commit, a tarefa continua
  no banco. O preparo trava a mensagem antes de gravar o convertido, impedindo recriá-lo depois da exclusão.

  No bucket, a regra `versoes-nao-correntes-30-dias` expira versões não correntes depois de 30 dias;
  aplicada e conferida em 20/11/2026 (`docs/engenharia/aws.md`). `DeleteObject` cria um marcador no bucket
  versionado: recuperar pelo Escriba deixa de ser possível imediatamente; as versões anteriores permanecem
  recuperáveis na AWS até a expiração pelo ciclo de vida. As regras existentes do bucket são preservadas.

  Para a perda por engano e a cópia que sobrevive para sempre. Não para, por desenho, os backups do Railway até
  expirarem, nem o que um fornecedor guarda (T11).

  **Impede:** T8, T11, T14.

- **C25 · Exportações passam pela mesma consulta e saem como anexo.** *Em vigor.*

  TXT, DOCX e SRT são gerados no servidor a partir da versão aprovada (leitor) ou do rascunho (revisor), por C13. A
  resposta tem tipo fixo e `Content-Disposition: attachment` com o nome do arquivo limpo (só letras, números,
  espaço, ponto, hífen; o resto vira `_`; e `filename*` em UTF-8). Trechos fora da mensagem não entram.

  `GET /mensagens/:id/exportar.{txt,docx,srt}` (`app/controllers/exports_controller.ts`): a versão aprovada; o
  rascunho só com `?rascunho=1` e a ação `exportar_rascunho` (`exportSegments` em `app/services/archive.ts`); o
  resto é 404. Gerado na hora, sem guardar no S3, com `Cache-Control: no-store`; o nome sai de
  `app/domain/export_filename.ts`. Testes: `tests/unit/domain/export_filename.spec.ts` (nome com `../` e aspas),
  `tests/unit/services/exporters.spec.ts` (DOCX é zip com `word/document.xml`) e
  `tests/functional/exportacao.spec.ts` (404 do leitor no rascunho, tipo e anexo por formato, log sem texto).

  Para o rascunho exportado por um leitor e o cabeçalho quebrado por um título.

  **Impede:** T5.

## Segredos, build e infraestrutura

- **C26 · Segredos fora do repositório, configuração validada no boot.** *Em vigor.*

  `.env.example` só tem nomes; `.railway/railway.ts` preserva no Railway os valores do app e os segredos
  (`preserve()`); o pacote apt `ffmpeg` é configuração literal sem segredo. `start/env.ts` valida tudo no boot; meia configuração do S3 derruba o boot com o nome da variável
  (`config/drive.ts` `buildDriveDisk`), nos dois sentidos: bucket exige região e as duas chaves;
  região ou qualquer chave sem bucket também recusa. Sem nenhuma delas, o boot aceita disco local,
  com envio desligado em produção (C15). `storage:check` identifica disco, bucket e região, sem chaves,
  e falha em produção com disco local para não confirmar S3 ausente. A `APP_KEY` do CI é fixa e não assina nada que alguém apresente.

  Para segredo no histórico do git e deploy mal configurado no ar.

  **Impede:** T4.

- **C27 · Armazenamento privado.** *Em vigor no app e no bucket; configuração conferida em 20/11/2026 (#27).*

  O disco é privado e nenhuma rota serve arquivo dele (`config/drive.ts`, `serveFiles: false`). No bucket: os quatro
  bloqueios de acesso público, SSE-S3, versionamento, envios em partes abandonados abortados em 1 dia, e um usuário
  IAM só com `PutObject`, `GetObject` e `DeleteObject` em `mensagens/*` e `healthcheck/*`
  (`docs/engenharia/aws.md`, restrição aplicada e relida em 20/11/2026, #27). CORS permite só PUT da origem
  `https://escriba.sefpatobranco.com.br`, sem wildcard; não é autorização. `backups/*` fica fora da identidade do app.
  Só em `healthcheck/`, versões não correntes expiram após 1 dia e marcadores órfãos são removidos; a regra
  `envios-incompletos` foi preservada. `storage:check` só anuncia sucesso após gravar, ler e apagar, falhando
  também se a exclusão for recusada. As regras de limpeza não alcançam `mensagens/`.

  Para leitura do acervo sem o app, e perda por sobrescrita ou exclusão dentro do prazo de C24.

  **Impede:** T7, T14.

- **C28 · O CI não expõe segredo, e a produção espera o CI.** *Em vigor.*

  Actions fixadas por commit; token só de leitura; nenhum segredo no CI; `npm ci` pelo `package-lock.json`
  (`.github/workflows/ci.yml`). O Railway só publica um commit da `main` com o CI verde (`checkSuites: true` em
  `.railway/railway.ts`, [ADR 0008](adr/0008-ci-por-escopo-e-push-direto.md)). A `main` não aceita push forçado nem
  ser apagada; só o admin do repositório dá push direto, e o push que publica roda o CI inteiro. A migração roda
  antes de a versão nova subir, e uma migração que falha mantém a anterior no ar.

  Para uma action trocada por baixo da tag e código quebrado em produção.

  **Impede:** T4, T14, T15.

- **C29 · Cada serviço só tem os segredos de que precisa.** *Em vigor no código (`start/process_env.ts`) e em produção no Railway (#27); primeira transcrição real confirmada em 20/11/2026.*

  O `worker` recebe `DATABASE_URL`, as variáveis do S3 e `GROQ_API_KEY` (e, na Fase 3, `ANTHROPIC_API_KEY`); não
  recebe `GOOGLE_CLIENT_SECRET` nem a `APP_KEY`. O `web` não recebe `GROQ_API_KEY` nem `ANTHROPIC_API_KEY`. `start/env.ts` exige
  cada chave só no processo que a usa e, em produção, recusa subir com a chave do outro processo. O processo é o
  `worker` quando o comando é `queue:work`; qualquer outro é o `web`.

  O IaC define o worker com uma réplica, sem healthcheck HTTP e sem migração, com ffmpeg por pacote apt
  do Railpack. As variáveis gerais sem segredo exigidas por `start/env.ts` também são preenchidas no worker
  (`docs/engenharia/deploy.md`). Não herdar segredos compartilhados do projeto nem duplicar o ambiente do web.

  Para que um processo comprometido (C16) leve segredos de outro.

  **Impede:** T4.

- **C30 · Cópia diária do banco no S3.** *Fase 1.*

  Um serviço agendado do Railway roda `pg_dump` uma vez por dia e grava o arquivo em `backups/` no bucket, com o
  mesmo armazenamento privado e criptografado de C27. Cada cópia expira em 30 dias por regra de ciclo de vida. A
  restauração é ensaiada uma vez, num banco descartável, e o passo a passo fica em `docs/engenharia/deploy.md`.

  Para a perda do banco no Railway, que no plano Hobby não tem backup. Não para a perda do bucket inteiro: a
  cópia e os originais moram na mesma conta AWS.

  **Impede:** T14.

## Fases seguintes

- **C31 · Links de compartilhamento.** *Fase 4.*

  Token de 32 bytes guardado como SHA-256, como os convites (C3); validade padrão de 30 dias; revogável; conta as
  aberturas. A página mostra só a versão aprovada daquela mensagem, sem e-mail de ninguém, com
  `noindex, nofollow` e `Referrer-Policy: no-referrer`. O áudio sai por URL assinada de 1 hora (C17). Limite de
  pedidos por IP na rota (C9). Uma mensagem que volta para revisão, ou é excluída, derruba os links dela.

  **Impede:** T16, T17.

- **C32 · O Claude sugere, nunca aplica.** *Fase 3.*

  A resposta é validada por esquema: cada sugestão aponta um segmento e um trecho que existem e cujo texto atual
  confere. O texto das transcrições vai no prompt como dado, delimitado, com a instrução de que nada nele é
  instrução. Toda sugestão é pendente até um revisor aceitar, editar ou rejeitar, e quem decidiu fica registrado
  ([ADR 0003](adr/0003-dois-motores-e-o-claude-reconciliando.md)).

  Para que o modelo, ou uma frase dita no áudio, altere o texto oficial.

  **Impede:** T2, T13.

## Desenvolvimento

- **C33 · Entrada sem Google só no desenvolvimento.** *Em vigor.*

  `/dev/entrar` abre a sessão de uma pessoa cadastrada e ativa, sem Google, e cria pessoas de teste revisor ou
  leitor, nunca admin (C4). Os POST passam pelo CSRF (C6) e entrar grava auditoria. As rotas só são registradas
  com `DEV_LOGIN=true` e `NODE_ENV` diferente de `production` (`app/services/dev_login.ts`), e `DEV_LOGIN=true`
  em produção é erro de boot (`start/process_env.ts`). Testes unitários cobrem as três travas; o teste de C12
  declara as rotas com o motivo ([ADR 0011](adr/0011-entrada-de-desenvolvimento.md)).

  Para que o atalho de desenvolvimento vire, em produção, um jeito de entrar como qualquer pessoa. Não para, por
  desenho, quem alcança a porta do servidor de desenvolvimento, que só tem dados de teste.

  **Impede:** T1, T3.

# Fora do escopo

O que o Escriba não defende. Cada item diz o que confiável teria de falhar antes.

- **Uma conta do Railway, da AWS, do Google Cloud ou do GitHub comprometida.** São confiáveis. Quem tem o Railway
  lê todas as variáveis e o banco, e roda `node ace admin`.
- **Alguém com shell num container.** O shell é a raiz da confiança: concede admin e lê o ambiente.
- **Uma dependência maliciosa numa versão travada.** O que o `package-lock.json` trava é confiável; uma action
  fora do commit fixado não é (T15).
- **Google, Groq, Anthropic ou AWS agindo contra o Escriba.** Os serviços são confiáveis; o que devolvem, não
  (T13).
- **A conta Google de uma pessoa convidada nas mãos de outra.** Para o Escriba, quem tem a conta é a pessoa.
- **Um revisor que altera de propósito o texto de uma mensagem e aprova.** É um poder do papel; a auditoria e as
  versões mostram quem fez e o que mudou.

# O que a Fase 1 herda deste modelo

Os controles marcados **Fase 1** entram no plano da fase como tarefas ou critérios de aceite:

- C12 (rotas nascem fechadas), C13 (visibilidade por papel), C14 (papel por ação)
- C15 (envio assinado e conferido; envio desligado em produção sem S3), C16 (ffprobe e ffmpeg contidos), C17 (URL de
  leitura curta), C22 (limites de gasto)
- C18 (máquina de estados), C19 (versões imutáveis e salvamento condicional)
- C6 e C7 (CSRF no `fetch`; CSP e `Referrer-Policy`, absorvendo o item da issue #8), C20 (teste das views)
- C23 (logs), C25 (exportações), C29
  (segredos por serviço), C30 (cópia diária do banco)
- Na conta AWS: regra de ciclo de vida de `backups/` (C30); a expiração de versões não correntes (C24) já está em vigor
- A [ADR 0009](adr/0009-lacunas-aceitas-na-fase-1.md), com as lacunas aceitas
- Antes de ligar a Groq: conferir os termos da API e atualizar a [ADR 0001](adr/0001-fornecedores-e-dados.md)

# Mantendo o modelo verdadeiro

- Uma PR que cruza uma fronteira (`B1` a `B11`) cita na descrição, por ID, as fronteiras e ameaças que toca. Um
  revisor que vê uma fronteira cruzada sem ID pede o ID.
- Uma PR que acrescenta, move, enfraquece ou remove um controle atualiza a entrada `C` dele na mesma PR, e muda o
  estado de **Fase N** para **em vigor** quando ele entra.
- Um sistema externo novo, uma rota aberta nova ou um serviço novo acrescenta ou estende uma fronteira, com as
  ameaças, na mesma PR.
- Bugs não entram aqui. Um controle que falta ou está quebrado vira issue com o ID da ameaça.
- Conviver com uma lacuna exige uma ADR, citada em **Lacuna por desenho**.
- Uma funcionalidade removida tem as entradas marcadas **Aposentado**. Um fornecedor trocado revê os controles que
  dependem dele.
