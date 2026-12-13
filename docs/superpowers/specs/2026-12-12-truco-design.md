# Truco (HTML5 + TypeScript + Phaser + socket.io): design

Data: 2026-12-12. Status: aguardando aprovação.

## Intenção e porquê

Recriar um jogo de Truco 2x2 em HTML5, inspirado em um jogo que o autor
já fez em Flash com servidor SmartFox. A referência visual é um print desse jogo
(mesa de feltro verde sobre madeira, três bots, painel lateral com rodadas,
"Valendo" e placar, botões Truco e Correr, ícones de som, ajuda e chat).
O jogo deve servir tanto para jogar em salas fechadas com amigos quanto, mais
tarde, com desconhecidos. As animações são importantes para o autor.

## Objetivos

- Jogo completo de Truco para 4 jogadores (2 duplas), jogável no navegador.
- Fase local com 1 humano e 3 bots, com regras completas.
- Multiplayer com servidor autoritativo (socket.io): o servidor embaralha, valida
  jogadas e decide o resultado. O cliente só desenha e envia intenções.
- Animações ricas: distribuição, jogada de carta, recolhimento da vaza, aumento de
  aposta (truco/seis/nove/doze), vitória da mão e da partida.
- Visual fiel à estrutura do print, com arte própria.

## Não-objetivos

- Contas, login, ranking persistente (o print mostra "válido para o ranking",
  mas isso fica fora do escopo inicial).
- Truco Mineiro ou outras variantes (o motor pode aceitar configuração depois).
- Aplicativo mobile nativo. O layout deve escalar, mas toque é bônus.
- Reaproveitar os assets do print (logo, avatares, cartas): é arte de terceiros.

## Anti-objetivos (seria um fracasso mesmo funcionando)

- Regras duplicadas no cliente e no servidor que divergem.
- O cliente conhecer cartas que não são dele (vazamento de mão no multiplayer).
- Animações que travam a jogada ou deixam o estado inconsistente.

## Restrições

- HTML5, TypeScript, Phaser para a renderização, socket.io para o multiplayer.
- Repositório único com três pacotes (workspaces): `engine`, `client`, `server`.
- Rede de desenvolvimento limitada: dependências vêm de registries públicos (npm).

## Abordagens consideradas

Renderização:

- A) DOM/CSS: mais rápido e texto nítido, mas animação limitada. Recusada pelo autor.
- **B) Phaser (Canvas/WebGL): escolhida pelo autor, por causa das animações.**
  Custo: placar, botões e chat são reconstruídos dentro do jogo.
- C) PixiJS + DOM: mais complexo do que o truco precisa agora.

Estrutura: pacote `engine` compartilhado, rodando no navegador na fase 1 e no
servidor nas fases seguintes (aceita pelo autor).

## Decisões do autor

- Jogo: Truco (baralho reduzido de 24 cartas, ver atualização de 2026-12-12 abaixo).
- Renderização: Phaser.
- Estrutura: `engine` + `client` + `server`.
- Arte: recriada, estilo próximo ao print.
- Fases: começar local; depois multiplayer (sala fechada e desconhecidos).

## Decisões minhas (marcadas para revisão)

1. **Ordem das fases:** (1) local com bots; (2) sala privada por código;
   (3) pareamento com desconhecidos. Motivo: a sala privada é mais simples e já
   valida servidor e socket.io; o pareamento precisa de fila, bots para vagas e
   tratamento de desconexão. O autor propôs o inverso para 2 e 3; ainda não confirmou.
2. **Regras adotadas:**
   - Baralho de 24 cartas (Q, J, K, A, 2, 3 nos quatro naipes; sem 4, 5, 6, 7, 8, 9 e 10).
   - Força das cartas, da menor para a maior: Q, J, K, A, 2, 3.
   - A carta "vira" define a manilha: é a carta seguinte na ordem acima (vira 3 dá manilha Q).
     Força das manilhas: paus > copas > espadas > ouros.
   - Cada mão vale 1 ponto; truco sobe para 3, depois 6, 9 e 12.
     Quem recebe um pedido pode aceitar, aumentar ou correr.
   - A partida vai até 12 pontos.
   - Empate (cangar): se a 1ª vaza empata, vence quem ganhar a 2ª; se a 2ª empata,
     vence quem ganhou a 1ª; se a 3ª empata, vence quem ganhou a 1ª;
     se todas empatam, ninguém pontua.
   - Mão de onze: a dupla com 11 pontos vê as cartas do parceiro e decide jogar
     ou correr. Correr dá 1 ponto ao adversário. Não há aumento de aposta.
   - Mão de ferro (11 x 11): ninguém vê as cartas e não há truco.
3. **Assentos:** o humano fica embaixo; o parceiro fica em frente (como Bot 3 no print);
   Bot 2 e Bot 4 são os adversários.
4. **Bots:** heurísticos e simples (jogam a menor carta que ganha a vaza, pedem
   truco com mão forte, blefam com baixa probabilidade). Dificuldade ajustável depois.
5. **Sala privada:** código curto de sala, 4 vagas, vagas vazias ocupadas por bots.
6. **Chat:** apenas na fase multiplayer; na fase 1 o ícone existe mas não faz nada.

## Arquitetura

- `packages/engine`: TypeScript puro, sem dependência de navegador ou Node.
  Contém baralho, embaralhamento com semente, estado da mão, validação das jogadas,
  aumentos de aposta, pontuação e a visão filtrada por jogador. Recebe uma ação e
  devolve o novo estado e uma lista de eventos para a tela animar.
- `packages/client`: Vite + TypeScript + Phaser. Cenas: menu, mesa, fim de partida.
  Consome os eventos do motor (local) ou do servidor (rede) por uma mesma interface
  `GameTransport`, para a mesa não saber de onde vêm os eventos.
- `packages/server` (fase 2 em diante): Node + socket.io. Salas, jogadores, bots,
  executa o `engine`, envia a cada jogador só a visão que ele pode ver.
- Testes: o `engine` tem cobertura forte (regras, empates, mão de onze, mão de ferro).
  O cliente é verificado manualmente e por capturas com Playwright.

## Deixado ao construtor

Escolha de bibliotecas de teste e de build, nomes dos arquivos, formato exato dos
eventos, tela de menu, sons, curva e duração das animações, política de reconexão.

## Perguntas em aberto para o autor

- Confirmar a ordem das fases (sala privada antes do pareamento).
- Confirmar as regras de mão de onze e mão de ferro, que variam entre mesas.

## Atualização (2026-12-12): baralho de 24 cartas

O jogo passa a se chamar apenas "Truco" e o baralho perde os ranks 4, 5, 6 e 7 (antes: 40 cartas, ordem 4 5 6 7 Q J K A 2 3). Agora são 24 cartas e a ordem é Q < J < K < A < 2 < 3; a manilha continua sendo a carta seguinte à vira, com volta do 3 para o Q. Ordem dos naipes da manilha inalterada. As 12 cartas distribuídas mais a vira continuam iguais, então o restante do motor não muda.

## Atualização (2026-12-12): correr individual

O jogador pode correr (sair da mão) a qualquer momento de uma mão normal, não só durante o truco. Só ele sai: as cartas que restam são descartadas e nunca reveladas (nem em eventos, nem em visões), os outros três continuam e o parceiro de quem correu joga sozinho pela dupla. Ação nova `fold` (evento `folded`, sem cartas); `respondBet` com `run` continua sendo a dupla inteira recusando um pedido. Não vale na mão de onze nem na de ferro, nem com pedido de aposta pendente. A vez e a vaza pulam quem correu; se os dois de uma dupla correm, a mão acaba e a outra dupla leva o valor em jogo. Bots nunca correm por conta própria.
