export function mediaFailure(error: unknown, kind?: 'microphone' | 'camera'): {kind: string; retry: boolean; message: string};

export function roomConnectionFailure(error: unknown): ReturnType<typeof mediaFailure>;
