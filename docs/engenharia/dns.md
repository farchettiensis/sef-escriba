# Domínio e DNS

**Leia antes de** mexer no domínio `sefpatobranco.com.br`, num registro DNS ou no e-mail `privacidade@`.

| O quê | Onde |
| --- | --- |
| Registro do domínio | Registro.br, conta do autor. Só o registro e os servidores DNS ficam lá |
| DNS | Cloudflare, plano Free, conta do autor, desde 19/11/2026. Servidores `houston.ns.cloudflare.com` e `selah.ns.cloudflare.com` |
| E-mail recebido | Cloudflare Email Routing: `privacidade@` encaminha para o e-mail pessoal do autor |
| E-mail enviado | Resend, ainda não configurado ([ADR 0004](../adr/0004-acesso-por-convite-com-google.md)) |

**Registro novo vai no Cloudflare**, em DNS, Records. O painel de zona do Registro.br não vale mais.

## Os registros

| Nome | Tipo | Valor | Para quê |
| --- | --- | --- | --- |
| `escriba` | CNAME | `jgxukdxm.up.railway.app` | o app ([deploy.md](./deploy.md)) |
| `_railway-verify.escriba` | TXT | `railway-verify=…` | prova do domínio para o Railway |
| raiz | MX | `route1`, `route2`, `route3.mx.cloudflare.net` | e-mail recebido |
| raiz | TXT | `v=spf1 include:_spf.mx.cloudflare.net ~all` | SPF do Email Routing |
| `cf2024-1._domainkey` | TXT | `v=DKIM1; …` | DKIM do Email Routing |
| raiz | TXT | `google-site-verification=RoQ2bjpN…` | prova do domínio no Google Search Console, para a marca do login ([google.md](./google.md#marca-verificada)) |

- **`escriba` fica em DNS only** (nuvem cinza). Com o proxy do Cloudflare (nuvem laranja), o certificado do Railway
  quebra. Os ajustes de bots, IA e SSL/TLS do Cloudflare valem só para registro com proxy: não se aplicam ao app
- **Um SPF só na raiz.** Serviço novo que peça SPF na raiz (o Resend costuma pedir num subdomínio, `send`) entra na
  mesma linha, como mais um `include:`. Dois registros `v=spf1` invalidam os dois
- MX, SPF e DKIM do Email Routing são travados pelo Cloudflare: mudam por lá, em Email Routing
- **O TXT do Google não sai.** O Google confere de tempos em tempos; sem ele, o domínio deixa de estar comprovado e a
  marca do login pode cair. Ele mora na raiz ao lado do SPF, em linha própria: são registros diferentes. Entrou pelo
  Domain Connect (o Search Console pediu, o Cloudflare autorizou uma vez), não pelo painel

## E-mail `privacidade@`

Email Routing, `sefpatobranco.com.br`, Routing rules: `privacidade@sefpatobranco.com.br`, **Send to an email**,
destino o e-mail pessoal do autor (verificado em Destination addresses). Catch-all desligado: endereço inventado no
domínio não chega a ninguém. A política de privacidade (`/privacidade`) publica esse endereço; ele não pode parar.

Quem responde, responde do e-mail de destino: a pessoa vê esse endereço, não o `privacidade@`.

## DNSSEC

Ligado no Cloudflare (DNS, Settings) e publicado no Registro.br como DS: keytag `2371`, algoritmo 13, digest SHA-256
`9DC816D678CEADC57125AF5E6966728CD181692CF3B9D3CBD4C8F9A59691C728`.

**DS errado ou velho tira o domínio do ar** para os resolvedores que validam (Google, Cloudflare e a maioria). Por
isso:

- **Trocar de DNS** (sair do Cloudflare, ou voltar ao do Registro.br): primeiro tirar o DS no Registro.br, esperar
  `dig DS sefpatobranco.com.br @a.dns.br` voltar vazio, e só então trocar os servidores. No Registro.br, o botão
  **Utilizar DNS do Registro.br** troca na hora: não usar sem esse cuidado
- **O Cloudflare troca a chave**: ele avisa; o DS novo entra no campo DS2 do Registro.br antes de o antigo sair

Conferir, depois de qualquer mudança:

```bash
dig DS sefpatobranco.com.br @a.dns.br +noall +answer            # o DS publicado
dig CDS sefpatobranco.com.br @houston.ns.cloudflare.com +short   # o que o Cloudflare espera: tem de bater
dig TXT _railway-verify.escriba.sefpatobranco.com.br @1.1.1.1 +dnssec | grep flags   # "ad": validou
```
