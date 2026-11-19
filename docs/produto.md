# O produto

**Leia antes de** propor ou desenhar uma funcionalidade. As decisões de arquitetura e os porquês estão em
[`docs/adr/`](./adr/); a operação, em [`docs/engenharia/`](./engenharia/).

## Para quê

Toda quarta a Sociedade Espírita Fraternidade (SEF), de Pato Branco (https://sefpatobranco.org), realiza reuniões
mediúnicas, e as mensagens são gravadas no celular. Antes do Escriba, cada gravação passava pelo serviço anterior
(plano gratuito, 3 arquivos por dia), era corrigida à mão ouvindo de novo os trechos suspeitos e acabava com um
colaborador, sem um lugar oficial.

O Escriba transcreve, ajuda a revisar com sugestões e é o **acervo oficial** das mensagens. Sem fins lucrativos:
custo baixo é requisito.

**O diferencial é a revisão.** Duas transcrições independentes e o Claude reconciliando, entregando sugestões
pontuais que o revisor aceita ou rejeita, cada uma ligada ao trecho do áudio
([ADR 0003](./adr/0003-dois-motores-e-o-claude-reconciliando.md)).

## Objetivos

- Transcrever as gravações sem limite diário, com qualidade no mínimo igual à do serviço anterior
- Revisão assistida: sugestões de aceitar ou rejeitar, trechos de baixa confiança com leitura sugerida,
  identificação das falas, trechos fora da mensagem
- Editor de transcrição com clique-para-ouvir
- Acervo oficial: reuniões, mensagens, versões, status, busca
- Exportação em PDF, DOCX, ODT, TXT e SRT
- Acesso só por convite
- Mais adiante: relações entre mensagens, perguntas sobre o acervo, e transcrição de mensagens manuscritas antigas
  a partir de fotos

## Fora do escopo

- Gravar pelo microfone no navegador
- Tradução, ou qualquer idioma além do português
- Remoção de ruído por IA
- Integração com Office Online ou OneDrive
- App nativo: o site funciona bem no celular, e isso basta
- Outras instituições. O Escriba é da SEF

## Seria fracasso mesmo funcionando

- **Reescrever a mensagem.** A meta é transcrição fiel. A IA não muda estilo nem palavras onde o áudio é claro.
  Pontes sintáticas onde a transcrição soa quebrada são aceitáveis, sempre como sugestão, nunca aplicadas sem o
  revisor
- Qualquer alteração no texto oficial que não passe por uma pessoa
- Conteúdo acessível a quem não foi convidado
- Custo mensal que a SEF sinta: até uns US$ 20 por mês

## Papéis

| Papel | O que faz |
| --- | --- |
| **Admin** | Convida, define e altera papéis, desativa pessoas, exclui definitivamente, e tudo o que o revisor faz |
| **Revisor** | Envia áudios, revisa, edita, aprova, edita metadados, cria links de compartilhamento |
| **Leitor** | Lê, busca, ouve e exporta mensagens **aprovadas** |

- Nada é sensível entre os papéis: médium, espírito e doutrinador são visíveis a todo convidado. O leitor só não vê
  o que ainda não foi aprovado
- Admin só se cria por comando no servidor ([ADR 0004](./adr/0004-acesso-por-convite-com-google.md))
- **Qualquer revisor aprova**, inclusive quem enviou e corrigiu. É como a SEF trabalha; não há etapa de "enviar
  para aprovação"
- Um revisor por vez numa mensagem: abrir a revisão marca "Fulano está revisando"; outro revisor vê o aviso e pode
  assumir explicitamente. Sem edição simultânea

## O que entra

- Áudios de 5 a 30 minutos (até uns 60 minutos e 100 MB), em MP3, M4A, OGG, OPUS, WAV, AAC ou MP4, vindos do
  WhatsApp ou do gravador do celular
- Umas 4 a 8 mensagens por semana, uns 500 minutos de áudio por mês
- **Um arquivo é uma mensagem** (regra da SEF). Não há fluxo para dividir uma gravação em várias

## O domínio

- **Usuário**: nome, e-mail (do Google), avatar, papel, ativo ou desativado
- **Convite**: e-mail, papel (revisor ou leitor), token de uso único, validade de 7 dias, quem convidou, estado
  (pendente, aceito, revogado, expirado)
- **Reunião**: uma por data, criada ao associar a ela a primeira mensagem. Observações opcionais
- **Mensagem**: pertence a uma reunião. Título (sugerido, editável; exibido como "11/11/2026 · A autoridade
  cristã"), áudio original, duração, status, ordem na reunião, nome original do arquivo, temas, e os campos livres
  opcionais **doutrinador**, **médium** e **espírito comunicante** (aceita "um amigo", "um irmão")
- **Transcrição de motor**: o resultado bruto de cada motor, guardado como JSON imutável para reprocessar e
  auditar
- **Segmento**: a unidade do texto editável. Início e fim em ms, texto, fala (doutrinador, espírito comunicante,
  outro, indefinido), marcador de "fora da mensagem", confiança
- **Sugestão**: ligada a um trecho de um segmento. Tipo (correção, baixa confiança, fala, fora da mensagem,
  início ou fim da mensagem), texto atual, proposta, motivo, estado (pendente, aceita, rejeitada, editada), quem
  decidiu e quando
- **Versão**: instantâneo dos segmentos ao concluir uma edição, com autor. A versão aprovada é o texto oficial
- **Link de compartilhamento**: página só leitura da versão aprovada, com o áudio, sem login. Expira (30 dias por
  padrão), é revogável, conta as aberturas e não expõe o e-mail de ninguém
- **Glossário**: termos espíritas e nomes recorrentes (Kardec, perispírito, desobsessão), editável por admin,
  enviado aos motores e ao Claude
- **Auditoria**: envios, edições, aprovações, decisões sobre sugestões, convites, mudanças de papel,
  compartilhamentos

Status da mensagem: `enviada → processando → pronta para revisão → em revisão → aprovada`, mais `falhou` (com o
motivo e "tentar de novo"). Uma mensagem aprovada pode voltar para revisão; a versão anterior fica no histórico.

## Os fluxos

**Envio.** O revisor arrasta um ou vários arquivos, também pelo celular. O navegador manda o arquivo direto ao
S3 ([ADR 0006](./adr/0006-audios-no-s3-por-url-assinada.md)). A data da reunião vem do nome do arquivo quando é
do WhatsApp ("WhatsApp Audio 2026-11-11 at 20.00.54"), senão é a do envio; sempre editável antes de confirmar.

**Processamento**, no worker, em etapas que se pode repetir sem efeito duplicado
([ADR 0005](./adr/0005-fila-no-postgres.md)):

1. Preparar o áudio: duração, conversão para mono 16 kHz. O original fica intacto
2. Transcrição primária, com o glossário. A mensagem já é legível e ouvível aqui
3. Transcrição secundária, com separação das falas
4. Reconciliação pelo Claude: sugestões, trechos de baixa confiança, papel de cada fala, trechos fora da
   mensagem, início e fim prováveis da mensagem, título e temas
5. A mensagem fica `pronta para revisão`

Falha nas etapas 3 ou 4 não bloqueia a leitura: a mensagem fica revisável só com a transcrição primária, com um
aviso e um botão para reprocessar a etapa.

**Revisão.** O texto em segmentos; clicar num trecho toca o áudio daquele ponto, com um player fixo no rodapé.
Painel de sugestões ao lado (abaixo, no celular), cada uma com "ouvir", aceitar, rejeitar e editar. Uma aba
"Escute estes trechos" com as discordâncias e a baixa confiança, em ordem de tempo. Trechos fora da mensagem
aparecem esmaecidos e, aceitos, saem do texto oficial e das exportações (o áudio fica inteiro). Edição livre,
localizar e substituir, dividir e juntar segmentos, descartar, concluir edição (gera versão). Aprovar exige não
restar sugestão pendente, ou a confirmação explícita de descartá-las.

**Acervo.** Mensagens agrupadas por reunião, as mais recentes primeiro. Busca no texto das versões aprovadas
(português, sem acento), filtros por período, tema, médium, espírito, doutrinador e status. Página de leitura
com player e clique-para-ouvir.

**Exportação.** PDF, DOCX, ODT, TXT e SRT, com ou sem marcação de tempo e rótulo de fala. Exporta a versão
aprovada (o revisor pode exportar o rascunho). Trechos fora da mensagem nunca entram. Sem marca d'água; cabeçalho
com título, data e os campos preenchidos. O áudio original também se baixa.

**Acervo antigo.** Uns 50 áudios no serviço anterior do autor reentram pelo envio normal. As transcrições com os
colaboradores (dezenas a poucas centenas, com repetições) entram por importação em lote de DOCX, ODT, TXT e MD:
o Claude sugere data, título e temas, o sistema procura duplicatas por semelhança de texto, e um revisor confirma
cada item (nova mensagem aprovada sem áudio, repetida, ou texto de referência de uma mensagem existente).
Mensagem sem áudio é exibida como texto corrido.

## Interface

- Só em pt-BR, com as rotas em português
- O símbolo da SEF (as quatro mãos, do site https://sefpatobranco.org) no topo, na entrada e como favicon, em
  `public/img/`. É da SEF; não se altera nem se recolore
- Tema claro e escuro, tipografia cuidadosa, contraste AA. A direção visual está nos mock-ups aprovados, em
  [`docs/mockups/`](./mockups/)
- **Mock-up aprovado antes de código de frontend**, para toda tela nova
- Funciona bem no celular, principalmente envio e leitura

## Fases

0. **Fundação**: repositório, CI, deploy, S3, login com Google, convites, papéis, comando de admin, mock-ups
1. **Transcrição**: envio múltiplo, worker com o motor primário, lista, leitura com clique-para-ouvir, editor
   básico (editar, localizar e substituir, descartar, concluir gerando versão), aprovação simples, exportação
   TXT, DOCX e SRT, renomear, excluir, baixar o áudio. Segmentos, versões e status nascem aqui. *Aqui o
   serviço anterior deixa de ser necessário.* Antes dela: o [modelo de ameaças](./threat-model.md)
2. **Teste dos motores**: 4 ou 5 gravações antigas, já corrigidas, em cada candidato; mede a taxa de erro de
   palavras e a separação das falas, e escolhe o motor secundário
   ([ADR 0003](./adr/0003-dois-motores-e-o-claude-reconciliando.md))
3. **Revisão**: motor secundário, reconciliação pelo Claude, sugestões, trechos para escutar, falas, fora da
   mensagem, editor completo, título e temas sugeridos, glossário
4. **Acervo**: reuniões, metadados, busca e filtros, compartilhamento, PDF e ODT, importação do acervo antigo,
   e-mail de convite (se houver domínio)
5. **Estudo**: relações entre mensagens por tema, perguntas sobre o acervo citando as mensagens de origem
6. **Manuscritos**: transcrição de mensagens antigas a partir de fotos

As fases 5 e 6 terão desenho próprio quando chegarem.

## Pendências externas

- Domínio `sefpatobranco.com.br`, do autor, com o DNS no Cloudflare ([dns.md](engenharia/dns.md)): o app está em
  `escriba.sefpatobranco.com.br` e `privacidade@` já recebe. Para o e-mail de convite faltam os registros do Resend
- AWS: verificação da conta `sef-escriba` (só o CloudShell depende dela; a CLI local já cria e confere tudo); acesso
  pelo IAM Identity Center
- 4 ou 5 gravações antigas com a versão corrigida, para o teste dos motores
- Chaves de API: Groq, motor secundário, Anthropic
