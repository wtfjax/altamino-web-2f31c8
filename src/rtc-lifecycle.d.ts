export function startRtcLifecycle(options: {previous?: Promise<void>; connect: () => Promise<void>; disconnect: () => void | Promise<void>}): {started: Promise<void>; dispose: () => Promise<void>};
export function rtcDisconnectIssue(reason?: number): {kind: string; retry: boolean; message: string};
