# 0001. Fornecedores e os dados que recebem

Data: 2026-11-15. Situação: aceita.

## Contexto

O Escriba guarda gravações e transcrições de reuniões mediúnicas da SEF, e os nomes e e-mails de quem tem acesso.
Não são dados sensíveis entre os papéis ([produto](../produto.md), "Papéis"), mas são da instituição, e cada
fornecedor que os recebe precisa estar escrito, com o que recebe e em que condições.

## Decisão

| Fornecedor | O que recebe | Desde | Uso para treino |
| --- | --- | --- | --- |
| **Railway** | O app, o banco inteiro (usuários, convites, transcrições, auditoria), os logs | Fase 0 | Hospedagem; não há modelo |
| **AWS (S3, `sa-east-1`)** | Os áudios originais e as exportações | Fase 0 (bucket), Fase 1 (áudios) | Armazenamento; não há modelo |
| **Google** | O login: o Google sabe que a pessoa entrou no Escriba. O Escriba recebe nome, e-mail e foto | Fase 0 | Não se aplica |
| **GitHub** | O código. Nenhum dado de produção | Fase 0 | Não se aplica |
| **Groq** | O áudio (convertido) e o glossário, para a transcrição primária | Fase 1 | Pela API, não usa os dados para treinar modelos. Retenção zero ligada na organização em 2026-11-19: não guarda entradas nem saídas ([groq.md](../engenharia/groq.md)) |
| **Anthropic** | O texto das transcrições e o glossário, para a reconciliação | Fase 3 | Pela API, não usa os dados para treinar modelos |
| **Motor secundário** (escolhido no teste da Fase 2) | O áudio (convertido), para a segunda transcrição e a diarização | Fase 3 | Condição de escolha: pela API, não treina com os dados |
| **Resend** | E-mail e link dos convites | Fase 4, quando houver domínio | Não se aplica |

- Antes de cada fase que liga um fornecedor novo, conferir os termos da API dele **naquela data** e atualizar
  esta tabela. O que vale é o termo em vigor, não o desta ADR
- Nenhum fornecedor recebe mais do que a tarefa dele exige: o motor de transcrição não recebe metadados (médium,
  espírito, doutrinador); o Claude não recebe áudio nem e-mails

## Consequências

- Trocar de fornecedor, ou acrescentar um, é uma emenda a esta ADR
- Um motor que treine com os dados enviados pela API fica fora da escolha da Fase 2, mesmo que seja o melhor
