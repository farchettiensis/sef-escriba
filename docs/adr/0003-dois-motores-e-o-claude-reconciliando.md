# 0003. Dois motores de transcrição e o Claude reconciliando

Data: 2026-11-15. Situação: aceita.

## Contexto

O Claude não recebe áudio, só texto. A revisão manual de hoje já faz, à mão, o que funciona: transcrever de novo
com outro modelo e comparar as duas versões. Onde dois modelos independentes discordam, vale ouvir de novo.

## Opções

- **A. Dois motores e o Claude reconciliando.** Primário: Whisper large-v3 pela Groq (texto, tempo e confiança por
  trecho). Secundário: um motor de outra família, que também separa as falas. O Claude cruza as duas versões.
  Uns US$ 0,30 por mensagem
- **B. Um motor e o Claude sozinho.** Uns 30% mais barato, mas o Claude só tem o texto e a confiança do próprio
  motor: perde o sinal de discordância
- **C. Whisper e diarização no próprio servidor** (whisper.cpp e pyannote no worker). Controle total, mas lento em
  CPU, caro em GPU e trabalhoso de manter, para um volume em que as APIs custam menos de US$ 5 por mês

## Decisão

**A.** O motor primário entra na Fase 1 e já substitui sozinho o serviço usado antes. O secundário é escolhido na Fase 2,
num teste com 4 ou 5 gravações antigas que já têm versão corrigida: taxa de erro de palavras contra a versão
corrigida e qualidade da separação das falas, entre Groq whisper-large-v3, ElevenLabs Scribe,
gpt-4o-transcribe com diarização e Deepgram. A reconciliação usa o `claude-opus-5-5` por padrão, configurável por
variável de ambiente.

- Os motores ficam atrás de uma interface comum, para trocar um sem mexer no resto
- O resultado bruto de cada motor é guardado imutável, para reprocessar e auditar
- O Claude devolve **sugestões**, nunca texto aplicado: fidelidade ao áudio vem antes de fluidez
  ([produto](../produto.md), "Seria fracasso mesmo funcionando")
- Falha no secundário ou no Claude não bloqueia a leitura: a mensagem fica revisável só com o primário

## Consequências

- Dois fornecedores de transcrição e a Anthropic recebem dados ([ADR 0001](./0001-fornecedores-e-dados.md))
- O custo cresce com o volume de áudio, não com o número de pessoas
