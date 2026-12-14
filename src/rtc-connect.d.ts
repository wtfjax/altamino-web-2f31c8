import type { Room } from 'livekit-client';
export function connectWithIceFallback(room: Room, url: string, token: string, options?: {cancelled?: () => boolean; onRelay?: () => void; relayFallback?: boolean; relayOnly?: boolean}): Promise<'direct' | 'relay'>;
