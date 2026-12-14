# AltAmino Web

Cliente independente para navegador, usando os serviços reais do AltAmino. Sem emulador e sem modo de demonstração.

## Abrir

1. Instale [Node.js 22.12 ou superior](https://nodejs.org/) (versão LTS).
2. No GitHub, clique em **Code → Download ZIP** e extraia o ZIP em uma pasta.
3. Abra `INICIAR.cmd`. Na primeira vez ele instala as dependências e compila o projeto; é necessária conexão à internet.
4. Quando o servidor iniciar, abra **http://127.0.0.1:4317** no Chrome ou Edge.
5. Entre com **sua própria conta AltAmino**. Mantenha a janela do servidor aberta; Ctrl+C encerra.

Não é necessário Git, Vercel, Render, VPS ou chave de API para executar localmente.
O navegador integrado também pode ser usado; áudios AAC/M4A recebem conversão local quando esse navegador não possui o codec.

## Abrir um chat compartilhado

Use o botão **+ / Abrir chat por link** ao lado de “Conversas”, cole o link `https://altamino.top/p/...` e confirme **Entrar e abrir chat**. O cliente resolve o destino no próprio serviço e usa a conta conectada para entrar. Se já for participante, apenas abre a conversa. Chats fechados, banimentos e exigências de convite/fãs continuam sujeitos às permissões do servidor; nenhuma configuração é alterada.

## Fluxo de chamadas

- O padrão segue o APK 3.4.33730, que envia `X-Kioraa-RTC: livekit/1`. O modo de dois PeerConnections é usado para compatibilidade. Não inferir o transporte dos participantes apenas pelo código público antigo do servidor: um canal Agora pode conectar sem receber os usuários LiveKit. Interoperabilidade real ainda em validação.
- Falhas de WebRTC, credencial, dispositivo ocupado/ausente e permissão negada são exibidas separadamente. **Reconectar** renova a credencial e mantém microfone/câmera desligados.
- Abrir um chat com chamada ativa conecta automaticamente como **ouvinte**. Não solicita nem ativa câmera ou microfone.
- O botão ao lado de enviar mensagem abre uma **confirmação para participar**.
- A configuração real `vvChatJoinType` é consultada: entrada direta quando permitida; fila de aprovação nos tipos 2/3 para quem não é organizador.
- A liberação depende do evento autenticado do serviço. Não há aprovação simulada nem alteração automática das regras do chat.
- Mesmo depois da aprovação, o microfone continua desligado. O usuário o ativa pelo botão de microfone e pela permissão do navegador.
- A sala pode ser minimizada sem parar a escuta. Sair manualmente interrompe a entrada automática até selecionar o chat novamente.
- Uma apresentação ativa não é encerrada silenciosamente ao navegar para outra conversa.
- Se o navegador bloquear autoplay, o botão de som libera a reprodução por um clique normal; não há desativação da segurança do navegador.

## Aparência do aplicativo

Chat em viewport de celular (414 px no desktop; tela inteira no celular), wallpaper por conversa, 102 recursos extraídos do APK, logos originais, selos de nível/Amino+, nicks coloridos, molduras e bolhas por pacote, formatação de texto Amino e figurinhas reais. Seletor carrega os pacotes ativos e compartilhados; o envio continua validado pelo serviço. Evidências, medidas e limites em [docs/DESIGN.md](docs/DESIGN.md).

A navegação lateral é uma adaptação desktop; não se afirma paridade de todas as telas Android nem de edição/loja de cosméticos.

## Mensagens de voz

Player com play/pausa, progresso, duração, busca e velocidades 1×/1,5×/2×. Um áudio de mensagem pausa o anterior, mas não dispara outros áudios do histórico.

Quando AAC/M4A não é suportado, o servidor verifica o acesso à mensagem, busca a mídia somente em hosts autorizados do serviço e converte para WAV PCM com FFmpeg. A conversão ocorre em memória, sem gravar áudios privados em disco. Cache limitado a 64 MB, por sessão, com validade de 5 minutos e descarte no logout; streaming com Range para avançar/voltar.

## Estado de validação

- **Confirmado pelo usuário:** login, carregamento dos dados reais e mensagens em tempo real.
- **Testado automaticamente:** autenticação local/CSRF, assinatura UTF-8 compatível com a API, presença, mensagens de sistema, regras de aprovação, rejeição de aprovação inventada, conversão real de fixtures AAC/M4A, Range e detecção de mídia.
- **Ainda precisa de validação de interoperabilidade real:** áudio/vídeo das chamadas, aprovação cruzada com Android e projeção. Uma compilação ou teste de contrato não comprova essas integrações de ponta a ponta.
- Projeção tem adaptadores de playlist e resolução de YouTube pelo próprio serviço, além de transmissão de vídeo via RTC; não usa players independentes fingindo sincronização.
- Não há ainda paridade de todas as funções do Android: feed, criação/descoberta de chats, moderação completa, push, perfis editáveis e reações e gerenciamento completo de figurinhas continuam pendentes.

## Desenvolvimento

```powershell
npm ci
npm run check
npm start
```

`npm run server` + `npm run dev` permitem desenvolvimento em http://127.0.0.1:5173. A porta 4317 serve `dist/`; execute `npm run build` para atualizar a interface.

## Privacidade e publicação

Senhas não são salvas nem registradas. SID remoto fica somente na memória do backend, nunca no localStorage. O navegador recebe cookie HttpOnly/SameSite Strict; CSRF, Origin/Host, CSP e limites de solicitação estão habilitados. Reiniciar o servidor apaga as sessões, exigindo novo login. Nenhum PCAP, token ou conta de outro trabalho foi utilizado.

A execução recomendada é local, no próprio PC, sem hospedagem paga. Para hospedar, revisar segurança e configurar HTTPS, domínio, streaming SSE, `PUBLIC_ORIGIN`, `COOKIE_SECURE=true` e `NODE_ENV=production`. As políticas do serviço AltAmino continuam se aplicando.

A faixa da chamada no topo segue os layouts Android e eventos reais de fala. Medidas e rastreabilidade em [docs/CALL-UI.md](docs/CALL-UI.md). Houve recepção de áudio real, mas a entrada e a estabilidade das chamadas ainda apresentam falhas; projeção e vídeo também continuam com validação independente pendente.

## Código aberto e limites

O código original usa licença MIT; recursos extraídos do APK, fontes e outros
materiais de terceiros mantêm seus próprios direitos. Veja
[THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) e [PRIVACY.md](PRIVACY.md).

Nenhuma conta, senha, token de implantação ou sessão está incluída no projeto.
Cada pessoa executa o backend no próprio PC e entra na própria conta. Sem banco
de dados de usuários ou gravação de chamadas neste cliente.

Chamadas continuam em validação: podem ocorrer falha na entrada e queda da
conexão de mídia. A publicação do código não significa que isso foi resolvido.
