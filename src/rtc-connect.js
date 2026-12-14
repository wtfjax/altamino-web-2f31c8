/** One bounded initial connection. Relay fallback must be explicitly requested.
 * Relay uses only ICE servers delivered by LiveKit.
 * Never changes provider, token, role, or captures/publishes any track. */
export async function connectWithIceFallback(room, url, token, { cancelled = () => false, onRelay = () => {}, relayFallback = false, relayOnly = false } = {}) {
  // One initial attempt, not SDK retry x direct x relay x credential renewal.
  // These are per-stage budgets, not a promised end-to-end connection time.
  const options = { autoSubscribe: true, maxRetries: 0, peerConnectionTimeout: 10000, websocketTimeout: 10000 };
  if (relayOnly) {
    onRelay();
    await room.connect(url, token, { ...options, rtcConfig: { iceTransportPolicy: 'relay' } });
    return 'relay';
  }
  try {
    await room.connect(url, token, options);
    return 'direct';
  } catch (error) {
    // Authentication/signaling failures are not evidence of a blocked media route.
    const message = typeof error?.message === 'string' ? error.message : '';
    const iceFailure = /could not establish.*(?:pc|subscriber|publisher).*connection|ice.*(?:failed|timeout)|peer.?connection.*(?:failed|timeout)/i.test(message);
    const rejected = ['NotAllowed', 'Cancelled', 'LeaveRequest', 'WebSocket', 'ServerUnreachable'].includes(error?.reasonName)
      || [401, 403].includes(error?.status)
      || /token.*(?:expired|invalid)|(?:expired|invalid).*token|not allowed|not permitted/i.test(message);
    if (!relayFallback || !iceFailure || rejected || cancelled()) throw error;
    await room.disconnect();
    if (cancelled()) throw error;
    onRelay();
    // Do not override iceServers: the SDK retains the service's TURN credentials.
    // No public/free TURN or STUN service is introduced.
    await room.connect(url, token, { ...options, rtcConfig: { iceTransportPolicy: 'relay' } });
    return 'relay';
  }
}
