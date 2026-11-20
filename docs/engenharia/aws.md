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

Cada passo diz onde fazer e como conferir. Os comandos rodam em um de dois lugares:

- **A AWS CLI no seu computador**, com o perfil `sef-escriba` (passo 1). Funciona mesmo antes de a AWS concluir a
  verificação de uma conta nova. Foi assim que o bucket e o usuário foram criados
- **O CloudShell** da conta `sef-escriba` (o terminal no rodapé do console). Conta nova: só abre depois que a AWS
  conclui a verificação da conta (até dois dias)

Nos dois, todo comando no bucket leva `--region sa-east-1`.

### 1. Entrar na conta `sef-escriba`

**No console.** Na Management Account: menu da conta, **Switch role**. Conta `<id-da-conta-aws>`, papel
`OrganizationAccountAccessRole`, nome de exibição `sef-escriba`. Conferir: o canto superior direito mostra
`sef-escriba` e o ID `<id-da-conta-aws>`.

**Na CLI local** (AWS CLI 2.32 ou mais nova, por causa do `aws login`). Dois perfis no `~/.aws/config`: `<perfil-da-conta-de-gestao>`
é o seu login na Management Account; `sef-escriba` usa esse login para assumir o papel na conta do Escriba.

```ini
[profile <perfil-da-conta-de-gestao>]
region = sa-east-1

[profile sef-escriba]
role_arn = arn:aws:iam::<id-da-conta-aws>:role/OrganizationAccountAccessRole
source_profile = <perfil-da-conta-de-gestao>
role_session_name = escriba-cli
region = sa-east-1
```

```bash
aws login --profile <perfil-da-conta-de-gestao>          # abre o navegador: o mesmo login do console, escolha a Management Account
aws sts get-caller-identity --profile sef-escriba
export AWS_PROFILE=sef-escriba        # os comandos dos passos seguintes passam a valer na conta do Escriba
```

Conferir: o `get-caller-identity` mostra `"Account": "<id-da-conta-aws>"` e
`assumed-role/OrganizationAccountAccessRole/escriba-cli`. O `aws login` não grava chave de acesso permanente, mas
guarda em `~/.aws/login/cache` credenciais temporárias e um token que as renova: trate essa pasta como segredo. O
usuário root não assume papel: o login na Management Account precisa ser o que abre o **Switch role** no console. No
CloudShell, nada disso: ele já roda na conta aberta.

> Pendência: atribuir acesso ao seu usuário no IAM Identity Center para esta conta. Enquanto
> isso, o Switch role resolve.

### 2. Conferir a região na política da organização

Na Management Account: AWS Organizations, Policies, Service control policies,
`<scp-de-regioes>` (anexada ao Root). O bloco `RegionFloor` precisa listar
`sa-east-1`. A política vale para toda conta da organização, inclusive a `sef-escriba`. **Tirar `sa-east-1` dali
corta o app do bucket.**

O bloco `UsEast1Partitional` nega em `us-east-1` tudo que não está na sua lista de serviços globais. Desde
16/11/2026 o Support Center chama a API `support-console:*`, por isso `support-console:*` foi incluído na lista
em 20/11/2026. Sem ele, rascunhos de caso e avisos do Health somem do Support Center, e a AWS manda lembretes
por e-mail. Se a política for regerada, conferir se a entrada continua lá. A política está perto do limite de
5.120 caracteres das SCPs.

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
  '{"Rules":[
    {"ID":"envios-incompletos","Status":"Enabled","Filter":{},"AbortIncompleteMultipartUpload":{"DaysAfterInitiation":1}},
    {"ID":"healthcheck-versoes-antigas","Status":"Enabled","Filter":{"Prefix":"healthcheck/"},"NoncurrentVersionExpiration":{"NoncurrentDays":1}},
    {"ID":"healthcheck-marcadores-orfaos","Status":"Enabled","Filter":{"Prefix":"healthcheck/"},"Expiration":{"ExpiredObjectDeleteMarker":true}},
    {"ID":"versoes-nao-correntes-30-dias","Status":"Enabled","Filter":{},"NoncurrentVersionExpiration":{"NoncurrentDays":30}}
  ]}'
```

CORS: só `PUT`, só da origem do app, expondo o `ETag`. A origem é o `APP_URL` do serviço `web`,
`https://escriba.sefpatobranco.com.br`. O `*.up.railway.app` do `web` fica de fora: o login com Google volta para o
`APP_URL`, então ninguém envia áudio de lá. Se o `APP_URL` mudar, este CORS muda junto:

```bash
aws s3api put-bucket-cors --bucket $B --region $R --cors-configuration '{"CORSRules":[{
  "AllowedOrigins":["https://escriba.sefpatobranco.com.br"],
  "AllowedMethods":["PUT"],"AllowedHeaders":["content-type"],
  "ExposeHeaders":["ETag"],"MaxAgeSeconds":3000}]}'
```

Bucket criado em 18/11/2026. CORS relido em 20/11/2026 (#27): já correspondia exatamente à origem de produção
acima, sem regras adicionais; foi preservado, sem regravação. Lifecycle atualizado na mesma data: as duas regras
`healthcheck-*` foram acrescentadas à `envios-incompletos`, preservando também o tamanho mínimo padrão de
transição (`all_storage_classes_128K`). A releitura confirmou essas três regras, que evitam acumular para sempre
os resíduos do `storage:check`. Ainda em 20/11/2026 (#25), foi acrescentada e conferida a quarta regra,
`versoes-nao-correntes-30-dias`, descrita abaixo: ela expira também as versões não correntes de `mensagens/`.

| O quê | Como fica |
| --- | --- |
| Região | `sa-east-1` |
| Acesso público | os quatro bloqueios ligados. **Nunca se desliga**: o navegador lê e envia por URL assinada |
| Política do bucket | nenhuma, de propósito: quem acessa é o usuário IAM, pela política dele |
| Versionamento | ligado. Arquivo sobrescrito ou apagado guarda a versão anterior |
| Criptografia | SSE-S3 |
| Lifecycle | `envios-incompletos`: aborta envio em partes não concluído depois de 1 dia; `versoes-nao-correntes-30-dias`: expira versões não correntes em 30 dias. Em `healthcheck/`, versões não correntes expiram em 1 dia e marcadores órfãos são removidos |
| CORS | só `PUT`, só da origem do app, expondo `ETag`. **Não é controle de acesso**: quem decide é a assinatura. `localhost` fica de fora: em desenvolvimento o app usa o disco local |

### Ciclo de vida das versões (C24)

`versoes-nao-correntes-30-dias`, aplicada e conferida por leitura de volta em 20/11/2026 na conta
`<id-da-conta-aws>`, com o perfil `sef-escriba`:

```json
{
  "ID": "versoes-nao-correntes-30-dias",
  "Filter": {},
  "Status": "Enabled",
  "NoncurrentVersionExpiration": { "NoncurrentDays": 30 }
}
```

Esta é uma regra da configuração, não a configuração completa. **`put-bucket-lifecycle-configuration`
substitui todas as regras.** Antes de qualquer alteração, ler a configuração atual, juntar a nova regra às
existentes e revisar o JSON completo. Depois, ler de volta e comparar todas as regras. O comando do roteiro
acima serve para a criação inicial do bucket, não para reaplicar num bucket existente.

Foram preservadas `envios-incompletos`, `healthcheck-versoes-antigas` (expira versões não correntes de
`healthcheck/` em 1 dia) e `healthcheck-marcadores-orfaos` (remove marcadores sem versões restantes), além de
`TransitionDefaultMinimumObjectSize=all_storage_classes_128K`. A regra de 30 dias alcança o bucket inteiro;
no prefixo `healthcheck/`, a expiração de 1 dia continua sendo a mais curta.

Na exclusão definitiva, o app confirma primeiro a remoção das linhas e só então chama `DeleteObject` para o
original e o convertido. Uma tarefa de limpeza entra na mesma transação e roda após vencerem as URLs de
envio já assinadas, repetindo falhas do armazenamento. O worker precisa estar ativo para essa limpeza;
após esgotar as 10 repetições, é preciso reexecutar a tarefa falha na fila. As versões do S3 ficam não
correntes e expiram pelo ciclo de vida; não se concede `DeleteObjectVersion` ao app.

### 4. O usuário do app: `<usuario-iam-do-app>`

Sem acesso ao console, com uma política inline `midia-do-escriba`. Em 20/11/2026 (#27), a política foi
restrita de `sef-escriba-media/*` para `mensagens/*` e `healthcheck/*`, preservando as três ações e o restante
do documento. Leitura após a gravação confirmou o resultado. O usuário não tinha políticas gerenciadas nem grupos.
A simulação IAM com `aws:RequestedRegion=sa-east-1` confirmou as três ações permitidas nesses dois prefixos
e negadas em `backups/*`.

Antes de **qualquer alteração**, ler a política inline atual e o CORS atual, mostrar a diferença ao responsável
e montar o documento inteiro a partir do que já existe: `put-user-policy`, `put-bucket-cors` e `put-bucket-lifecycle-configuration` substituem o
respectivo documento completo. Preservar statements, condições e regras alheios ao ajuste. Os comandos de criação
abaixo são para uma conta nova, não para sobrescrever cegamente uma instalação existente:

```bash
aws iam create-user --user-name <usuario-iam-do-app>
aws iam put-user-policy --user-name <usuario-iam-do-app> --policy-name midia-do-escriba --policy-document '{
  "Version":"2012-10-17",
  "Statement":[{"Sid":"MidiaDoEscriba","Effect":"Allow",
    "Action":["s3:PutObject","s3:GetObject","s3:DeleteObject"],
    "Resource":["arn:aws:s3:::sef-escriba-media/mensagens/*",
      "arn:aws:s3:::sef-escriba-media/healthcheck/*"]}]}'
aws iam create-access-key --user-name <usuario-iam-do-app>
```

- **`PutObject`** envia (inclusive em partes), **`GetObject`** lê e assina a leitura, **`DeleteObject`** é a
  exclusão definitiva do admin (spec, seção 10). Com o versionamento, um `DeleteObject` deixa só um marcador, e a
  versão anterior continua recuperável por quem administra a conta
- O prefixo `mensagens/*` cobre originais e convertidos; `healthcheck/*`, a escrita, leitura e remoção de prova
  do `storage:check`. Não há `ListBucket` nem acesso a `backups/*`; o futuro backup usa identidade própria (C30).
- **A chave aparece uma vez, e o segredo sai na tela.** Rode o `create-access-key` num terminal só seu, nunca numa
  sessão de agente de IA, gravação de tela ou log de CI. Guarde no gerenciador de senhas e ponha nas variáveis do
  `web` e do `worker` no Railway (C29)
  (`S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_BUCKET=sef-escriba-media`, `S3_REGION=sa-east-1`)
- **Trocar a chave**: criar a nova, pôr no Railway, publicar, e só então desativar e apagar a antiga

### 5. Orçamento

Na própria conta `sef-escriba`: Billing and Cost Management, Budgets, **Create budget**, custo mensal, US$ 5
(`sef-escriba-mensal`, criado em 15/11/2026). Alertas por e-mail a 85% e 100% do real e a 100% do previsto. Avisa,
não para nada.

### 6. Conferir

```bash
B=sef-escriba-media; R=sa-east-1
aws s3api get-bucket-location --bucket $B --region $R
aws s3api get-bucket-versioning --bucket $B --region $R
aws s3api get-public-access-block --bucket $B --region $R
aws s3api get-bucket-encryption --bucket $B --region $R
aws s3api get-bucket-lifecycle-configuration --bucket $B --region $R
aws s3api get-bucket-cors --bucket $B --region $R
aws iam get-user-policy --user-name <usuario-iam-do-app> --policy-name midia-do-escriba
aws iam list-access-keys --user-name <usuario-iam-do-app>
aws s3api get-bucket-policy --bucket $B --region $R
aws iam get-login-profile --user-name <usuario-iam-do-app>
```

Esperado: a tabela do passo 3, a política do passo 4 e uma chave só, `Active`. `get-bucket-policy` responde
`NoSuchBucketPolicy` e `get-login-profile` responde `NoSuchEntity`: sem política no bucket e sem console para o
usuário, de propósito.

E, com as variáveis já no Railway:

```bash
railway ssh --service web -- node build/ace.js storage:check
```

Esperado: `armazenamento ok (s3, bucket <nome>, <região>)`, com o nome e a região configurados.
Em desenvolvimento sem S3: `armazenamento ok (disco local)`. Em produção com disco local, o comando
falha com código 1 e informa que o S3 não está configurado. O comando grava, lê e apaga um arquivo em
`healthcheck/`; qualquer falha, inclusive na exclusão, termina com código 1, sem anunciar sucesso. Com o
versionamento, a versão não corrente fica até a limpeza pelo lifecycle após 1 dia, e o marcador órfão é removido.

## Como o app usa o bucket

- `config/drive.ts`: disco único `main`. Com `S3_BUCKET` definido, S3; sem, disco local em `storage/`. Meia
  configuração (bucket sem região ou sem chave, ou região/chave sem bucket) derruba o boot com o nome da variável que falta
- `serveFiles: false`: nenhuma rota serve arquivo do disco. O navegador toca e baixa por URL assinada de curta
  duração (Fase 1)
- Os testes nunca falam com o bucket: usam o disco local ou o fake do Drive
