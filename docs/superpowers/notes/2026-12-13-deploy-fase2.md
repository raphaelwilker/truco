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
2. Confirme as variáveis do serviço: `CORS_ORIGIN=https://raphaelwilker.github.io` (só a origem, sem barra final nem caminho), `NODE_ENV=production`, `TRUST_PROXY_HOPS=1` (ver "IP do cliente atrás do proxy"). O Render injeta `PORT` sozinho. Aceita várias origens separadas por vírgula. Opcional: `TURN_TIMEOUT_MS`, o prazo de um humano conectado para jogar ou responder truco/mão de onze antes de o bot jogar uma vez por ele: `0` (desliga) ou de `1000` a `60000`; padrão `30000`. O prazo é fixo por vez: cair e voltar não o renova, mas, se o parceiro de um humano cai durante o prazo do truco, a espera do parceiro (`PARTNER_WAIT_MS`) pode somar ao prazo. Opcional: `BOT_SIGNAL_SPACING_MS`, o intervalo entre os sinais de manilha do bot parceiro no início de cada mão: de `0` (desliga) a `60000`; padrão `1200`.
3. Espere o deploy ficar "Live" e abra `https://<seu-servico>.onrender.com/healthz`: deve responder `ok`.
4. **Obrigatório antes do próximo deploy do Pages.** No GitHub: Settings > Secrets and variables > Actions > aba **Variables** > New repository variable: nome `SERVER_URL`, valor `https://<seu-servico>.onrender.com` (sem barra final). É variável, não segredo. O workflow "Deploy GitHub Pages" agora **falha de propósito** (`::error::defina a variável de Actions SERVER_URL`) se ela estiver vazia ou não começar com `https://`: até você criá-la, nenhum deploy do Pages sai (nem o do jogo local).
5. Rode o workflow "Deploy GitHub Pages" (push em `master` ou Run workflow) para o build do cliente embutir `VITE_SERVER_URL`.

## Limitações do plano gratuito

- O serviço dorme após cerca de 15 minutos sem tráfego; a primeira conexão depois disso leva em torno de um minuto para acordar (o menu pode mostrar a mensagem de conexão falha; tente de novo).
- As salas ficam só em memória: reinício, novo deploy ou suspensão do serviço apagam todas as partidas em andamento. O cliente volta ao menu com aviso.
- Cotas de horas gratuitas do Render são limitadas por mês; confira no painel.

## IP do cliente atrás do proxy

O servidor limita conexões por IP (`ConnectionLimiter`, 20 por IP) e tentativas falhas de `joinRoom`/`rejoin` por IP. Cada proxy reverso **acrescenta** ao `x-forwarded-for` o endereço de quem falou com ele, então só os últimos valores (os acrescentados pelos proxies que controlamos) são confiáveis; tudo à esquerda pode ter sido escrito pelo cliente.

- `TRUST_PROXY_HOPS=N` (inteiro, padrão `0`): o servidor junta todas as linhas do cabeçalho, separa por vírgula e usa `lista[lista.length - N]`. Com `0`, ou se a lista tiver menos de `N` valores, usa o endereço TCP do socket.
- `render.yaml` usa `N=1` (um proxy do Render na frente). **Não há fonte oficial do Render confirmando isso** (o domínio `render.com` não era alcançável na sessão de implementação; fóruns da comunidade dizem que o proxy acrescenta ao cabeçalho sem descartar o valor do cliente).
- Pior caso sem fonte oficial: se houver mais proxies do que `N`, o servidor vê o IP de um proxy interno e o limite fica **estrito demais** (jogadores diferentes contam como o mesmo IP); **nunca fica forjável**, porque o valor usado é sempre um que um proxy nosso escreveu.

### Como confirmar N depois do deploy (passo manual)

1. No Render, adicione temporariamente a variável `LOG_CLIENT_IP=1` (o servidor passa a logar `conexão: ip=... x-forwarded-for=... peer=...` a cada conexão).
2. Descubra seu IP público (`curl -s https://ifconfig.me`).
3. Abra uma conexão socket.io com um valor forjado no cabeçalho:

   ```sh
   URL=https://<seu-servico>.onrender.com
   SID=$(curl -s "$URL/socket.io/?EIO=4&transport=polling" -H "X-Forwarded-For: 6.6.6.6" | sed 's/.*"sid":"\([^"]*\)".*/\1/')
   curl -s "$URL/socket.io/?EIO=4&transport=polling&sid=$SID" -H "X-Forwarded-For: 6.6.6.6" --data "40"
   ```

4. Nos logs do Render, a linha `conexão:` mostra o cabeçalho bruto (algo como `"6.6.6.6, <seu IP>, ..."`) e o `ip=` escolhido:
   - `ip=` igual ao seu IP público: `N` está certo.
   - `ip=` é um endereço interno (10.x, 172.16–31.x, 100.64.x): há mais proxies; aumente `N` até apontar para o seu IP.
   - `ip=6.6.6.6`: `N` grande demais (não deve acontecer com `N=1`); diminua.
5. Remova `LOG_CLIENT_IP` depois de confirmar.

## Token da sessão no localStorage (item 10, aceito)

O token secreto do assento fica em `localStorage` (`truco.session`). No GitHub Pages a origem é `https://raphaelwilker.github.io`, compartilhada por todos os repositórios Pages do mesmo usuário: qualquer outra página publicada nessa origem poderia ler o token. Aceitável, porque todas as páginas da origem são do mesmo dono e o token só vale para uma sala em memória (some ao reiniciar o servidor ou 5 minutos depois de a sala esvaziar). Se um dia o cliente for para um domínio próprio, o risco desaparece.

## Verificação local simulando produção

`NODE_ENV=production PORT=4010 CORS_ORIGIN=http://localhost:8099` no servidor, cliente com `VITE_SERVER_URL=http://localhost:4010` servido por `vite preview` em 8099: `/healthz` respondeu 200 `ok`; o handshake do socket.io com `Origin: http://localhost:8099` devolveu `Access-Control-Allow-Origin: http://localhost:8099`, com origem estranha não devolveu o cabeçalho; um `fetch` feito pela página em 8099 passou sem erro de console. O roteiro completo (`packages/client/scripts/online-check.mjs`) sobe o próprio servidor e não foi repetido contra esta configuração.
