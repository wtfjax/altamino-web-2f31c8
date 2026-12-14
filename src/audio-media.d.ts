import type { Message } from './types';
export function audioMessageMedia(message: Message): { src: string; duration: number } | null;
export function formatAudioTime(value: number): string;
