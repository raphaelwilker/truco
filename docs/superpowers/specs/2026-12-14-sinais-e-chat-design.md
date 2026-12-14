# Sinais entre parceiros e chat da mesa — design

## Intenção
No truco de mesa, parceiros combinam jogadas com sinais de rosto que os adversários não veem. O jogo hoje não tem isso. Queremos (1) sinais secretos entre parceiros e (2) um chat de texto aberto à mesa, usando o botão de chat do HUD, hoje desativado.

## Objetivos
- Um humano sinaliza ao parceiro "tenho a manilha deste naipe" (4 rostos). Só o parceiro recebe.
- O bot parceiro sinaliza sozinho, no início de cada mão, as manilhas que tiver. Vale no online e na partida local contra bots.
- Chat de texto visível a todos da sala, aberto numa janela (modal) pelo botão de chat, com badge vermelha de não lidas.

## Fora do escopo
- Sinais para cartas que não sejam manilhas (3, 2 etc.).
- Chat só do time (viraria canal secreto e tiraria o sentido dos sinais).
- Chat na partida local (os bots não conversam; o botão continua desativado, com a dica).
- Moderação, histórico persistente, contas.
- Aviso "Fulano demorou — o bot jogou" (pendência separada).

## Anti-objetivos (seria falha mesmo funcionando)
- Adversário receber ou deduzir um sinal (nem pela rede, nem em log, nem por estado).
- O motor de jogo ou o estado da partida ficarem misturados com conversa.

## Significado dos sinais
Os quatro rostos são as quatro manilhas: língua = ouros, beijinho = espadas, olhos arregalados = copas, piscadinha = paus (zap). A manilha muda a cada mão pela vira, então o sinal vale para a mão atual. O humano pode sinalizar qualquer rosto (inclusive mentindo). O bot só sinaliza o que tem de verdade.

## Abordagem escolhida (A) e alternativas
- **A (escolhida):** canal separado "conversa da mesa". Mensagens novas fora do estado da partida; o motor só ganha uma função pura.
- B: sinais/chat como eventos do jogo. Reaproveita o filtro por assento, mas mistura conversa com regra e complica a partida local. Descartada.
- C: só interface, sem servidor. Só funcionaria na partida local. Descartada.

## Desenho

### Motor (`@truco/engine`)
Função pura `manilhasNaMao(mão, vira)`: devolve os naipes das manilhas presentes na mão. Usada pelo servidor (bots online) e pela partida local.

### Protocolo (`@truco/protocol`)
- Cliente→servidor: `signal({ suit })` e `chat({ text })`, ambos com ack e código de falha estável.
- Servidor→cliente: `signal({ from: Seat, suit })` só ao parceiro; `chat({ from: Seat, name, text, at })` a toda a sala.
- Reconexão (`rejoin`) devolve as últimas 50 mensagens do chat (estado da sala, não da partida).

### Servidor (`@truco/server`)
- Validação: sala em partida; remetente humano conectado com assento; `suit` é um dos 4 naipes; `text` é string não vazia após trim, no máximo 200 caracteres, tratado só como texto.
- Limite por pessoa: 1 mensagem de chat por segundo; 1 sinal a cada 2 segundos (somam-se ao limite geral de mensagens por socket já existente).
- Sinal vai só ao assento parceiro (seat+2) quando ele é humano conectado; se o parceiro for bot, o servidor responde sucesso e não envia nada.
- Bot parceiro: no início de cada mão (depois de a mão ser distribuída), para cada assento controlado por bot cujo parceiro seja humano conectado, o servidor emite `signal` por naipe de manilha que o bot tenha, espaçados (~1,2 s entre si). Assento de humano caído, controlado temporariamente por bot, também sinaliza.
- Chat guardado em memória na sala (últimas 50), apagado com a sala. Nome de quem fala é o da sala.

### Cliente (`@truco/client`)
- Botão de chat do HUD (online): ativo, abre modal com lista de mensagens, campo de texto e botão enviar. Mensagens longas quebram linha; texto sempre renderizado como texto.
- Badge vermelha sobre o botão: conta mensagens de outras pessoas ainda não vistas (modal fechado). Mostra 1 a 8 e "+9" a partir de 9. Zera ao abrir o chat. Mensagens próprias não contam.
- Botão de sinais (novo, perto da mão do jogador, só online com parceiro humano): abre pequeno painel com 4 rostos (emoji do sistema: 😛 😚 😳 😉). Escolher envia e fecha. Desativado enquanto não for a vez de uma mão em andamento e quando o parceiro é bot.
- Recepção: o rosto aparece sobre o assento do parceiro por cerca de 3 s. Na partida local, o bot parceiro dispara o mesmo efeito, gerado localmente pela função do motor.
- A partida local não mostra chat.

## Restrições
- Segue o padrão do repositório: servidor autoritativo, códigos de falha estáveis, rate limits, TypeScript estrito, testes (vitest), revisão em dois passes antes do merge.
- Nada de HTML vindo de usuário; tamanho de mensagem limitado também em `maxHttpBufferSize` (já 10 KiB).

## Aberto para o construtor
Posição exata do botão de sinais e do rosto na mesa; textos de erro; detalhes do estilo visual do modal.

## Decisões minhas (para conferir)
- "+9" a partir de 9 (leitura literal de "chegue a 9"); 50 mensagens guardadas; 200 caracteres; limites de 1 s e 2 s; emoji do sistema em vez de rosto desenhado; sinal para parceiro-bot descartado em silêncio.
