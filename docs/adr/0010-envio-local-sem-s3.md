# 0010. Envio e leitura de áudio sem S3, em desenvolvimento e nos testes

Data: 2026-11-17. Situação: aceita.

## Contexto

Na produção, o navegador manda o áudio direto ao S3 por uma URL assinada e toca o áudio pelo mesmo caminho
([ADR 0006](./0006-audios-no-s3-por-url-assinada.md)); nenhuma rota do app recebe ou serve áudio (C15, C17 no
[modelo de ameaças](../threat-model.md)). O bucket ainda espera a AWS verificar a conta (issue #5), e os testes
rodam sem rede. O fluxo precisa funcionar inteiro antes disso, do navegador ao worker.

Opções: um MinIO no `docker-compose`, que imita o S3 mas não roda no CI; um disco falso só nos testes, que deixa o
desenvolvimento sem envio; ou rotas locais assinadas, que o disco `fs` do Drive já prevê
(`urlBuilder.generateSignedUploadURL` e `generateSignedURL` no flydrive).

## Decisão

- O app pede as URLs sempre pelo Drive (`getSignedUploadUrl`, `getSignedUrl`), sem saber qual disco está por trás
- Com o disco `fs`, as URLs apontam para duas rotas locais assinadas com a `APP_KEY`, com a mesma validade das do
  S3: `PUT /arquivos/local/*` grava e `GET /arquivos/local/*` lê, só sob `mensagens/`. Elas conferem a
  assinatura, o tamanho e o tipo assinados, como o S3 faria
- Essas rotas só são registradas quando o disco é `fs` e `NODE_ENV` não é `production`. Um teste garante que, com
  `NODE_ENV=production`, elas não existem, e o teste das rotas (C12) as trata como exceção nomeada
- Em produção sem S3, o envio fica desligado (C15): a tela explica que o armazenamento ainda não está pronto
- Os testes usam o disco `fs` num diretório temporário e exercitam o fluxo inteiro pelas rotas locais. O S3 de
  verdade só se verifica em produção, com `node ace storage:check` e um envio real, quando a issue #5 fechar

## Consequências

- O mesmo JavaScript de envio e o mesmo player funcionam nos dois discos
- A URL do S3 se gera sem rede, então um teste confere o que ela assina: `Content-Length` e `Content-Type` no PUT,
  sem checksum do corpo vazio, e o tipo e o `Content-Disposition` da resposta no GET. Para isso o PUT do S3 sai de
  `app/services/s3_urls.ts`, porque o presigner do SDK, sozinho, deixa o `Content-Type` de fora. Se o S3 aceita ou
  recusa um envio, e o CORS do bucket, não têm teste automático; a verificação em produção cobre, e a configuração
  de CORS fica em `docs/engenharia/aws.md`
- Um erro que registrasse as rotas locais em produção abriria o servidor ao envio de arquivos; por isso a condição
  é testada, e o modelo de ameaças cita esta ADR em C15
