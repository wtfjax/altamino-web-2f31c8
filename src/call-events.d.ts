import type {ChannelUser, Packet} from './types';
export function matchesCallRoom(packet: Packet | undefined, room?: {threadId: string; ndcId: number} | null): boolean;
export function callTermination(packet: Packet | undefined, room: {threadId: string; ndcId: number}): string | null;
export function updateCallPresence(users: ChannelUser[], packet: Packet): ChannelUser[];
