# Truco Fase 2: sala privada com servidor autoritativo (design)

Data: 2026-12-13. Continua o desenho de `2026-12-12-truco-design.md` e a lista
`docs/superpowers/notes/2026-12-12-pendencias-fase2.md`.

## Intenção e porquê

O autor quer jogar Truco de verdade com amigos, cada um no seu celular ou
computador, antes de abrir para desconhecidos (fase 3). Por isso o **servidor é o
dono do jogo**: ele embaralha, valida cada ação e só entrega a cada jogador o que
ele pode ver. Ninguém consegue ver cartas alheias nem trapacear pelo navegador.

## Objetivos

- Criar sala com código curto, entrar por código, jogar a partida inteira em rede
  (2 contra 2) com as regras já implementadas (24 cartas, mão de onze, mão de ferro,
  truco, correr individual).
- Entrada por ordem: o criador é o assento 0; quem entra depois ocupa o próximo
  assento livre (1, depois 2, depois 3). Assentos 0 e 2 formam uma dupla; 1 e 3, a outra.
- O criador inicia a partida. Os assentos que sobrarem viram bots. Depois do início
  ninguém novo entra.
- Queda de conexão: um bot joga pelo assento até a pessoa voltar; ao voltar ela
  reassume.
- Cliente em GitHub Pages (já no ar), servidor Node + socket.io em hospedagem
  separada.

## Fora do escopo (não objetivos)

- Pareamento com desconhecidos, fila, ranking, contas e login (fase 3).
- Salvar partidas em banco de dados: as salas ficam na memória do servidor. Se ele
  reiniciar, as partidas em andamento se perdem (aceito pelo autor).
- Chat, espectadores, trocar de assento no meio da partida.
- Mudar regras do jogo. O `engine` continua com as regras atuais.

## Anti-objetivos (seria fracasso mesmo funcionando)

- Qualquer carta de outro jogador chegando ao navegador, inclusive em evento, estado
  ou log.
- Alguém assumir o lugar de outro só digitando o mesmo nome.
- A interface travar esperando resposta do servidor.

## Restrições

- TypeScript, monorepo npm existente; `@truco/engine` continua puro e consumido como
  fonte TS. Novo pacote `packages/server` (Node + socket.io).
- O plano gratuito de hospedagem do servidor pode "dormir" quando parado; a primeira
  conexão pode demorar alguns segundos.
- O cliente é estático em outro domínio: o servidor precisa liberar CORS para a
  origem do Pages.
- Navegador toca áudio só depois do primeiro clique (já tratado).

## Abordagens consideradas

- **A. Servidor dono da partida (escolhida pelo autor):** o servidor roda o `engine`
  por sala; o cliente envia ações e recebe visão + eventos filtrados. Trade-off:
  precisa de servidor ligado e salas em memória.
- **B. Cada navegador roda o jogo, servidor só repassa:** mais simples, mas expõe as
  cartas de todos na memória e permite alterar resultado. Descartada.
- **C. Como A, salvando salas em banco:** sobrevive a reinícios, mas exige banco e
  bem mais trabalho. Fica para a fase 3 se for preciso.

## Decisões do autor

- Servidor autoritativo (A).
- Entrada por ordem de chegada, completando os 4 assentos.
- Queda de conexão: bot assume temporariamente até a pessoa voltar.
- Fim da partida: revanche na mesma sala. O criador aperta "Jogar de novo" e começa
  outra partida com os mesmos jogadores nos mesmos assentos (sala volta de `finished`
  para `playing`, com placar zerado; tokens e assentos continuam valendo).
- Truco e mão de onze: qualquer humano conectado da dupla pode responder e vale a
  primeira resposta. Se um parceiro está caído, o bot dele só responde depois de
  cerca de 10 segundos sem resposta do parceiro conectado; se os dois humanos da
  dupla estão caídos, o bot responde sem espera.

## Decisões minhas (o autor pode corrigir)

- Criador inicia; vagas restantes viram bots; sem entrada depois do início.
- Reconexão por **token secreto de sessão** guardado no navegador (sessionStorage/
  localStorage), nunca só por nome. O servidor guarda o token só no seu lado e o
  entrega apenas à própria pessoa.
- O assento fica reservado para a pessoa durante a partida toda; enquanto ela está
  fora, o bot joga por ela. Se a pessoa que caiu é a criadora, a sala continua; o
  controle de "iniciar" só importa antes do início.
- Código da sala: 4 letras maiúsculas sem vogais confusas, gerado com aleatoriedade
  segura; salas vazias e sem conexões são apagadas após alguns minutos.
- Nome do jogador: texto curto (até 12 caracteres), sem validação além de limpar.
- Queda no lobby (antes do início): a pessoa que sai libera o assento; quem estava
  depois dela sobe uma posição, e o próximo a entrar ocupa o último. Se quem sai é o
  criador, o papel de criador passa para o assento 0 mais baixo que sobrou. Sala sem
  ninguém conectado é apagada após alguns minutos. `roomState` mostra o criador.
- O sorteio das cartas usa aleatoriedade criptográfica no servidor; testes seguem
  com semente (injeção de `Rng`/baralho).

## Arquitetura

### Servidor (`packages/server`)

- **Salas:** `Room` com código, 4 assentos (humano com token e estado de conexão, ou
  bot), partida do `engine` (`MatchState`) e fase da sala (`lobby` | `playing` |
  `finished`).
- **Ciclo da partida:** a mesma lógica do `LocalTransport` (agendar passo de bot,
  `nextHand` automático, resposta de aposta/onze pela dupla), movida para o
  servidor. Extrair essa lógica para um módulo reutilizável (por exemplo um
  `MatchRunner` no servidor ou no `engine`) em vez de duplicar.
- **Entrada de dados:** toda ação recebida é validada em tempo de execução
  (formato, assento ligado ao socket, `nextHand` só do servidor) e só então
  aplicada via `engine`. Ação ilegal recebe rejeição com motivo; nunca derruba o
  servidor.
- **Saída:** após cada ação ou passo de bot, o servidor envia a cada socket
  `{ view: viewFor(state, seat), events: eventos filtrados por filterEvent }`.
- **Queda e volta:** desconectar marca o assento como "bot temporário"; reconectar
  com o token devolve a visão atual completa e os eventos seguintes.

### Protocolo (socket.io)

Mensagens do cliente: `createRoom{name}`, `joinRoom{code,name}`,
`rejoin{code,token}`, `leaveRoom`, `startMatch`, `rematch`, `action{action}` (a ação
não leva `id`: a resposta vem no ack da própria mensagem). Toda mensagem do cliente
tem ack: `{ok: true, ...}` ou `{ok: false, reason}` (motivo em português). Os acks
substituem os antigos eventos `error` e `seatConnection`, que não existem.

Mensagens do servidor: `roomState` (código, fase, assento do criador, quem está em
cada assento e se está conectado em `seats[].connected`, mais `yourSeat`, o assento
de quem recebe, calculado por socket) e `update{view, events}`. O estado de conexão
de cada assento vive só em `roomState`. O token só aparece no ack de
`createRoom`/`joinRoom`, para o próprio dono.

Limites: 40 mensagens por segundo por socket (qualquer evento), 20 conexões
simultâneas por IP, 30 tentativas falhas de `joinRoom`/`rejoin` por minuto por IP,
500 salas no total (excedeu: ack de erro "servidor cheio"); sala de lobby sem
ninguém é apagada na hora.

### Cliente (`packages/client`)

- `NetworkTransport` implementa `GameTransport` conversando com o servidor; o
  `TableScene` recebe o transporte injetado (hoje cria `LocalTransport`).
- Telas novas: "Criar sala" e "Entrar na sala" no menu; **LobbyScene** mostrando o
  código, os 4 assentos e o botão "Iniciar" (só criador).
- **Perspectiva de assento:** tela e dupla relativas a quem olha
  (`screenSeat(seat, viewerSeat)`), em vez de "humano = assento 0".
- `GameTransport.send` passa a ter ack/rejeição; a comparação `JSON.stringify` com
  `view.legal` vira `isLegal` exportado pelo `engine`.
- URL do servidor configurável por variável de build, com padrão local em dev.

## Pendências obrigatórias herdadas (todas entram na fase 2)

Sorteio imprevisível com `Rng` injetável; validação de entrada no servidor (incl.
`fold` e `decideEleven`); ack de toda ação; perspectiva de assento; `elevenTeam` no
evento `handStarted`; transporte injetado no `TableScene`; exportar do `engine`
`WIN_SCORE`, `STAKE_LADDER`, `teamOf`, `partnerOf`, `sameCard`, `isLegal`.

## Testes e verificação

- `server`: testes unitários da sala (entrada por ordem, início, vagas viram bots,
  queda/volta) e de validação de ações, mais testes de integração com dois a quatro
  clientes socket.io reais em memória, incluindo: nenhuma carta alheia em nenhuma
  mensagem; ação ilegal rejeitada; reconexão com token certo e errado.
- `client`: testes da perspectiva de assento e do `NetworkTransport` com servidor
  falso; verificação manual/Playwright com 2+ páginas em uma sala real local.
- Fluxo de trabalho do autor: subagentes por tarefa, code review
  (requesting-code-review) e depois review clean-code, com correções entre eles.

## Deploy

- Cliente: GitHub Pages (já configurado). Servidor: Render, Fly.io ou Railway
  (escolha do construtor, plano gratuito); precisa de `PORT`, CORS para
  `https://raphaelwilker.github.io` e comando de start. O autor faz a conta e a
  conexão do serviço ao repositório; o construtor entrega scripts e instruções.

## Deixado ao construtor

Nomes de arquivos e eventos, aparência do lobby, tempos de espera de reconexão e de
limpeza de salas, detalhes de armazenamento do token no navegador, hospedagem exata
do servidor.
