/** Never overlap same-identity RTC connections during token/role changes.
 * dispose aborts in-flight connect, drains it, then finishes closing before
 * the next lifecycle is allowed to connect. No retry timer or device capture. */
export function startRtcLifecycle({previous = Promise.resolve(), connect, disconnect}) {
  let disposed = false, cleanup;
  const started = (async () => {
    await previous;
    if (!disposed) await connect();
  })();
  return {
    started,
    dispose() {
      if (!cleanup) {
        disposed = true;
        const interrupted = Promise.resolve().then(disconnect);
        cleanup = Promise.allSettled([started, interrupted])
          .then(disconnect).then(() => undefined, () => undefined);
      }
      return cleanup;
    },
  };
}

/** Numeric reasons are the public LiveKit DisconnectReason enum.
 * Do not compete with another signed-in device or bypass service removal. */
export function rtcDisconnectIssue(reason) {
  const reasons = {
    1: ['RTC-LOCAL', 'A conexão foi encerrada pelo cliente.', false],
    2: ['RTC-DUPLICADO', 'Outra conexão com a mesma identidade entrou na sala. Não vou reconectar automaticamente para disputar essa conexão.', false],
    3: ['RTC-SERVIDOR', 'O servidor de mídia encerrou a instância.', true],
    4: ['RTC-REMOVIDO', 'O serviço removeu sua conexão da sala.', false],
    5: ['RTC-SALA-EXCLUIDA', 'O serviço encerrou a sala.', false],
    6: ['RTC-SESSAO', 'O servidor não reconheceu a sessão durante a retomada.', true],
    7: ['RTC-ENTRADA', 'A conexão de entrada não foi concluída.', true],
    8: ['RTC-MIGRACAO', 'O serviço solicitou uma migração da conexão.', true],
    9: ['RTC-SINALIZACAO', 'A conexão de sinalização da mídia caiu.', true],
    10: ['RTC-SALA-FECHADA', 'A sala foi fechada pelo serviço.', false],
  };
  const [code, text, retry] = reasons[reason] || ['RTC-QUEDA', 'A conexão de mídia foi interrompida.', true];
  return {kind: 'connection', retry, message: `${text} (${code})`};
}
