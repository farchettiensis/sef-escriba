# 0009. Lacunas aceitas na Fase 1

Data: 2026-11-17. Situação: aceita.

## Contexto

O [modelo de ameaças](../threat-model.md) lista o que cada controle não impede. Conviver com uma lacuna exige uma
ADR. Estas são as da Fase 1, pesadas contra o tamanho do Escriba: umas dez pessoas, todas convidadas, e um custo
que a SEF não pode sentir.

## Decisão

Ficam aceitas, com o limite de cada uma:

- **Uma cópia do cookie de sessão vale até 2 horas sem uso** (T3, C5). Sair apaga o cookie daquele navegador, mas a
  sessão mora no próprio cookie, sem registro no servidor. Roubar o cookie exige acesso ao aparelho (é `HttpOnly`).
  Desativar a pessoa encerra todas as sessões dela no pedido seguinte. Mudar para sessão no banco resolveria, ao
  custo de uma tabela e uma consulta por pedido; fica para quando houver motivo
- **Uma URL assinada do S3 vale até expirar, no máximo 1 hora** (T16, C17), mesmo depois de quem a pediu sair, ser
  desativado ou rebaixado. A URL só sai depois da consulta de visibilidade e não é guardada
- **O que fica fora do alcance da exclusão** (T11, C24): o que a Anthropic (na Fase 3) guarda depois do envio, nos
  termos em vigor ([ADR 0001](./0001-fornecedores-e-dados.md)). A Groq não guarda nada: a retenção zero está ligada
  na organização desde 2026-11-19 ([groq.md](../engenharia/groq.md)). Ficam também as cópias mensais do banco, até serem descartadas, e as versões
  não correntes no S3, por 30 dias; e, na auditoria, os ids de quem agiu e o e-mail dos convites, este até a
  remoção dos dados da pessoa (C34)
- **A cópia do banco é mensal e manual** (T14, C30): entre uma cópia e outra se perde até um mês de trabalho,
  recuperável em parte pelos originais no S3. Uma cópia agendada fica para quando o acervo justificar o custo
- **O original regravado depois do preparo** (T7, C15). Até a URL de PUT vencer, no máximo 15 minutos depois de
  pedida, quem enviou pode regravar o original com o mesmo tipo e tamanho. Antes do preparo, o worker recusa o objeto
  trocado (ETag); depois, o convertido e a transcrição ficam com o áudio conferido, e só o download entrega o
  regravado. Esperar a URL vencer para preparar fecharia a janela ao custo de 15 minutos em todo envio
- **Uma falha do próprio decodificador do ffmpeg num formato da lista** (T6, C16). O worker abre só formatos de
  áudio da lista, sem rede e sem outros arquivos, e não tem o segredo do Google nem a `APP_KEY`; mas tem as chaves
  do S3, da Groq e do banco

## Consequências

- Cada lacuna é citada em **Lacuna por desenho** na ameaça dela
- Uma mudança que alargue um limite (sessão mais longa, URL mais longa, retenção maior) emenda esta ADR
