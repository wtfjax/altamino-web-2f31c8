export function summarizeRtcStats(stats: unknown): {localCandidates:number;remoteCandidates:number;relays:number;succeededPairs:number;failedPairs:number;audioPackets:number};
export function observeRtc(room: unknown, onChange?: (diagnostic: string) => void): {sample: () => Promise<void>; summary: () => string; dispose: () => void};
