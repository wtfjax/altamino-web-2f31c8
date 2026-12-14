# AltAmino Web

- Os APKs originais ficam fora deste projeto e não devem ser alterados.
- Nunca reutilize credenciais, sessões, PCAPs ou chaves capturadas de outros trabalhos.
- Senhas não são persistidas. SID fica apenas na memória do servidor, nunca no localStorage.
- Não registrar corpos de autenticação, tokens, mensagens privadas ou cabeçalhos de sessão.
- Chamadas e projeção precisam respeitar permissões do serviço. Nunca contornar autorização.
- Demonstração é explicitamente identificada e não faz chamadas autenticadas reais.
- Não dizer que uma função está validada com Android sem teste de interoperabilidade real.
- Rode `npm run check` antes de concluir mudanças.
