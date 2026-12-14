# Faixa de chamada do APK — 3.4.33730

Solicitação: reproduzir a organização da captura fornecida pelo usuário, sem participantes ou destaque de fala simulados.

## Fontes extraídas

`apk-layouts/fragment_voice_chat.xml`, `sr_live_user_container.xml`, `sr_recycler_presenter_item.xml`, `item_voice_presenter_cell.xml`, `item_voice_presenter_cell_pair.xml`, `user_avatar_layout_mini_nobadge.xml`. Dimensões resolvidas de `resources.arsc` em `apk-call-dimens.json`; métodos DEX relevantes em `apk-layouts/call-details.txt`.

- Faixa superior: 64 dp, margens verticais 5/10 dp.
- Miniaturas: 34 dp; faixa de lista de 44 dp; contador com largura de 34 dp e ponto de 8 dp.
- Avatar: retrato ocupa 78% do contêiner, sem selos na miniatura.
- Grade de apresentadores: coluna = 0,316 × largura útil; altura = 0,85 × largura da coluna. Avatar ocupa 55% da célula. Nick de 11 dp, altura reservada de 20 dp.
- `findHost` consulta `ChannelUser.isHost` entre os apresentadores. O organizador real do chat é o fallback (`hostUserForChatThread`); não escolher o primeiro falante como anfitrião.
- A lista superior recebe apresentadores e audiência, removendo o anfitrião já destacado. A grade mostra os apresentadores.
- `UserSpeakingView.setVolumeLevel`: nível zero oculta o destaque. O verde não é acionado por papel, presença ou entrada.
- Cor `avatar_stroke_speaking`: `#98FF27`; ponto `pure_green_oval`: `#00FF00`; etiqueta “AO VIVO”: `#5ED700`, raio de 5 dp.
- Selo “Anfitrião”: branco, texto preto de 8 dp, raio de 2 dp.
- Ícone de entrada: `ic_rtc_join_audio.png` original, registrado no manifesto de 102 recursos.

## Implementação

`NativeCallHeader.tsx` desenha essa faixa acima das mensagens, sobre o wallpaper existente. Não possui outro player nem instancia conexão RTC.

O `CallPanel` existente permanece montado: continuam os mesmos elementos de áudio e a conexão LiveKit em modo de dois PeerConnections, que o usuário confirmou funcionando. O verde vem de `RoomEvent.ActiveSpeakersChanged`, `isSpeaking` e publicação de áudio não mutada; para o adaptador Agora opcional, vem do evento real `volume-indicator`. Não usa relógio, fala aleatória ou áudio sintético.

Organizador, usuários e papéis vêm dos perfis/sinalização reais. A audiência não vira apresentador. A cor só é exibida com transporte conectado. Silêncio, mute, saída e desconexão removem o destaque.

## Verificação e limites

Testes de lógica e renderização dos componentes reais verificam ordenação, fallback do anfitrião, ausência de usuários inventados, remoção do verde no silêncio/desconexão e ausência de captura/player extra.

A renderização em sessão real do navegador integrado depende de login nessa aba; o usuário estava usando uma sessão externa funcional durante a alteração. Não afirmar comparação pixel a pixel ou validação ao vivo do novo destaque sem observar o evento real. Não interromper o microfone ativo nem reiniciar o backend para aplicar este ajuste de interface.