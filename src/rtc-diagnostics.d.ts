export function summarizeRtcStats(stats: unknown): {localCandidates:number;remoteCandidates:number;relays:number;succeededPairs:number;failedPairs:number;audioPackets:number};
export function observeRtc(room: unknown, onChange?: (diagnostic: string) => void): {sample: () => Promise<void>; summary: () => string; note: (event: 'client-offer' | 'client-offer-error') => void; dispose: () => void};
