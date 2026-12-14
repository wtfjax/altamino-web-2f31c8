/** Classify known browser/RTC failures without reflecting tokens, SDP or SDK messages. */
export function mediaFailure(error, kind = 'microphone') {
  const name = typeof error?.name === 'string' ? error.name : '';
  const code = typeof error?.code === 'string' ? error.code : '';
  const message = typeof error?.message === 'string' ? error.message : '';
  const device = kind === 'camera' ? 'câmera' : 'microfone';
  if (/failed to fetch dynamically imported module|error loading dynamically imported module|importing a module script failed|failed to load module script/i.test(message)) {
    return { kind: 'update', retry: false, message: 'A aba ainda usa arquivos de uma versão anterior da interface. Atualize a página para carregar os arquivos atuais. Não é uma falha de permissão do microfone.' };
  }
  if (['INVALID_TOKEN', 'TOKEN_EXPIRED', 'TOKEN_EXPIRE'].includes(code) || /(?:invalid|expired|expired.*access) token|token.*(?:invalid|expired)/i.test(message)) {
    return { kind: 'credentials', retry: true, message: 'A credencial da chamada expirou ou foi recusada pelo servidor de mídia. Reconecte para solicitar uma nova credencial.' };
  }
  if (/not allowed to publish|not permitted to publish|insufficient permissions|audience.*publish|user is not.*host/i.test(message)) {
    return { kind: 'role', retry: false, message: 'O servidor ainda não liberou sua publicação na chamada. Você precisa confirmar a participação e, se a sala exigir, aguardar a aprovação do apresentador. Isso não é uma permissão do dispositivo.' };
  }
  const network = /could not establish.*(?:pc|publisher|subscriber).*connection|ice.*(?:failed|timeout)|peer.?connection|connection.*(?:failed|timed out|timeout)|signall?ing.*(?:failed|timeout)/i.test(message);
  // RTC transport errors must never be reported as a device permission denial.
  if (network || name === 'ConnectionError' || ['NETWORK_ERROR', 'GATEWAY_SERVER_ERROR', 'NETWORK_TIMEOUT'].includes(code)) {
    return { kind: 'connection', retry: true, message: `A conexão de mídia WebRTC falhou. Não foi possível enviar o áudio/vídeo ao servidor; isso não significa que a permissão do ${device} foi negada. Reconecte à chamada e tente novamente.` };
  }
  if (['NotAllowedError', 'PermissionDeniedError', 'SecurityError'].includes(name) || code === 'PERMISSION_DENIED') {
    return { kind: 'permission', retry: false, message: `O acesso ao ${device} foi recusado. Permita o dispositivo para http://127.0.0.1:4317 no navegador e verifique também as permissões de privacidade do Windows. Depois, clique no controle novamente.` };
  }
  if (['NotFoundError', 'DevicesNotFoundError'].includes(name) || code === 'DEVICE_NOT_FOUND') {
    return { kind: 'device', retry: false, message: `Nenhum dispositivo de ${device} disponível foi encontrado. Conecte-o ou escolha um dispositivo padrão nas configurações de som/câmera do Windows.` };
  }
  if (['NotReadableError', 'TrackStartError'].includes(name) || ['NOT_READABLE', 'TRACK_IS_DISABLED'].includes(code)) {
    return { kind: 'busy', retry: false, message: `Não foi possível abrir o ${device}. Outro aplicativo pode estar usando o dispositivo, ou o Windows pode ter bloqueado o acesso. Feche o aplicativo que o ocupa e confira as configurações do sistema.` };
  }
  if (name === 'OverconstrainedError' || name === 'ConstraintNotSatisfiedError') {
    return { kind: 'constraints', retry: false, message: `O ${device} selecionado não atende à configuração solicitada ou foi desconectado. Confira o dispositivo padrão do Windows e tente novamente.` };
  }
  if (name === 'NotSupportedError' || code === 'NOT_SUPPORTED') {
    return { kind: 'unsupported', retry: false, message: 'Este navegador não oferece o recurso de captura necessário. Use uma versão atual do Chrome ou Edge, sem alterar as proteções de segurança.' };
  }
  if (name === 'AbortError' || name === 'InvalidStateError' || /not connected|connection.*closed|chamada.*conectada|not_connected/i.test(message + code)) {
    return { kind: 'connection', retry: true, message: 'A operação foi interrompida porque a conexão da chamada mudou. Reconecte à sala; o microfone e a câmera permanecerão desligados.' };
  }
  return { kind: 'unknown', retry: true, message: `Não foi possível ativar o ${device}. A causa não foi identificada como bloqueio de permissão. Tente reconectar à chamada; nenhum dispositivo será ativado automaticamente.` };
}

/** Room connection failures are not device/publication attempts.
 * Only fixed diagnostic labels leave this function, never SDK text/context. */
export function roomConnectionFailure(error) {
  const issue = mediaFailure(error);
  if (['credentials', 'update', 'role'].includes(issue.kind)) return issue;
  const message = typeof error?.message === 'string' ? error.message : '';
  const reason = typeof error?.reasonName === 'string' ? error.reasonName : '';
  let stage = 'RTC';
  if (/subscriber/i.test(message)) stage = 'RTC-RECEPCAO';
  else if (/publisher/i.test(message)) stage = 'RTC-PUBLICADOR';
  else if (/ice|pc connection|peer.?connection/i.test(message)) stage = 'RTC-ICE';
  else if (reason === 'WebSocket' || /signal|websocket/i.test(message)) stage = 'RTC-SINALIZACAO';
  else if (reason === 'Timeout') stage = 'RTC-TEMPO';
  else if (reason === 'ServerUnreachable') stage = 'RTC-SERVIDOR';
  else if (reason === 'NotAllowed') stage = 'RTC-ACESSO';
  return { kind: 'connection', retry: true, message: `Não foi possível conectar ao áudio da sala (${stage}). Reconecte para renovar a credencial e tentar novamente. Isso não é uma tentativa de ativar o microfone ou a câmera.` };
}
