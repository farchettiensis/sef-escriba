# Groq

A transcrição primária ([ADR 0001](../adr/0001-fornecedores-e-dados.md), B7, C21, C22). Só o `worker` tem a chave
(C29); o `web` recusa subir com ela em produção.

## Conta

- Organização **SEF Escriba** no [console da Groq](https://console.groq.com), separada da conta pessoal de quem a
  criou. Projeto `Default Project`.
- Plano gratuito, **sem forma de pagamento cadastrada**: a Groq não cobra nada, e os limites de uso do plano fazem o
  papel de teto de gasto (C22). Para o `whisper-large-v3`, em Settings → Limits, em 2026-11-19: 20 pedidos por
  minuto, 2 mil por dia, **7.200 segundos de áudio por hora e 28.800 por dia** (2 e 8 horas de áudio).
- Uma semana normal (umas 8 mensagens) fica longe disso. Um lote do acervo antigo passa das 2 horas por hora: a Groq
  responde 429, e o job espera 6, 12, 24 e 40 minutos entre as tentativas (`app/jobs/transcribe.ts`), o que sempre
  passa da virada da hora.
- Passadas as 8 horas do dia, a mensagem espera a cota voltar (#41), veja abaixo. Mesmo assim, mandar o acervo antigo
  em lotes de até umas 8 horas por dia: o que passa de 3 dias de espera vai para `falhou`.

## Quando a cota acaba

Os cabeçalhos de limite de uma resposta real do `whisper-large-v3` (200, em 2026-11-20):

```
x-ratelimit-limit-audio-seconds: 7200
x-ratelimit-remaining-audio-seconds: 7192
x-ratelimit-reset-audio-seconds: 4s
x-ratelimit-limit-requests: 2000
x-ratelimit-remaining-requests: 1999
x-ratelimit-reset-requests: 43.2s
```

Os de áudio são só da janela de uma hora (7.200 s). Os de pedidos são do dia (2 mil; 86.400 / 2.000 = 43,2 s de
reposição). **Nenhum cabeçalho fala dos 28.800 s de áudio por dia.** O 429 traz `retry-after`, e é ele que separa as
duas cotas: a espera da hora nunca passa de 1 hora.

- **Espera de até 1 hora** (`retry-after` ≤ 3.600 s), ou sem `retry-after` válido: cota da hora. O job lança, e a fila
  tenta de novo em 6, 12, 24 e 40 minutos, como sempre.
- **Espera de mais de 1 hora**: cota do dia. A mensagem continua em `processando`, com `messages.quota_wait_until` no
  horário pedido e `quota_wait_since` no início da espera. O job termina sem lançar: não gasta as tentativas da fila
  nem as 5 de "tentar de novo". A Groq não é chamada para ela antes do horário.
- A varredura de hora em hora (`app/services/sweep.ts`) põe as vencidas de volta na fila da transcrição, na ordem de
  envio. A mensagem volta até 1 hora depois de a cota zerar. Se a cota ainda não deu para todas, as que sobram esperam
  de novo.
- Aguardando há mais de 3 dias (contados da primeira espera), vai para `falhou`: "O serviço de transcrição ficou sem
  cota por mais de 3 dias. Tente de novo mais tarde."
- Excluir a mensagem tira ela da espera: a varredura e o job ignoram a lixeira. "Tentar de novo" limpa a espera.
- A espera é lida só do cabeçalho `retry-after` (segundos ou data HTTP), nunca do corpo (C23).

O formato do 429 por cota do dia não foi visto numa resposta real: gravar um exigiria esgotar a cota do dia da
organização. As fixtures `tests/fixtures/groq/erro_429_hora.json` e `erro_429_dia.json` têm os nomes e o formato
reais dos cabeçalhos, com valores montados. Quando aparecer um 429 do dia de verdade no log do worker (`groq recusou o
pedido`, com `status` e `waitS`), conferir se o `waitS` passou de 3.600 e corrigir a fixture se o formato for outro.
- Se um dia a conta passar para o plano Developer (pago), no mesmo dia: Settings → Billing → Limits, um limite mensal
  em dólares com alertas em 50%, 75% e 90%. Atingido o limite, a Groq recusa os pedidos até o dia 1º do mês seguinte.
  Atualizar C22 e esta página.

## Retenção zero

Settings → Data Controls, ligado em 2026-11-19:

- **Global ZDR**: ligado. A Groq não registra o que entra nem o que sai.
- **Inference APIs ZDR**: ligado junto pelo global. Sem ele, desde 15/10/2025 a Groq pode guardar entradas e saídas
  por até 30 dias para confiabilidade e conformidade.
- **Batch** e **Fine-tuning & LoRA Inference**: desligados pelo global. O Escriba não usa nenhum dos dois.

Não desligar. Quem desligar emenda a ADR 0001 e a ADR 0009.

## Chaves

- Uma chave para desenvolvimento, no `.env` local (`GROQ_API_KEY`). Nunca no repositório.
- Uma chave própria para o `worker` de produção, criada junto com o serviço no Railway (#27), só nas variáveis dele.
- Chaves separadas: revogar uma não derruba a outra. Vazou, revogar em API Keys e criar outra.

## Testar localmente

Com a chave no `.env`: `node ace serve` num terminal, `node ace queue:work` em outro, e enviar um áudio curto em
`/enviar`. Em um ou dois minutos a mensagem passa a `pronta`, com os segmentos no banco.
