import type { CSSProperties } from 'react';
export function mediaUrl(value: unknown): string | undefined;
export function androidColor(value: unknown): string | undefined;
export function namePresentation(profile: unknown): CSSProperties;
export function chatWallpaper(chat: unknown): string | undefined;
export function stickerPresentation(message: unknown): { src?: string; name?: string; emoji?: string; unavailable?: boolean } | undefined;
export function formatLine(line: string): {text: string; style: CSSProperties};

export function bubbleGeometry(config: unknown, width: number, height: number, own?: boolean): { slices: string; widths: string; padding?: string; minWidth: number; minHeight: number; color: string; mirrored: boolean } | undefined;
