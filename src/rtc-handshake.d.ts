export function installRtcHandshake(room: unknown, options?: {cancelled?: () => boolean;onAttempt?: () => void;onError?: () => void}): {dispose: () => void};
