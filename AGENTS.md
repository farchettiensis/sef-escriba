# Escriba

App de transcrição, revisão e acervo das mensagens mediúnicas da SEF.
O produto, os papéis e as fases: `docs/produto.md`. Decisões: `docs/adr/`. Ameaças e controles:
`docs/threat-model.md` (cite os IDs nas PRs que cruzam uma fronteira). Para implementar ou revisar interfaces, consulte
o [guia de design](DESIGN.md).

## Verificação

Do mais rápido ao mais completo:

1. `npm run typecheck && npm run lint`
2. `npm test` (Japa, suites `unit` e `functional`, Postgres em processo via PGlite)
3. `npm run build`
4. CI no GitHub Actions (`.github/workflows/ci.yml`) roda os três acima nas PRs que mudam código e nos pushes
   diretos na `main` que publicam ([ADR 0008](docs/adr/0008-ci-por-escopo-e-push-direto.md)).

Nenhuma tarefa está pronta sem o passo 2 verde.

Para ver uma tela logada no navegador sem Google, em qualquer papel: `DEV_LOGIN=true` no `.env` e
`/dev/entrar` ([ADR 0011](docs/adr/0011-entrada-de-desenvolvimento.md)).

## Regras do projeto

- Node `26.12.1` em `.nvmrc`, `mise.toml` e `.tool-versions`; `engines.node >=26.0.0`.
- ESM, TypeScript estrito, imports por alias `#models/*`, `#services/*`,
  `#controllers/*`, `#middleware/*`, `#validators/*`, `#domain/*`, `#start/*`,
  `#config/*`, `#jobs/*`, `#tests/*`.
- Interface só em pt-BR. Rotas públicas em português (`/entrar`,
  `/convite/:token`, `/sair`, `/admin/convites`, `/admin/usuarios`).
- Papéis exatamente `'admin' | 'revisor' | 'leitor'`. Convite só cria
  `revisor` ou `leitor`. Admin só por `node ace admin <email>`.
- Convite: token de 32 bytes aleatórios em base64url, guardado só como hash
  SHA-256; expira em 7 dias; uso único.
- E-mail comparado normalizado (trim + minúsculas), sem outra normalização.
- Só aceita conta Google com `email_verified = true`.
- Nenhum segredo no repositório. `.env.example` com nomes e valores vazios.
- Bucket S3 privado; nenhuma rota serve arquivos do disco (`serveFiles: false`).
- Commits curtos `tipo(escopo): assunto`, sem linhas de autoria, sem travessão.
- Mudança só de documentação (`docs/**`, `*.md`) vai direto na `main`, sem PR: o CI não
  verifica documentação ([ADR 0008](docs/adr/0008-ci-por-escopo-e-push-direto.md)). Código passa por PR.

## Descrições de PR

Escreva para quem revisa a mudança sem conhecer a sessão: problema, comportamento final,
decisões técnicas, riscos e verificação relevante. Notas internas da sessão ficam na conversa,
nunca na PR: limpeza local, dados descartáveis, ids de teste, portas, caminhos temporários,
worktrees, gestão de processos e localização ou exclusão das notas de revisão. Antes de publicar
ou atualizar a descrição, remova esse conteúdo operacional.

## Infraestrutura

- Deploy no Railway, configuração em `.railway/railway.ts`: [docs/engenharia/deploy.md](docs/engenharia/deploy.md)
- S3 na conta AWS `sef-escriba`: [docs/engenharia/aws.md](docs/engenharia/aws.md)
- Login com Google: [docs/engenharia/google.md](docs/engenharia/google.md)
- Transcrição na Groq (retenção zero, chaves, limites): [docs/engenharia/groq.md](docs/engenharia/groq.md)
- Domínio, DNS no Cloudflare e o e-mail `privacidade@`: [docs/engenharia/dns.md](docs/engenharia/dns.md)
- Decisões: `docs/adr/`
