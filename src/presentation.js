/** Public presentation fields only; never infer paid status from chat membershipStatus. */
export function mediaUrl(value) {
  if (typeof value !== 'string') return undefined;
  try {
    const u = new URL(value);
    if (!['https:', 'http:'].includes(u.protocol) || u.username || u.password) return undefined;
    if (u.protocol === 'http:' && /(^|\.)(altamino\.top|narvii\.com)$/.test(u.hostname)) u.protocol = 'https:';
    return u.href;
  } catch { return undefined; }
}
export function androidColor(value) {
  if (typeof value === 'number' && Number.isInteger(value)) {
    const hex = (value >>> 0).toString(16).padStart(8, '0');
    return `#${hex.slice(2)}${hex.slice(0, 2)}`;
  }
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value;
  if (typeof value === 'string' && /^#[0-9a-f]{8}$/i.test(value)) return `#${value.slice(3)}${value.slice(1, 3)}`;
  return undefined;
}
export function namePresentation(profile) {
  const raw = profile?.extensions?.altaminoNameStyle?.colors;
  const colors = Array.isArray(raw) ? raw.map(androidColor).filter(Boolean).slice(0, 2) : [];
  return colors.length === 2 ? { backgroundImage: `linear-gradient(90deg,${colors.join(',')})`, color: 'transparent', backgroundClip: 'text', WebkitBackgroundClip: 'text' }
    : colors.length ? { color: colors[0] } : {};
}
export function chatWallpaper(chat) {
  return mediaUrl(chat?.extensions?.bm?.[1]) || mediaUrl(chat?.backgroundImage) ||
    mediaUrl(chat?.extensions?.style?.backgroundMediaList?.[0]?.[1]);
}
export function stickerPresentation(message) {
  if ([100, 117, 118, 119].includes(Number(message?.type))) return undefined;
  const s = message?.extensions?.sticker;
  const id = s?.stickerId || (typeof message?.mediaValue === 'string' && message.mediaValue.startsWith('ndcsticker://') ? message.mediaValue.slice(13) : '');
  if (id?.startsWith('e/')) {
    const hex = id.slice(2);
    if (/^(?:[0-9a-fA-F]{2}){1,64}$/.test(hex)) {
      try { return { emoji: new TextDecoder('utf-8', { fatal: true }).decode(Uint8Array.from(hex.match(/../g), x => parseInt(x, 16))) }; } catch { /* Unavailable legacy emoji. */ }
    }
  }
  if (!s && Number(message?.mediaType) !== 113) return undefined;
  const src = [s?.iconV2, s?.icon, s?.mediumIconV2, s?.mediumIcon, message?.mediaValue].map(mediaUrl).find(Boolean);
  return src ? { src, name: s?.name || 'Figurinha' } : { unavailable: true };
}
export function formatLine(line) {
  const match = /^(?:\[([bcius]+)\])+/i.exec(line);
  if (!match) return { text: line, style: {} };
  const flags = [...match[0].matchAll(/\[([bcius]+)\]/gi)].map(m => m[1]).join('').toLowerCase();
  return { text: line.slice(match[0].length), style: {
    ...(flags.includes('b') ? { fontWeight: 700 } : {}),
    ...(flags.includes('i') ? { fontStyle: 'italic' } : {}),
    ...(flags.includes('c') ? { textAlign: 'center' } : {}),
    ...(flags.includes('u') || flags.includes('s') ? { textDecoration: [flags.includes('u') && 'underline', flags.includes('s') && 'line-through'].filter(Boolean).join(' ') } : {}),
  } };
}
/** BubbleService.getBubbleDrawable: source assets are 320 dpi (2 pixels per Android dp). */
export function bubbleGeometry(config, width, height, own = false) {
  const zoom = config?.zoomPoint;
  if (!Array.isArray(zoom) || zoom.length !== 2 || !zoom.every(Number.isFinite) || width < 3 || height < 3) return undefined;
  const x = Math.max(1, Math.min(width - 2, zoom[0])), y = Math.max(1, Math.min(height - 2, zoom[1]));
  const slices = [y, width - x - 1, height - y - 1, x];
  const insets = config.contentInsets;
  const validInsets = Array.isArray(insets) && insets.length === 4 && insets.every(n => Number.isFinite(n) && n >= 0);
  const pads = validInsets ? insets.map(n => (n > 100 ? 30 : n) / 2) : undefined;
  if (pads && !own) [pads[1], pads[3]] = [pads[3], pads[1]];
  return { slices: slices.join(' ') + ' fill', widths: slices.map(n => (n / 2) + 'px').join(' '),
    padding: pads?.map(n => n + 'px').join(' '), minWidth: width / 2, minHeight: height / 2,
    color: androidColor(config.color) || '#222', mirrored: !own };
}
