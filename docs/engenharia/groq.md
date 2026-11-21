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
- Se um dia a conta passar para o plano Developer (pago), no mesmo dia: Settings → Billing → Limits, um limite mensal
  em dólares com alertas em 50%, 75% e 90%. Atingido o limite, a Groq recusa os pedidos até o dia 1º do mês seguinte.
  Atualizar C22 e esta página.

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
reposição, o que indica um balde que se enche aos poucos). **Nenhum cabeçalho fala dos 28.800 s de áudio por dia.**
Dois sinais do 429, só de cabeçalhos, separam as duas cotas (`app/services/groq_client.ts`):

- **Espera de mais de 1 hora** (`retry-after` > 3.600 s): cota do dia. A espera da hora nunca passa de 1 hora.
- **Espera de qualquer tamanho, com a hora tendo folga para o áudio inteiro** (`x-ratelimit-remaining-audio-seconds`
  maior ou igual à duração do convertido): cota do dia, porque não foi a hora que recusou. Se a cota do dia também se
  enche aos poucos, o 429 dela pode pedir menos de 1 hora para um áudio curto.
- **Fora isso**, ou sem `retry-after` válido: cota da hora. O job lança, e a fila tenta de novo em 6, 12, 24 e 40
  minutos, como sempre.

Na cota do dia:

- A mensagem continua em `processando`, com `messages.quota_wait_until` no horário pedido e `quota_wait_since` no
  início da primeira espera. O job termina sem lançar: não gasta as tentativas da fila nem as 5 de "tentar de novo".
  A Groq não é chamada para ela antes do horário.
- A varredura de hora em hora (`app/services/sweep.ts`) põe as vencidas de volta na fila da transcrição, na ordem de
  envio. A mensagem volta até 1 hora depois de a cota zerar.
- As vencidas voltam todas de uma vez, e um lote passa das 2 horas de áudio por hora. Por isso, para a mensagem que
  já esperou, qualquer 429 com `retry-after` é espera de novo, inclusive o da hora: ela volta na varredura seguinte
  em vez de gastar as tentativas da fila. A cada hora passa o que cabe na cota, na ordem de envio. A mensagem que
  nunca esperou segue as tentativas de 6 a 40 minutos, como sempre.
- Nenhuma espera passa de 3 dias contados do início da primeira. Ainda aguardando depois disso, a mensagem vai para
  `falhou`: "O serviço de transcrição ficou sem cota por mais de 3 dias. Tente de novo mais tarde." A que já voltou
  para a fila e está sendo transcrita não é derrubada.
- Excluir a mensagem tira ela da espera: a varredura e o job ignoram a lixeira. "Tentar de novo" limpa a espera.
- Os dois sinais vêm só dos cabeçalhos (`retry-after` em segundos ou data HTTP), nunca do corpo (C23). Valor que não
  é um número finito de segundos vale como nenhum.

O formato do 429 por cota do dia não foi visto numa resposta real: gravar um exigiria esgotar a cota do dia da
organização. As fixtures `tests/fixtures/groq/erro_429_hora.json` e `erro_429_dia.json` têm os nomes e o formato
reais dos cabeçalhos, com valores montados. Quando aparecer um 429 de verdade no log do worker (`groq recusou o
pedido`, com `kind`, `waitS` e `hourLeftS`), conferir se a classificação bateu e corrigir a fixture se o formato for
outro.

## Primeiro áudio de produção (#27)

Em 20/11/2026, um áudio de 17 min 34,747 s produziu 154 segmentos. A Groq respondeu HTTP 200 em **6.169 ms
até os cabeçalhos**; do anúncio de início do worker ao log de transcrição concluída foram 18,146 s (inclui
conexão e consumo da fila; não há log do início exato do job). A resposta foi persistida uma vez, sem erro nem
espera por cota. Limites reais registrados pelo worker:

```
x-ratelimit-limit-audio-seconds: 7200
x-ratelimit-remaining-audio-seconds: 6146
x-ratelimit-reset-audio-seconds: 8m47s
x-ratelimit-limit-requests: 2000
x-ratelimit-remaining-requests: 1999
x-ratelimit-reset-requests: 43.2s
```

É uma observação de um áudio, não uma garantia de desempenho para lotes. Os cabeçalhos continuam sem informar
a cota diária de segundos de áudio. Registro também na [PR #60](https://github.com/farchettiensis/sef-escriba/pull/60).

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
