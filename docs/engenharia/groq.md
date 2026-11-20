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
  passa da virada da hora. O limite do dia não vira em tempo: as mensagens além das 8 horas vão para `falhou`, e
  "tentar de novo" no dia seguinte resolve. Mandar o acervo antigo em lotes de até umas 8 horas por dia.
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
