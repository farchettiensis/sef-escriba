# Escriba

Toda quarta a Sociedade Espírita Fraternidade (SEF), de Pato Branco, realiza
reuniões mediúnicas, e as mensagens são gravadas no celular. Antes do Escriba,
elas passavam por um serviço online de transcrição com limite diário, eram
corrigidas à mão ouvindo de novo os trechos suspeitos e acabavam espalhadas
entre vários trabalhadores, sem um lugar oficial.

O Escriba transcreve, ajuda a revisar com sugestões e é o acervo oficial das
mensagens. O diferencial é a revisão: duas
transcrições independentes e o Claude reconciliando, entregando sugestões
pontuais que o revisor aceita ou rejeita, cada uma ligada ao trecho do áudio.

Em produção: https://escriba.sefpatobranco.com.br (acesso só por convite).

O produto: [docs/produto.md](docs/produto.md). Decisões: [docs/adr/](docs/adr/).

As referências a issues e PRs anteriores a dezembro de 2026 (`#N` nos documentos e no código, e
`farchettiensis/sef-escriba-legado#N` nos commits) apontam para o repositório de origem, que é privado.

## Como rodar

Requer Node 26.12.1 (`.nvmrc`, `mise.toml`, `.tool-versions`) e Docker.

```bash
npm install
docker compose up -d db
cp .env.example .env
node ace generate:key
node ace migration:run
npm run dev
```

O app abre em http://localhost:3333. O preparo e a transcrição dos áudios rodam no
worker, num segundo terminal: `node ace queue:work` (precisa do `ffmpeg` no PATH).

## Como testar

```bash
npm test            # Japa, suites unit e functional, Postgres em processo (PGlite)
npm run typecheck
npm run lint
```

Os testes não precisam do Docker: `bin/test.ts` sobe um PGlite e aponta
`DATABASE_URL` para ele.

## Licença

[GNU Affero General Public License v3.0](LICENSE).
