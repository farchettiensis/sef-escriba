# Escriba: design

Data: 2026-11-15
Repositório: `sef-escriba` (GitHub)
Instituição: Sociedade Espírita Fraternidade (SEF), Pato Branco, https://sefpatobranco.org

## 1. Intenção e porquê

Toda quarta a SEF realiza reuniões mediúnicas. As mensagens são gravadas no
celular. Hoje o fluxo é:

1. Upload num serviço online de transcrição (plano gratuito, 3 arquivos por dia).
2. Download do DOCX, correção da ortografia óbvia.
3. Clicar nos trechos suspeitos para ouvir de novo e corrigir.
4. Experimentalmente: transcrever de novo com Whisper large-v3 local
   (whisper-cpp + Silero VAD) e pedir ao Claude que compare as duas versões.
5. Enviar a transcrição para um colaborador, que corrige e guarda.

Problemas: o limite diário do serviço anterior, a revisão manual e trabalhosa, e o
acervo disperso entre vários trabalhadores, sem lugar oficial.

O Escriba transcreve, ajuda a revisar com
sugestões, e é o **acervo oficial** das mensagens. Sem fins lucrativos; custo
baixo é requisito.

**O diferencial é a revisão.** Duas transcrições independentes e o Claude
reconciliando, entregando sugestões pontuais que o revisor aceita ou rejeita,
cada uma ligada ao trecho do áudio.

## 2. Objetivos, não-objetivos, anti-objetivos

### Objetivos
- Transcrever gravações das reuniões sem limite diário, com qualidade no
  mínimo igual ao serviço anterior.
- Revisão assistida: sugestões aceitar/rejeitar, lista de trechos de baixa
  confiança com leitura sugerida, identificação das falas, trechos fora da
  mensagem.
- Editor de transcrição com clique-para-ouvir.
- Acervo oficial: reuniões, mensagens, versões, status, busca.
- Exportação em PDF, DOCX, ODT, TXT, SRT.
- Acesso só por convite.
- Fases posteriores: relações entre mensagens e perguntas sobre o acervo;
  transcrição de mensagens manuscritas antigas a partir de fotos.

### Não-objetivos
- Gravação pelo microfone no navegador.
- Tradução, transcrição para inglês, outros idiomas além do português.
- "Restaurar áudio" (remoção de ruído por IA).
- Integração com Office Online / OneDrive.
- App móvel nativo (o site deve funcionar bem no celular, isso basta).
- Multi-instituição. É da SEF, só da SEF.

### Anti-objetivos (seria fracasso mesmo funcionando)
- **Reescrever a mensagem.** A meta é transcrição fiel. A IA não muda estilo
  nem palavras onde o áudio é claro. Pontes sintáticas onde a transcrição soa
  quebrada são aceitáveis, sempre como sugestão, nunca aplicadas sem o
  revisor.
- Qualquer alteração no texto oficial que não passe por uma pessoa.
- Conteúdo acessível a quem não foi convidado.
- Custo mensal que a SEF sinta (ordem de grandeza aceitável: até US$20/mês).

## 3. Usuários e papéis

- **Admin**: convida pessoas, define e altera papéis, faz tudo que os outros
  fazem, exclui definitivamente. O primeiro admin é criado por comando no
  servidor (`node ace admin <email>`), e só por ele se promove alguém a
  admin. Uma sessão de admin roubada não consegue criar outro admin (mesma
  regra do myjourney42).
- **Revisor**: envia áudios, revisa, aceita/rejeita sugestões, edita,
  aprova, edita metadados, cria links de compartilhamento.
- **Leitor**: lê, busca, ouve e exporta mensagens aprovadas.

Nenhum dado é sensível entre papéis (médium, espírito etc. são visíveis a
todos os convidados). Leitor só vê mensagens **aprovadas**; revisor e admin
veem todas.

## 4. Restrições

- Stack: **AdonisJS 7 full-stack** (escolha do autor, que domina a stack),
  templates Edge, JS sem framework no navegador, Postgres, Lucid, Vine,
  `@adonisjs/drive`, `@adonisjs/mail`, `@adonisjs/queue`, `@adonisjs/ally`.
  Referência de setup, arquitetura e visual:
  `/Users/f/Documents/code/gemlab/myjourney42` (README, CLAUDE.md,
  docs/wiki, docs/adr, resources/css/palette.css, config/queue.ts,
  config/mail.ts, app/controllers/invitations_controller.ts).
- Hospedagem: **Railway** (conta do autor, Hobby indo para Pro).
- Armazenamento: **S3** na conta AWS `sef-escriba` (<id-da-conta-aws>), membro da
  organização AWS do autor.
- Interface só em **pt-BR** (manter infraestrutura de i18n como no
  myjourney42, mas só o idioma pt-BR).
- Áudios típicos: 5 a 30 min, MP3/M4A/OGG/OPUS/WAV/AAC/MP4 vindos do
  WhatsApp ou gravador do celular, até ~60 min e ~100 MB por arquivo.
- Volume: ~4 a 8 mensagens por semana, ~500 min de áudio por mês.

## 5. Abordagens consideradas

O Claude não recebe áudio, só texto. Isso define as opções.

**A. Dois motores + Claude reconciliando (escolhida).** Motor primário
Whisper large-v3 via Groq (texto-base, marcação de tempo por trecho,
confiança por trecho). Motor secundário de outra família de modelos, que
também separa as falas (diarização). O Claude cruza as duas versões e produz
sugestões, trechos de baixa confiança, papéis das falas, trechos fora da
mensagem, título e temas. ~US$0,30 por mensagem. Automatiza o fluxo que o
autor já usa e aproveita o sinal mais útil: onde dois modelos independentes
discordam, vale ouvir.

**B. Um motor + Claude sozinho.** Mais simples, ~30% mais barato, mas o
Claude só tem o texto e a confiança do próprio motor. Perde o sinal de
discordância. Descartada.

**C. Whisper e diarização no próprio servidor (whisper.cpp + pyannote no
worker).** Controle total, mas lento em CPU, caro em GPU e trabalhoso de
manter, para um volume em que a API custa menos de US$5/mês. Descartada.

## 6. Modelo de domínio

- **Usuário**: nome, e-mail (do Google), avatar, papel, ativo/desativado.
- **Convite**: e-mail, papel (revisor ou leitor), token de uso único,
  expiração (7 dias), quem convidou, estado (pendente, aceito, revogado,
  expirado).
- **Reunião**: data (uma por dia). Criada automaticamente ao associar uma
  mensagem a uma data. Observações opcionais.
- **Mensagem**: pertence a uma reunião. Título (sugerido pelo Claude, editável;
  formato exibido "11/11/2026 · A autoridade cristã"), arquivo de áudio
  original, duração, status, campos opcionais de texto livre **doutrinador**,
  **médium**, **espírito comunicante** (aceita "um amigo", "um irmão" etc.),
  temas (etiquetas sugeridas pelo Claude, editáveis), ordem dentro da reunião,
  nome original do arquivo (guardado, não exibido em destaque).
- **Transcrição de motor**: resultado bruto de cada motor (primário,
  secundário), guardado como JSON imutável para reprocessar e auditar.
- **Segmento**: unidade do texto editável. Início/fim em ms, texto, fala
  (doutrinador, espírito comunicante, outro, indefinido), marcador "fora da
  mensagem", confiança.
- **Sugestão**: ligada a um segmento e a um intervalo do texto. Tipo
  (correção, baixa confiança, fala, fora da mensagem, início/fim da
  mensagem), texto original, texto proposto, motivo, estado (pendente,
  aceita, rejeitada, editada), quem decidiu e quando.
- **Versão**: instantâneo dos segmentos ao concluir uma edição. A versão
  aprovada é o texto oficial. Histórico consultável, com quem fez.
- **Link de compartilhamento**: token, mensagem, expiração, revogável, quem
  criou, quantas vezes foi aberto.
- **Glossário**: termos espíritas e nomes recorrentes (Kardec, perispírito,
  desobsessão...), editável por admin, enviado aos motores (quando aceitam
  prompt/vocabulário) e ao Claude.
- **Registro de auditoria**: envio, edição, aprovação, decisões sobre
  sugestões, convites, mudanças de papel, compartilhamentos.

### Status da mensagem
`enviada → processando → pronta para revisão → em revisão → aprovada`, mais
`falhou` (com motivo e botão "tentar de novo"). Uma mensagem aprovada pode
voltar para revisão (gera nova versão; a anterior continua no histórico).

## 7. Fluxos

### 7.1 Envio
- Revisor arrasta um ou vários arquivos (também pelo celular).
- Upload direto do navegador para o S3 por URL assinada (o container web não
  recebe o arquivo).
- Data da reunião: extraída do nome do arquivo quando vier do WhatsApp
  ("WhatsApp Audio 2026-11-11 at 20.00.54"), senão a data de envio; sempre
  editável no formulário antes de confirmar.
- Ao confirmar, cria-se a mensagem em `enviada` e enfileira-se o
  processamento.

### 7.2 Processamento (worker)
Encadeado em jobs, cada um idempotente e retentável:

1. **Preparar áudio**: ffprobe (duração), ffmpeg para mono 16 kHz em formato
   compacto aceito pelos motores. O original é sempre preservado.
2. **Transcrição primária**: Whisper large-v3 via Groq, com glossário no
   prompt. Gera segmentos com tempo e confiança. Ao fim, a mensagem já é
   legível e ouvível (o Escriba já substitui o serviço anterior aqui).
3. **Transcrição secundária** com diarização: motor escolhido no teste
   (ver 7.6).
4. **Reconciliação pelo Claude**: recebe as duas versões alinhadas por tempo,
   o glossário e as regras de fidelidade; devolve, em saída estruturada:
   sugestões, trechos de baixa confiança com leitura sugerida, papel de cada
   fala, trechos fora da mensagem, início/fim provável da mensagem, título e
   temas sugeridos.
5. Mensagem vai para `pronta para revisão`.

Falha em 3 ou 4 não bloqueia a leitura: a mensagem fica revisável só com a
transcrição primária e um aviso, com botão para reprocessar a etapa.

### 7.3 Revisão
Tela da mensagem em modo revisão:
- Texto em segmentos, com marcação de tempo opcional e rótulo de fala.
- Clicar em qualquer trecho toca o áudio daquele ponto; player fixo no rodapé
  (play, barra, velocidade, volume).
- Painel de sugestões ao lado (ou abaixo, no celular). Cada cartão: trecho
  atual, proposta, motivo, "ouvir", aceitar, rejeitar, editar.
- Aba "Escute estes trechos": baixa confiança e discordâncias, ordenados por
  tempo.
- Trechos fora da mensagem aparecem esmaecidos; aceitar a sugestão os exclui
  do texto oficial e das exportações (o áudio continua inteiro).
- Edição livre de qualquer segmento; localizar e substituir; dividir/juntar
  segmentos; descartar alterações;
  concluir edição (gera versão).
- Metadados editáveis: título, data, doutrinador, médium, espírito, temas.
- Aprovar: exige que não restem sugestões pendentes (ou confirmação explícita
  para descartar as pendentes). **Qualquer revisor aprova, inclusive quem
  enviou e corrigiu** (decisão do autor; é como funciona hoje). Não há etapa
  de "enviar para aprovação".
- **Um arquivo é uma mensagem** (regra da SEF). Não há fluxo para dividir uma
  gravação em várias mensagens.

### 7.4 Acervo
- Lista de mensagens agrupadas por reunião, mais recentes primeiro, com
  título, duração, status, temas.
- Busca de texto completo nas versões aprovadas (Postgres FTS, configuração
  portuguesa + unaccent), filtros por período, tema, médium, espírito,
  doutrinador, status.
- Página de leitura da mensagem aprovada, com player e clique-para-ouvir.

### 7.5 Exportação e compartilhamento
- Formatos: PDF, DOCX, ODT, TXT, SRT. Opções: com/sem marcação de tempo,
  com/sem rótulo de fala. Exporta a versão aprovada (revisor pode exportar o
  rascunho atual). Trechos fora da mensagem nunca entram. Sem marca d'água;
  cabeçalho com título, data da reunião e campos preenchidos.
- Baixar o áudio original.
- Link de compartilhamento (revisor/admin): página só leitura da versão
  aprovada com o áudio, sem login, com expiração (padrão 30 dias) e
  revogável. Não expõe e-mail de ninguém.

### 7.6 Teste dos motores (antes da fase de revisão)
Script/spike que roda 4 a 5 gravações antigas, para as quais existe a versão
corrigida pelos colaboradores, em cada candidato (Groq whisper-large-v3,
ElevenLabs Scribe, gpt-4o-transcribe com diarização, Deepgram) e mede taxa
de erro de palavras contra a versão corrigida, mais qualidade da diarização.
O resultado escolhe o motor secundário e confirma o primário. Os motores
ficam atrás de uma interface comum, para troca futura.

### 7.7 Importação do legado
Tamanho: ~50 gravações no serviço anterior do autor, mais um número
desconhecido (provavelmente dezenas a poucas centenas) de transcrições com
outros colaboradores, com repetições entre as fontes. Regra: um arquivo, uma
mensagem. Um colaborador mantém um projeto pessoal no Claude com mensagens,
que pode ser outra fonte.

Duas portas de entrada:

1. **Áudios do serviço anterior**: o autor baixa os áudios e os reenvia pelo
   fluxo normal (7.1). Passam pelo pipeline completo e ganham marcação de
   tempo e revisão.
2. **Importação em lote de textos** (DOCX/ODT/TXT/MD): envio de vários
   arquivos de uma vez. Para cada arquivo, o Claude sugere data, título,
   temas e campos opcionais a partir do texto e do nome do arquivo, e o
   sistema procura **duplicatas** no acervo por similaridade de texto
   (por exemplo `pg_trgm` sobre texto normalizado). Tudo cai numa fila de
   importação onde um revisor confirma cada item: importar como nova mensagem
   aprovada sem áudio, descartar como repetida, ou anexar a uma mensagem
   existente como "texto de referência corrigido" (usado na revisão e no
   teste dos motores; vira texto oficial só se o revisor decidir).

Mensagens sem áudio são exibidas como texto corrido, sem clique-para-ouvir.
As versões corrigidas pelos colaboradores servem de gabarito no teste dos
motores (7.6); para a fase 2 basta importar essas 4 a 5, uma a uma.

## 8. Autenticação e convites

- Login **com Google** (`@adonisjs/ally`), sem senha no início.
- Admin cria convite (e-mail + papel). O sistema gera um link de uso único.
  Até haver domínio de e-mail, o admin copia o link e envia pelo WhatsApp;
  depois, o convite também sai por e-mail (Resend).
- Ao abrir o link, a pessoa entra com Google. **O e-mail da conta Google
  precisa ser o do convite**, senão o convite não é aceito (impede repassar o
  link). A pessoa completa o perfil (nome de exibição; avatar vem do Google).
- Login de qualquer conta Google sem convite aceito é recusado.
- Admin pode desativar usuário (sessões encerradas) e reemitir/revogar
  convites.
- E-mail/senha ou link mágico ficam para depois, só se alguém não tiver conta
  Google.

## 9. Infraestrutura

| Peça | Escolha |
|---|---|
| Web | Railway, serviço `web` (Adonis HTTP) |
| Worker | Railway, serviço `worker`, mesma imagem, comando `queue:work`; tem ffmpeg |
| Banco | Railway Postgres |
| Fila | `@adonisjs/queue` com driver `database` (Postgres). Sem Redis |
| Áudios e exportações | S3 na conta `sef-escriba`, bucket privado, região `sa-east-1` (o navegador toca o áudio direto do S3 por URL assinada; latência menor para quem está no Brasil; custo irrelevante no volume) |
| Transcrição | Groq (primário) + motor secundário do teste |
| Revisão | Claude API, modelo `claude-opus-5-5` por padrão, configurável por variável de ambiente |
| E-mail | Resend, quando houver domínio; até lá transporte `log` (como no myjourney42) |
| Domínio | `escriba.sefpatobranco.org` (pendente com o responsável pelo DNS na Hostinger). Plano B: domínio próprio. Até lá, endereço `*.up.railway.app` |
| CI | GitHub Actions: typecheck, lint, testes |
| Deploy | Railway com deploy automático a partir de `main`; migrações antes de subir a nova versão |

Ambientes: um ambiente de produção no Railway e desenvolvimento local
(docker compose com Postgres; worker local ou fila `sync`). Sem staging por
enquanto.

### Custo mensal estimado

| Item | US$/mês |
|---|---|
| Railway (web + worker + Postgres) | ~8 a 10 de uso, coberto pelo crédito incluso no plano se a conta tiver folga |
| Transcrição (dois motores) | ~1 a 4 |
| Claude (~25 mensagens) | ~6 |
| S3 | centavos |
| Resend | 0 (plano gratuito) |
| **Total** | **~5 a 20** |

## 10. Segurança

- Só convidados; papéis verificados no servidor em toda rota (policies).
- Bucket S3: bloqueio de acesso público, criptografia padrão, versionamento
  ligado (protege contra exclusão acidental), CORS só para a origem do app.
  Usuário IAM dedicado com política restrita ao bucket; chaves só nas
  variáveis do Railway.
- Áudio servido apenas por URL assinada de curta duração.
- Sessão por cookie seguro, CSRF, rate limit em login, convites e
  compartilhamento.
- Promoção a admin só por comando no servidor.
- Registro de auditoria das ações relevantes (seção 6).
- Backups: backups do Postgres do Railway + dump semanal do banco para o S3
  (job agendado).
- Fornecedores: Groq, motor secundário, Anthropic e Resend recebem dados;
  pelas APIs, não usam os dados para treinar modelos. Documentar num ADR.
- Exclusão: revisor arquiva; só admin exclui definitivamente (banco e S3).
- Documentar um modelo de ameaças curto, como `docs/threat-model.md` do
  myjourney42.

## 11. Interface

- Estrutura e qualidade de acabamento inspiradas no myjourney42
  (componentes, tipografia cuidadosa, tokens de cor, tema claro/escuro). A
  SEF não tem identidade visual definida: cores e direção visual são livres,
  propostas nos mock-ups.
- **Portão de design**: mock-ups das telas principais (acervo/lista, envio,
  leitura, revisão, convites/usuários) aprovados pelo autor **antes de
  qualquer código de frontend**. Backend, infraestrutura e pipeline podem
  avançar antes disso.
- Funciona bem no celular, principalmente envio e leitura.

## 12. Fases (marcos)

0. **Fundação**: repositório, projeto Adonis, CI, deploy no Railway, S3,
   login Google, convites, papéis, comando de admin. Mock-ups aprovados.
1. **Transcrição**: envio múltiplo, pipeline com motor primário, lista,
   leitura com clique-para-ouvir, **editor básico de segmentos** (editar
   texto, localizar e substituir, descartar, concluir edição gerando versão),
   **aprovação simples**, exportação TXT/DOCX/SRT, renomear, excluir, baixar
   áudio. O modelo de segmentos, versões e status nasce aqui, não na fase 3.
   *Aqui o serviço anterior deixa de ser necessário.*
2. **Teste dos motores** (spike, 7.6), com a importação mínima das versões
   corrigidas usadas como gabarito.
3. **Revisão**: motor secundário + diarização, reconciliação pelo Claude,
   painel de sugestões, trechos para escutar, falas, fora da mensagem,
   editor completo, versões, status, aprovação, título e temas sugeridos,
   glossário.
4. **Acervo**: reuniões, metadados, busca e filtros, compartilhamento,
   PDF/ODT, importação do legado, e-mail de convite (se houver domínio),
   backups agendados.
5. **Estudo**: relações entre mensagens por tema, perguntas sobre o acervo
   com citação das mensagens de origem.
6. **Manuscritos**: transcrição de mensagens antigas a partir de fotos.

As fases 5 e 6 terão design próprio quando chegarem.

## 13. Decidido pelo autor
- Stack Adonis; Railway; conta AWS separada `sef-escriba`; nome Escriba e
  repositório `sef-escriba`.
- Abordagem A para transcrição e revisão.
- Revisão por sugestões aceitar/rejeitar, com lista de trechos de baixa
  confiança e leitura sugerida.
- Escriba é o acervo oficial.
- Título sugerido a partir do tema e da data; campos opcionais doutrinador,
  médium, espírito comunicante, texto livre.
- Falas: doutrinador e espírito comunicante; gravações podem conter
  conversa posterior e vozes de outras sessões, tratadas como "fora da
  mensagem".
- Nada sensível entre papéis.
- Mock-ups antes do frontend, com liberdade nas cores.
- Qualquer revisor aprova, inclusive o próprio transcritor.
- Um arquivo, uma mensagem.
- Acervo legado: ~50 no serviço anterior e outros com colaboradores, com
  repetições a detectar.

## 14. Decisões minhas (propostas, o autor pode corrigir)
- Três papéis (admin, revisor, leitor); leitor só vê aprovadas.
- Fila em Postgres, sem Redis.
- Login só com Google no início; e-mail do Google deve bater com o convite.
- Upload direto ao S3; bucket em `sa-east-1`.
- Claude Opus 5.5 como padrão da reconciliação.
- Link de compartilhamento expira em 30 dias por padrão.
- Interface só em pt-BR.
- Repositório na conta GitHub pessoal do autor, transferível para uma
  organização da SEF depois.
- Editor básico e aprovação simples já na fase 1, para o Escriba substituir
  o serviço anterior de fato; a fase 3 acrescenta sugestões, falas, dividir/juntar
  segmentos e o resto da revisão assistida.
- Um revisor por vez: abrir a revisão marca "Fulano está revisando"; outro
  revisor vê o aviso e pode assumir explicitamente (o anterior perde o
  rascunho não concluído só se não tiver salvo). Sem edição simultânea.
- Mock-ups feitos por mim como páginas HTML estáticas, com direção visual
  própria (o autor liberou criatividade nas cores), para ver no navegador;
  aproveitáveis como base dos templates Edge.
- Importação em lote com detecção de duplicatas e fila de confirmação
  (7.7) na fase 4; áudios do serviço anterior reentram pelo fluxo normal.
- Cliente OAuth do Google num projeto Google Cloud do autor. Enquanto não
  houver domínio próprio, o app fica em modo de teste do Google (até 100
  usuários adicionados à mão na lista de teste, suficiente para a SEF);
  publica-se quando `escriba.sefpatobranco.org` (ou o plano B) existir.

## 15. Deixado para quem constrói
- Bibliotecas de geração de PDF/DOCX/ODT.
- Alinhamento entre as duas transcrições (por tempo e texto) e o formato
  exato do prompt e do esquema de saída do Claude, desde que respeitem os
  anti-objetivos.
- Divisão do áudio em partes se algum motor tiver limite de tamanho.
- Esquema de tabelas, nomes de rotas, organização de pastas (seguir o
  myjourney42 quando houver dúvida).
- Estratégia de testes (Japa, como no myjourney42), com motores simulados
  por fixtures.

## 16. Pendências externas
- DNS de `sefpatobranco.org` (Hostinger): CNAME `escriba`, registros do
  Resend, renovação do domínio antes de 2027-01-19.
- AWS: atribuir acesso ao usuário no IAM Identity Center para a conta
  `sef-escriba`; criar alerta de orçamento.
- Reunir 4 a 5 gravações antigas com a versão corrigida, para o teste dos
  motores.
- Chaves de API: Groq, motor secundário, Anthropic.
