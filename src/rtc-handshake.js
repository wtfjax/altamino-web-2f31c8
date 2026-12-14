/** Compatibility bootstrap for an idle dual-PC subscriber-primary join.
 * The stock JS SDK can wait for a server offer indefinitely in this mode.
 * Ask the SDK to negotiate its own data channels, never capture/publish a
 * media track, fabricate SDP, send dummy packets or alter service grants. */
export function installRtcHandshake(room, {cancelled = () => false, onAttempt = () => {}, onError = () => {}} = {}) {
  const attempted = new WeakSet();
  let disposed = false;
  function onSignal() {
    if (disposed || cancelled()) return;
    const engine = room?.engine, manager = engine?.pcManager;
    const tx = manager?.publisher, rx = manager?.subscriber;
    if (!tx || !rx || manager.mode !== 'subscriber-primary' || manager.needsPublisher !== false
      || typeof engine.negotiate !== 'function' || attempted.has(tx)) return;
    // Do not race a server offer, a fast-publish negotiation, ICE restart,
    // a publication already in flight, or an established connection.
    if (tx.getICEConnectionState() !== 'new' || rx.getICEConnectionState() !== 'new'
      || tx.getSignallingState() !== 'stable' || rx.getSignallingState() !== 'stable') return;
    attempted.add(tx);
    onAttempt();
    try { Promise.resolve(engine.negotiate()).catch(() => { if (!disposed && !cancelled()) onError(); }); }
    catch { if (!disposed && !cancelled()) onError(); }
  }
  room.on('signalConnected', onSignal);
  return {dispose() {disposed = true;room.off('signalConnected', onSignal);}};
}
