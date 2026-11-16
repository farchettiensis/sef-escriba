# AWS

**Leia antes de** mexer na conta da AWS, no bucket de áudios ou no usuário IAM do app.

A AWS guarda uma coisa só: **os áudios das reuniões e as exportações**, num bucket S3 em São Paulo. O app, o
banco e o worker ficam no Railway ([`deploy.md`](./deploy.md)). Por que assim: [ADR 0006](../adr/0006-audios-no-s3-por-url-assinada.md).

## A conta

| Conta | ID | Para quê |
| --- | --- | --- |
| **sef-escriba** | <id-da-conta-aws> | O bucket e o usuário IAM do app. Membro da organização AWS do autor |
| Management Account da organização | (a do autor) | Cobrança e as políticas da organização (SCPs) |

**Nada do Escriba fora da conta `sef-escriba`.**

## Roteiro de criação

Cada passo diz onde fazer e como conferir. Os comandos rodam no **CloudShell** da conta `sef-escriba` (o terminal
no rodapé do console). Conta nova: o CloudShell só abre depois que a AWS conclui a verificação da conta (até dois
dias). O CloudShell abre em outra região: todo comando no bucket leva `--region sa-east-1`.

### 1. Entrar na conta `sef-escriba`

Na Management Account: menu da conta, **Switch role**. Conta `<id-da-conta-aws>`, papel
`OrganizationAccountAccessRole`, nome de exibição `sef-escriba`. Conferir: o canto superior direito mostra
`sef-escriba` e o ID `<id-da-conta-aws>`.

> Pendência: atribuir acesso ao seu usuário no IAM Identity Center para esta conta. Enquanto
> isso, o Switch role resolve.

### 2. Conferir a região na política da organização

Na Management Account: AWS Organizations, Policies, Service control policies,
`<scp-de-regioes>` (anexada ao Root). O bloco `RegionFloor` precisa listar
`sa-east-1`. A política vale para toda conta da organização, inclusive a `sef-escriba`. **Tirar `sa-east-1` dali
corta o app do bucket.**

### 3. O bucket `sef-escriba-media`

```bash
B=sef-escriba-media; R=sa-east-1
aws s3api create-bucket --bucket $B --region $R --create-bucket-configuration LocationConstraint=$R
aws s3api put-public-access-block --bucket $B --region $R --public-access-block-configuration \
  BlockPublicAcls=true,IgnorePublicAcls=true,BlockPublicPolicy=true,RestrictPublicBuckets=true
aws s3api put-bucket-versioning --bucket $B --region $R --versioning-configuration Status=Enabled
aws s3api put-bucket-encryption --bucket $B --region $R --server-side-encryption-configuration \
  '{"Rules":[{"ApplyServerSideEncryptionByDefault":{"SSEAlgorithm":"AES256"}}]}'
aws s3api put-bucket-lifecycle-configuration --bucket $B --region $R --lifecycle-configuration \
  '{"Rules":[{"ID":"envios-incompletos","Status":"Enabled","Filter":{},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}}]}'
```

CORS: só `PUT`, só da origem do app, expondo o `ETag`. Troque `ORIGEM` pelo endereço do app (o
`*.up.railway.app` do serviço `web` até haver domínio; depois `https://escriba.sefpatobranco.com.br`):

```bash
aws s3api put-bucket-cors --bucket $B --region $R --cors-configuration '{"CORSRules":[{
  "AllowedOrigins":["ORIGEM"],"AllowedMethods":["PUT"],"AllowedHeaders":["content-type"],
  "ExposeHeaders":["ETag"],"MaxAgeSeconds":3000}]}'
```

| O quê | Como fica |
| --- | --- |
| Região | `sa-east-1` |
| Acesso público | os quatro bloqueios ligados. **Nunca se desliga**: o navegador lê e envia por URL assinada |
| Política do bucket | nenhuma, de propósito: quem acessa é o usuário IAM, pela política dele |
| Versionamento | ligado. Arquivo sobrescrito ou apagado guarda a versão anterior |
| Criptografia | SSE-S3 |
| Lifecycle | `envios-incompletos`: aborta envio em partes não concluído depois de 1 dia |
| CORS | só `PUT`, só da origem do app, expondo `ETag`. **Não é controle de acesso**: quem decide é a assinatura. `localhost` fica de fora: em desenvolvimento o app usa o disco local |

### 4. O usuário do app: `<usuario-iam-do-app>`

Sem acesso ao console, com uma política inline `midia-do-escriba`:

```bash
aws iam create-user --user-name <usuario-iam-do-app>
aws iam put-user-policy --user-name <usuario-iam-do-app> --policy-name midia-do-escriba --policy-document '{
  "Version":"2012-10-17",
  "Statement":[{"Sid":"MidiaDoEscriba","Effect":"Allow",
    "Action":["s3:PutObject","s3:GetObject","s3:DeleteObject"],
    "Resource":"arn:aws:s3:::sef-escriba-media/*"}]}'
aws iam create-access-key --user-name <usuario-iam-do-app>
```

- **`PutObject`** envia (inclusive em partes), **`GetObject`** lê e assina a leitura, **`DeleteObject`** é a
  exclusão definitiva do admin (spec, seção 10). Com o versionamento, um `DeleteObject` deixa só um marcador, e a
  versão anterior continua recuperável por quem administra a conta
- **A chave aparece uma vez.** Guarde no gerenciador de senhas e ponha nas variáveis do `web` no Railway
  (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET=sef-escriba-media`, `S3_REGION=sa-east-1`)
- **Trocar a chave**: criar a nova, pôr no Railway, publicar, e só então desativar e apagar a antiga

### 5. Orçamento

Na própria conta `sef-escriba`: Billing and Cost Management, Budgets, **Create budget**, custo mensal, US$ 5
(`sef-escriba-mensal`, criado em 15/11/2026). Alertas por e-mail a 85% e 100% do real e a 100% do previsto. Avisa,
não para nada.

### 6. Conferir

```bash
aws s3api get-bucket-location --bucket $B --region $R
aws s3api get-bucket-versioning --bucket $B --region $R
aws s3api get-public-access-block --bucket $B --region $R
aws s3api get-bucket-encryption --bucket $B --region $R
aws s3api get-bucket-lifecycle-configuration --bucket $B --region $R
aws s3api get-bucket-cors --bucket $B --region $R
aws iam get-user-policy --user-name <usuario-iam-do-app> --policy-name midia-do-escriba
```

E, com as variáveis já no Railway: `railway ssh --service web` e `node build/ace.js storage:check`. Esperado:
`armazenamento ok`.

## Como o app usa o bucket

- `config/drive.ts`: disco único `main`. Com `S3_BUCKET` definido, S3; sem, disco local em `storage/`. Meia
  configuração (bucket sem região ou sem chave) derruba o boot com o nome da variável que falta
- `serveFiles: false`: nenhuma rota serve arquivo do disco. O navegador toca e baixa por URL assinada de curta
  duração (Fase 1)
- Os testes nunca falam com o bucket: usam o disco local ou o fake do Drive
