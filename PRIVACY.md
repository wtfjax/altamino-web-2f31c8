# Privacidade

- Este cliente não possui banco de usuários, analytics, gravação de chamadas
  ou persistência de senhas, mensagens, sessões e áudios em disco.
- Para funcionar, dados são processados temporariamente na memória do navegador
  e do backend. O SID remoto fica somente no backend; não vai ao localStorage.
- O cookie do navegador contém apenas um identificador aleatório de sessão,
  com HttpOnly, Secure em HTTPS e SameSite Strict. Logout elimina a sessão
  e o cache de áudio. Reiniciar o backend elimina as sessões.
- Senhas são encaminhadas ao serviço de autenticação AltAmino; o cliente não
  registra corpos de autenticação, mensagens, tokens, SDP ou IPs de participantes.
- GitHub/Vercel/Render e o próprio AltAmino são serviços independentes: podem
  processar metadados técnicos (como endereço IP e acesso HTTP) conforme suas
  políticas. Não é possível prometer que esses provedores não armazenam dados.
- Ações como enviar mensagens usam o serviço real e podem ser persistidas pelo
  AltAmino. Esta aplicação não controla nem apaga o armazenamento desse serviço.
- Dados de teste são fictícios. Tokens de implantação não pertencem ao código
  nem às variáveis públicas da aplicação.
