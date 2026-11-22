# Design do Escriba

Guia para implementar e revisar interfaces do Escriba. Consulte também [o produto](docs/produto.md).

## Identidade e temas

O Escriba é um acervo de mensagens para ler, ouvir e revisar. A direção visual é a de um caderno de atas. Use o símbolo original da SEF, superfícies de papel e folha, tinta de alto contraste e azul para ações. Reserve o grifo para passagens que exigem escuta ou decisão.

Use [tokens.css](public/css/tokens.css) como fonte para os dois temas. A tabela
mostra o valor claro e escuro quando o token muda.

| Uso | Tokens | Como aplicar |
| --- | --- | --- |
| Superfícies | `--papel` (#f3f4f1 / #151a22), `--folha` (#fff / #1d2430), `--folha-funda` (#e9ebe6 / #252d3a) | Fundo, painéis e campos, trilhas e áreas rebaixadas. |
| Texto | `--tinta`, `--tinta-suave`, `--tinta-fraca`, `--fora` | Texto principal, texto secundário, metadados e trechos fora da mensagem. Confira o par texto e superfície antes de reaproveitar uma cor. |
| Ações | `--azul` (#2d4a8a / #9db8ef), `--sobre-azul`, `--azul-forte`, `--azul-fundo` | Use o par azul e sobre-azul no primário, azul forte no hover e azul fundo no realce. |
| Grifo | `--grifo`, `--grifo-borda`, `--grifo-fraco` | Passagem que pede escuta ou decisão. |
| Situação | `--verde` e `--verde-fundo`, `--ambar` e `--ambar-fundo`, `--vermelho` e `--vermelho-fundo` | Aprovada, em processamento e falha ou ação destrutiva, respectivamente. Dê sempre um nome legível ao estado. |
| Contorno e foco | `--linha`, `--linha-controle`, `--foco` | Separe superfícies, contorne campos e mostre em qual controle o teclado está. |
| Tipografia | `--serifa`, `--sans`, `--t-xs` a `--t-2xl` | Literata para títulos e transcrição. Atkinson Hyperlegible Next para comandos, campos e metadados. A escala vai de 13 a 42 px na base padrão. |
| Acabamento | `--raio-campo`, `--raio-painel`, `--sombra-player`, `--luz-indigo`, `--luz-lima`, `--luz-sombra` | Raios de 6 e 10 px, sombra do player e opacidades da luz na entrada. |

A configuração inicial segue o sistema. O seletor de tema guarda a escolha
em `escriba-tema` no armazenamento local. [tema.js](public/js/tema.js) aplica
`data-theme="claro"` ou `data-theme="escuro"` antes da primeira pintura.
Confira contraste AA e foco visível em ambos, inclusive dentro de diálogos.
Use as classes de botão e campo de [app.css](public/css/app.css) como base.

## Acervo e envio

O título de cada mensagem abre a leitura. A linha mostra data e situação por extenso. Quem pode enviar encontra **Enviar áudios** no cabeçalho. Acrescente **Renomear** na própria linha para quem tem permissão. O formulário altera só o título e, ao salvar, atualiza a linha no lugar. No celular, permita que título e situação quebrem em linhas e evite rolagem horizontal.

Diferencie seleção local, transferência e processamento no servidor. Ao selecionar arquivos, mostre quantos estão prontos, como conferir a data e onde iniciar o envio. Mostre progresso e falhas por arquivo. Indique quando é seguro sair.

## Leitura, escuta e edição

Apresente a mensagem em parágrafos. Uma pausa relevante e o fim de uma frase são candidatos a quebra de parágrafo. O agrupamento é de apresentação e preserva texto, ordem e tempos originais. Uma frase pode atravessar vários segmentos do motor.

Cada trecho com áudio tem um alvo para escuta e indica de onde a reprodução começa, por exemplo **Ouvir a partir de 2:31**. Ofereça o mesmo gesto por teclado e toque. Destaque o trecho em reprodução e mantenha o player ao alcance durante a rolagem.

Na leitura, ponha os comandos junto ao título, antes do primeiro parágrafo.
Mostre as ações permitidas para aquele papel e aquela mensagem. Mantenha
**Sobre a mensagem** e as opções de exportação recolhidas até a pessoa pedir.
No celular, deixe os comandos quebrarem entre si. Confira com título longo e
todas as ações do revisor, com o player visível no rodapé.

**Editar transcrição** abre o editor. **Concluir edição** cria uma versão.
**Aprovar** torna uma versão concluída o texto oficial. A exportação oferece
**Word (DOCX)**, **Texto (TXT)** e **Legendas (SRT)**. Identifique a versão
aprovada ou o rascunho antes do download. DOCX e TXT admitem marcação de tempo
opcional. SRT inclui tempos sempre.

## Ações e confirmações

Use `.botao-primario` para a ação principal do contexto, como **Enviar áudios**
no Acervo e **Editar transcrição** na leitura do revisor. Use `.botao-secundario`
para ações que precisam de destaque menor e `.botao-discreto` para comandos de
apoio. Ações destrutivas pedem verbo específico e confirmação em
`.botao-perigo`. Mantenha o anel de `:focus-visible` e a ordem do teclado
coerente com a tela. Dê aos comandos usados por toque uma área de pelo menos
2,75 rem de altura sempre que couber no componente.

Use o [componente de confirmação](resources/views/components/confirmacao.edge)
em ações com um POST e uma consequência a confirmar. O diálogo identifica o
alvo pelo nome, explica o efeito e usa **Cancelar** e o verbo da ação. Abra
com foco em Cancelar. Escape e Cancelar devolvem o foco ao comando de origem.
Durante o envio pelo diálogo, aceite uma única confirmação. Sem suporte ao diálogo
modal ou com JavaScript desligado, a ação abre uma confirmação expansível.
Aponte a falha pelo fluxo de
erro da operação.

| Fluxo | Onde conferir | O que explicar |
| --- | --- | --- |
| Mover para a lixeira | Leitura, como revisor ou admin | A mensagem sai do acervo e um administrador pode restaurá-la. |
| Excluir de vez | Lixeira, como admin | O texto, as versões e os áudios são apagados. Explique a expiração das versões anteriores dos objetos. |
| Revogar convite | Convites, como admin | O link perde a validade. |
| Desativar | Pessoas, como admin | A sessão acaba, o acervo conserva as contribuições e o acesso pode ser reativado. |
| Remover dados | Pessoas, como admin, com o alvo desativado | Quais dados são apagados, o que fica com autoria anonimizada e a necessidade de novo convite. |

As confirmações dentro do editor já fazem parte do fluxo de revisão.
Aprovar, voltar para revisão, descartar alterações e voltar à transcrição
automática descrevem efeitos diferentes sobre rascunho, versão e texto
oficial. O envio usa um diálogo próprio quando a data precisa ser conferida.

## Como conferir

Use o [índice de alternativas](docs/mockups/fase-1-1/acoes/index.html) nos tamanhos
1280 × 900 e 390 × 844. Em cada tamanho, abra Acervo e Leitura e alterne o tema.
Os [mock-ups históricos](docs/mockups/index.html) registram decisões anteriores.

Em uma sessão local com [entrada de desenvolvimento](docs/adr/0011-entrada-de-desenvolvimento.md):

1. Como revisor, confirme **Enviar áudios** no cabeçalho. Role o Acervo e
   renomeie duas gravações seguidas. Ao salvar, confira a reunião, a ordem,
   a posição de rolagem e o foco no comando da linha. Experimente Escape e
   um título inválido.
2. Abra uma mensagem com versão aprovada e rascunho. Confira onde começa a
   transcrição com os painéis fechados. Exportar TXT com tempos, Word e SRT
   permite comparar os arquivos. Alterne a versão e confira o texto baixado.
3. Como leitor, abra a mesma mensagem. Confira a versão aprovada nas opções e
   nos arquivos e a disponibilidade do áudio original.
4. No diálogo de lixeira, confira o foco em Cancelar, use Tab, Escape e toque
   em Cancelar. Confira o retorno de foco. Em uma mensagem descartável,
   confirme uma vez, confira a Lixeira como admin e teste a restauração.
5. Para mudanças no envio, confira um lote de dois arquivos, o progresso por
   arquivo e o seletor no aparelho. Para mudanças na leitura, use uma mensagem
   longa nos dois temas e navegue por teclado e toque.

Para telas novas, siga a regra de aprovação de mock-ups em
[docs/produto.md](docs/produto.md).
