# 0006. Áudios no S3, em São Paulo, por URL assinada

Data: 2026-11-15. Situação: aceita. O bucket existe desde a Fase 0; os áudios chegam na Fase 1.

## Contexto

Os áudios chegam a 100 MB. Quem envia e quem ouve está no Brasil, muitas vezes no celular. O app roda no
Railway, nos Estados Unidos.

## Decisão

- Bucket `sef-escriba-media`, em `sa-east-1`, na conta AWS `sef-escriba`, separada do resto da organização
- **O navegador envia direto ao S3** por URL assinada: o `web` não recebe o arquivo
- **O navegador toca o áudio direto do S3**, por URL assinada de curta duração. Nenhuma rota do app serve
  arquivos do disco
- Bucket privado: bloqueio de acesso público, criptografia padrão, versionamento ligado, CORS só para a origem
  do app
- Um usuário IAM só do app, com política restrita ao bucket; as chaves ficam só nas variáveis do Railway
- O original é sempre preservado; o áudio convertido para os motores é derivado
- Só admin exclui definitivamente. Com o versionamento, a versão anterior ainda se recupera

## Consequências

- Latência menor para quem ouve, e o `web` não precisa de memória nem de banda para os arquivos
- O app depende de `sa-east-1` estar liberada na política da organização ([aws.md](../engenharia/aws.md))
- Em desenvolvimento, sem as variáveis do S3, o Drive usa o disco local
