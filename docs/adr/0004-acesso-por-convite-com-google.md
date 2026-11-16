# 0004. Acesso só por convite, com login do Google

Data: 2026-11-15. Situação: aceita.

## Contexto

O acervo é da SEF e não pode ser lido por quem não foi convidado. Quem usa são trabalhadores da casa, quase todos
com conta Google. Ainda não há domínio de e-mail para mandar convites.

## Decisão

- **Login só com Google** (`@adonisjs/ally`), sem senha. Só conta com `email_verified`
- **Admin convida** com e-mail e papel (revisor ou leitor). O convite é um link de uso único, válido por 7 dias;
  o token é guardado só como hash SHA-256. Até haver domínio de e-mail, o admin copia o link e manda pelo
  WhatsApp; depois, o convite também sai por e-mail (Resend). Até lá o transporte de e-mail é `log`
- **O e-mail da conta Google precisa ser o do convite**, comparado depois de tirar espaços e passar a minúsculas.
  Isso impede repassar o link
- Conta Google sem convite aceito é recusada
- **Admin só por comando no servidor** (`node ace admin <email>`, e `--revoke`). Nenhuma tela promove alguém a
  admin: uma sessão de admin roubada não cria outro admin
- Desativar uma pessoa encerra o acesso dela no próximo pedido
- O cliente OAuth fica em modo de teste do Google (até 100 pessoas adicionadas à mão), até haver domínio próprio
  ([google.md](../engenharia/google.md))
- E-mail e senha, ou link mágico, só se alguém não tiver conta Google

## Consequências

- O Google sabe quem entra no Escriba ([ADR 0001](./0001-fornecedores-e-dados.md))
- Enquanto o cliente estiver em modo de teste, cada pessoa convidada também precisa entrar na lista de teste do
  Google
- Criar o primeiro admin exige acesso ao servidor (`railway ssh`)
