# Protocolo e compatibilidade

Referências: APK com.altamino.amino.master 3.4.33730 (somente leitura; hashes em APK-SOURCE.json), código público altamino/api (07c5b54) e altamino/websocket (7fcd897). Código público consultado como referência de contratos, sem copiar o servidor para este projeto.

## Correções de contrato

- API: https://service.altamino.top/api/v1, scopes /g/s e /x{ndcId}/s.
- Autenticação exige NDCAUTH **e AUID** depois do login. SID e AUID não são intercambiáveis.
- Assinatura: prefixo 0x19 + HMAC-SHA1 dos **bytes HTTP UTF-8 reais**, conforme SignatureProcessor.Validate. Reproduzir cegamente o UTF-8 modificado JNI ou Sig.big do APK era incorreto para esse servidor, especialmente em emoji e payload grande.
- Device ID foi comparado com um vetor ARM64 e aceito pela validação pública do serviço.
- Histórico pagina com o cursor opaco paging.nextPageToken (base85 no serviço), não com start.
- ACK 101 só confirma assinatura da conversa; não contém o tipo da chamada. channelType vem de thread.extensions e dos eventos 111.
- Erros WS podem chegar em o.exception, inclusive em frame 113 ou em uma resposta esperada. Não tratar como sucesso.

## Tempo real e mídia

WS em ws1/2/3.altamino.top com signbody=DEVICE|TIMESTAMP e cabeçalhos de sessão. Assinatura da conversa 100→101; participantes 105→102; saída 103→104; tipo 108→109; papel 112→113; ping 116→117; credencial 200→201.

Correção baseada no APK: `classes.dex` contém `X-Kioraa-RTC` e `livekit/1`, e `classes6.dex` contém `rtc.kioraa.xyz`. O cabeçalho é o padrão do cliente Android e deve ser reproduzido. Teste real em 14/12: sinalização anunciou 6 usuários/2 apresentadores, mas Agora conectado retornou zero usuários/faixas; portanto a conexão Agora não comprovou interoperabilidade. LiveKit usa `singlePeerConnection:false` para compatibilidade com a ponte. Não inventar credenciais nem converter tokens entre provedores.

A credencial é identificada pelo formato: token Agora 006 fornece appId/channelUid/channelName; JWT é encaminhado à ponte LiveKit em wss://rtc.kioraa.xyz. O validador de mídia continua sendo o provedor, não a leitura local dos campos do token. Nenhum token RTC é retransmitido em SSE.

Tipos de sala: voz 1, avatar/live 3, vídeo 4, projeção 5. Audiência 2 é usada na entrada automática. Apresentador 1 só é solicitado após confirmação. Microfone/câmera não são ligados na conexão nem na promoção.

## Aprovação

vvChatJoinType é lido novamente no servidor ao solicitar participação. Tipos 2/3 exigem autorização para não organizadores. Fila 138→139, cancelamento 136→137; evento 130 registra uma aprovação autenticada e de curta duração. Aceitar exige pedido pendente para a mesma sala/comunidade. Papel 1 continua sujeito à autorização do serviço. Evento 128 remove publicação e volta a audiência. O cliente nunca muda vvChatJoinType para obter acesso.

## Eventos do chat

101 entrada; 102 saída; 104–106 alteração visual; 107/108/109/114 início de voz/vídeo/live/projeção; 110/111/112/115 encerramento; 113 descrição; 116 organizador. Mensagens apagadas não têm mídia reproduzida.

## Áudio gravado e projeção

Voz usa type=2/mediaType=110, mediaValue e extensions.duration em segundos. AAC/M4A pode não existir no Chromium integrado: fallback autenticado converte por pipe para WAV, corrige comprimentos RIFF e move o índice de M4A em memória quando necessário. Não salva áudio privado nem aceita URL arbitrária para conversão.

Playlist 122→119, atualização 120→121. YouTube usa /media/youtube/{videoId} do serviço, com estados pending/ready/failed; não acessa endpoints internos do worker. A projeção publica mídia real por RTC, mas ainda requer teste com o Android.

## Validação

Login e mensagens reais em tempo real foram confirmados pelo usuário. Os testes automatizados cobrem contratos e arquivos sintéticos de áudio; não substituem verificar chamadas, aprovação cruzada e projeção com participantes reais. Não afirmar paridade completa enquanto isso não for comprovado.

## Erros de captura e transporte

`could not establish pc connection` é um erro de transporte PeerConnection/ICE do LiveKit, não evidência de bloqueio de microfone. Permissões são distinguidas por `NotAllowedError`/`PERMISSION_DENIED`, ausência por `NotFoundError`, dispositivo ocupado por `NotReadableError`, constraints por `OverconstrainedError`. Não refletir mensagens brutas do SDK que possam conter token/SDP. Falha ao publicar fecha a captura local; reconectar não ativa dispositivos nem promove audiência.


## Revisão do GitHub público — 14/12/2026

Fontes verificadas novamente (mesmos commits públicos da revisão anterior):
- [websocket/handlers/call.py](https://github.com/altamino/websocket/blob/7fcd897693325ae655be51d1827d2eea84aeaa68/handlers/call.py): `_member_payload` marca todos os apresentadores com `isHost`; isso não distingue o organizador.
- [websocket/helpers/wsobjs.py](https://github.com/altamino/websocket/blob/7fcd897693325ae655be51d1827d2eea84aeaa68/helpers/wsobjs.py): saída 107 envia `channelUid=0`, UID real no perfil; encerramento 115 tem motivo 6 quando não há apresentador.
- [websocket/helpers/native_protocol.py](https://github.com/altamino/websocket/blob/7fcd897693325ae655be51d1827d2eea84aeaa68/helpers/native_protocol.py): escopo comunidade/chat, aprovação e eventos de playlist.
- [api/routers/chats.py](https://github.com/altamino/api/blob/07c5b54e4ea78b3eddce7466cf07d8aadae98d8f/routers/chats.py): contratos de threads, permissões, mídia e preferências.
- [docker-compose](https://github.com/altamino/docker-compose/tree/9f0ea4b667c9bfb03a3ced949de5cc5c4ea38008) e [apps](https://github.com/altamino/apps/tree/2102ae0d1f055f76d55253c4a4c3a404b0d5aac3): não fornecem a ponte LiveKit/TURN usada pelo APK. O código público de chamadas continua emitindo Agora. Ausência aqui não prova configuração do serviço em produção.

Correções no frontend, sem reiniciar backend:
- Organizador real tem prioridade sobre a flag genérica de host. Sem perfil do organizador, só usa flag de host se única; múltiplas flags não elegem a primeira pessoa.
- Presença 106/107 usa UID antes de channelUid e não considera identificadores ausentes como pessoas iguais.
- Eventos com ndcId respeitam a comunidade. Sem ndcId, ainda precisam do threadId exato. Evento de saída sem alvo não derruba outra sala.
- Fim de sala 115/118 ou 111 com channelType zero desconecta intencionalmente, limpa áudio/verde e preserva motivo do serviço em vez de sobrescrevê-lo como falha ICE. Encerramento durante connect impede confirmação tardia ou tentativa TURN posterior.
- Retorno de credencial após rebaixamento só altera a mesma instância de chamada, não uma sala aberta depois.

Limitação atual: usuário voltou a relatar falha ICE mesmo apenas ouvindo. Foi adicionada tentativa limitada de relay TURN fornecido pelo próprio LiveKit, sem servidores externos, captura ou troca de provedor. Isso ainda não comprova recepção real nem resolve a causa de rede. Testes automatizados validam contratos, não conectividade Android/produção.


## Limite de tentativas na entrada

A sequência automática normal + TURN + renovação de credencial multiplicava
a espera em falhas. A entrada agora faz uma única tentativa, sem repetição
inicial interna do SDK (`maxRetries:0`), com budgets de 10 s para WebSocket
e 10 s para PeerConnection. São limites por etapa de mídia, não promessa de
tempo total (sinalização AltAmino/credencial e limpeza são etapas separadas).
TURN fica como tentativa explícita na sala e vai diretamente ao relay,
usando apenas servidores/credenciais entregues pelo serviço.
Não há renovação automática após fracasso inicial. Recuperação limitada só
permanece para queda de conexão já estabelecida; não mascara remoção do serviço.
Essas alterações removem espera acumulada, mas não comprovam causa ou solução
da queda periódica relatada.


## Diagnóstico RTC local e sanitizado

O código `RTC-ICE` sozinho é uma classificação ampla, não prova expiração de
credencial nem determina a causa da queda. `rtc-diagnostics.js` observa eventos
reais de sinalização/transporte e consulta getStats sem alterar as conexões.
Usa eventos internos do engine/PCTransport da versão travada em package-lock;
se esses eventos mudarem, o diagnóstico pode ficar indisponível, nunca inventado.

A interface mostra estados ICE/PeerConnection/negociação de RX e TX, confirmação
do join de sinalização, contagens de candidatos, relays, pares e pacotes de áudio.
Histórico limitado a 12 eventos em memória, sem timers/polling, gravação em
disco, telemetria ou envio ao servidor. Não exporta SDP, endereço IP, URL TURN,
tokens, identificadores de candidato/participante, SSRC, mídia ou mensagens.
O estado anterior ao teardown é preservado porque o SDK pode fechar os PCs antes
de rejeitar connect. O resumo acompanha erros; o histórico fica nos controles
da sala, em “Diagnóstico local da conexão”. Isso é instrumentação, não correção
ou validação da causa da falha.


## Negociação ociosa após join autenticado

Diagnóstico real observado: signal=joined, RX/TX new/new/stable,
zero candidatos locais/remotos, pares e pacotes. Isso não comprova
bloqueio de firewall ou credencial expirada: não houve progresso observado
da negociação de mídia.

Na versão JS 2.26.3, RTCEngine.join só chama negotiate inicialmente se
!subscriberPrimary ou fastPublish. No modo subscriber-primary sem esses
flags o SDK aguarda a oferta remota. A inspeção do APK identificou o cliente
Android 2.29.0 e a mesma família de condições no engine ofuscado
h40.invokeSuspend/t40.l; não demonstra que toda audiência Android negocia
proativamente.

rtc-handshake.js é uma hipótese de compatibilidade estritamente condicionada:
após SignalConnected, apenas se o manager for subscriber-primary,
needsPublisher=false e ambos os PCs continuarem new/stable, solicita uma
única engine.negotiate por transporte. O SDK cria/negocia seus canais de dados,
sem captura, publicação de mídia, mensagens fictícias, SDP artesanal ou mudança
de token/papel. Não interfere com oferta recebida, fastPublish, conexão em curso
ou single-PC. A confirmação depende do próximo teste real, não dos testes
unitários. O diagnóstico registra client-offer/client-offer-error e a topologia
para verificar se a condição foi encontrada.
