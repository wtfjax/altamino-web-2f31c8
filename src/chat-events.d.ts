import type { CallMode, Message } from './types';
export function channelTypeFromMessage(message: Pick<Message, 'type'>): number | null;
export function describeSystemMessage(message: Pick<Message, 'type' | 'author'>): { text: string; kind: string; channelType: number | null } | null;
export function roomDescription(channelType: unknown): { mode: CallMode; label: string } | null;
