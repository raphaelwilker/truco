# Deploy da fase 2 (sala privada)

Cliente no GitHub Pages (`https://raphaelwilker.github.io`), servidor no Render. Os passos 1 a 5 são manuais (exigem a sua conta).

## Rodar tudo localmente

```sh
npm install
npm run dev -w @truco/server   # http://localhost:3001
npm run dev -w @truco/client   # http://localhost:5173
```

Em dev o cliente usa `http://localhost:3001` por padrão e o servidor libera CORS para `http://localhost:5173`.

## Passos manuais

1. No Render, crie um **Blueprint** apontando para este repositório (New > Blueprint). Ele lê o `render.yaml` da raiz: serviço web Node, plano `free`, build `npm ci`, start `npm run start -w @truco/server`, healthcheck `/healthz`. Alternativa sem Blueprint: New > Web Service com os mesmos comandos.
2. Confirme as variáveis do serviço: `CORS_ORIGIN=https://raphaelwilker.github.io` (só a origem, sem barra final nem caminho), `NODE_ENV=production`, `TRUST_PROXY=true`. O Render injeta `PORT` sozinho. Aceita várias origens separadas por vírgula.
3. Espere o deploy ficar "Live" e abra `https://<seu-servico>.onrender.com/healthz`: deve responder `ok`.
4. No GitHub: Settings > Secrets and variables > Actions > aba **Variables** > New repository variable: nome `SERVER_URL`, valor `https://<seu-servico>.onrender.com` (sem barra final). É variável, não segredo.
5. Rode o workflow "Deploy GitHub Pages" (push em `master` ou Run workflow) para o build do cliente embutir `VITE_SERVER_URL`. Sem `SERVER_URL` o build cai em `localhost:3001` e o menu mostra "Não foi possível conectar ao servidor".

## Limitações do plano gratuito

- O serviço dorme após cerca de 15 minutos sem tráfego; a primeira conexão depois disso leva em torno de um minuto para acordar (o menu pode mostrar a mensagem de conexão falha; tente de novo).
- As salas ficam só em memória: reinício, novo deploy ou suspensão do serviço apagam todas as partidas em andamento. O cliente volta ao menu com aviso.
- Cotas de horas gratuitas do Render são limitadas por mês; confira no painel.

## IP do cliente atrás do proxy (item aberto)

O servidor usa o primeiro (mais à esquerda) valor de `x-forwarded-for` para limitar conexões por IP (`ConnectionLimiter.clientIp`, 20 por IP).

Conclusão: **não consegui confirmar pela documentação oficial do Render**. O domínio `render.com` não era alcançável da sessão de implementação e a busca só achou fóruns e pedidos de recurso da comunidade, que relatam que o proxy do Render apenas acrescenta ao `x-forwarded-for` sem descartar o valor enviado pelo cliente. Se isso for verdade, o primeiro hop pode ser forjado por quem manda o cabeçalho, e o hop confiável seria o último acrescentado pelo proxy (e pode haver mais de um proxy na frente, o que não pude verificar). Não alterei o código por falta de fonte oficial: com `TRUST_PROXY=false` todos os jogadores compartilhariam o IP do proxy e bateriam juntos no limite de 20 conexões, pior do que o risco atual. Consequência prática: o limite por IP é só uma proteção contra abuso casual, não uma barreira de segurança (a autorização dos assentos usa o token secreto, não o IP). Para endurecer depois: confirmar na documentação do Render quantos proxies ficam na frente e passar a ler o hop contado a partir da direita.

## Verificação local simulando produção

`NODE_ENV=production PORT=4010 CORS_ORIGIN=http://localhost:8099` no servidor, cliente com `VITE_SERVER_URL=http://localhost:4010` servido por `vite preview` em 8099: `/healthz` respondeu 200 `ok`; o handshake do socket.io com `Origin: http://localhost:8099` devolveu `Access-Control-Allow-Origin: http://localhost:8099`, com origem estranha não devolveu o cabeçalho; um `fetch` feito pela página em 8099 passou sem erro de console. O roteiro completo (`packages/client/scripts/online-check.mjs`) sobe o próprio servidor e não foi repetido contra esta configuração.
