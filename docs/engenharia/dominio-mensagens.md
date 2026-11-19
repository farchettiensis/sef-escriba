# Domínio das mensagens

Base da issue #17. Sem rotas ou worker nesta etapa. As regras de produto continuam em
[`../produto.md`](../produto.md); controles em [`../threat-model.md`](../threat-model.md), C13, C14, C18 e C19.

## Consultar e autorizar

`visibleMessages(user)` é o escopo único do acervo; `findVisibleOrFail(user, id)` confere UUID e devolve 404
para o que não é visível. Por padrão ninguém vê excluídas; a lixeira só aparece com `{ trash: true }`, e só
para admin, que então vê apenas as excluídas. Leitor vê as não excluídas com versão aprovada, inclusive as que
voltaram para revisão: continua lendo a versão aprovada enquanto o revisor corrige.

`canPerformMessageAction(user, action)` centraliza os papéis por ação, inclusive concluir edição e
reprocessar. Não substitui o escopo de visibilidade. As futuras rotas devem usar ambos e, para leitores,
carregar o texto por `approvedVersionId`, nunca pelos segmentos em edição.

## Estados

| De            | Para                    |
| ------------- | ----------------------- |
| `enviando`    | `enviada`, `falhou`     |
| `enviada`     | `processando`, `falhou` |
| `processando` | `pronta`, `falhou`      |
| `pronta`      | `em_revisao`            |
| `em_revisao`  | `aprovada`              |
| `aprovada`    | `em_revisao`            |
| `falhou`      | `enviada`               |

`transition(message, from, to)` altera somente status e data de atualização, com comparação do status no
banco. Usa a transação da instância, recusa mensagem excluída e informa conflito 409 se ninguém foi atualizado.
A transição não salva outros atributos pendentes. Aprovação grava em `approved_version_id` a versão de maior
número e transiciona na mesma transação; o banco não distingue reaprovar a versão anterior de aprovar a nova,
então essa regra é do serviço de aprovação. Reprocessamento de uma mensagem revisável terá seu fluxo definido junto
ao worker; não há transição direta para apagar uma revisão.

## Persistência

- Todos os ids são UUID; reunião tem data civil única e notas opcionais. Data do WhatsApp é `YYYY-MM-DD`
  ou `null`; quem chama escolhe o fallback e permite corrigir a data antes do envio.
- Áudio original é obrigatório nesta fase. Duração, convertido, falha, edição, exclusão e versão aprovada
  começam nulos. Posição começa em 0; posições de mensagens podem repetir, para permitir reordenação.
- Tamanho usa inteiro Postgres (cabe o limite de 100 MB e o driver devolve número). O domínio do envio fará
  a validação do limite e dos formatos. Contadores são inteiros não negativos.
- `attempts_today` vale para o dia em `attempts_on` (data civil em `America/Sao_Paulo`); contagem acima de
  zero exige a data. Quem conta compara e grava os dois num único UPDATE condicional: mesmo dia soma 1,
  outro dia volta a 1.
- Segmentos têm posição única por mensagem, tempos inteiros não negativos com fim a partir do início e
  confiança opcional de 0 a 1. Rótulos de fala e marcadores da Fase 3 ficam para essa fase.
- Transcrição bruta é única por mensagem/motor. Só `groq-whisper-large-v3` está habilitado. Repetição da
  etapa reutiliza esse bruto; a política de uma nova chamada fica com o worker.
- Versões têm número positivo único por mensagem e segmentos JSON em array. Não têm `updated_at`, assim
  como transcrições brutas. O modelo recusa salvar uma instância persistida e o banco recusa UPDATE. O banco
  também recusa apagar uma versão enquanto a mensagem existe; o histórico só sai na cascata da exclusão
  definitiva.
- O vínculo de aprovação usa FK composta: uma mensagem não pode aprovar uma versão de outra. A exclusão
  da mensagem remove segmentos, versões e transcrições em cascata. Reunião e autores continuam protegidos
  por FK; remoção de objetos e auditoria serão responsabilidade do serviço de exclusão.
- `draft_revision` está preparado para comparação e incremento transacional pelo futuro editor. Nenhum
  serviço de salvamento de edição foi antecipado nesta issue.
