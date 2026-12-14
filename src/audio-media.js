const AUDIO_EXTENSION = /\.(aac|m4a|mp3|ogg|oga|opus|wav|flac)(?:$|[?#])/i;

function playableUrl(value) {
  if (typeof value !== 'string') return null;
  try {
    const url = new URL(value);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
    if (url.protocol === 'http:' && ['media.altamino.top', 's1.narvii.com', 'static.narvii.com'].includes(url.hostname)) url.protocol = 'https:';
    return url.href;
  } catch { return null; }
}

/** O Android envia voz como type=2/mediaType=110; históricos antigos podem usar strings. */
export function audioMessageMedia(message) {
  if ([100, 117, 118, 119].includes(Number(message.type))) return null;
  const candidates = [message.mediaValue];
  for (const item of message.mediaList || []) {
    if (Array.isArray(item) && (Number(item[0]) === 110 || Number(message.type) === 2)) candidates.push(item[1]);
  }
  if (Number(message.type) === 2) candidates.push(message.content);
  for (const candidate of candidates) {
    const src = playableUrl(candidate);
    if (!src) continue;
    const voice = Number(message.mediaType) === 110 || Number(message.type) === 2;
    if (!voice && !AUDIO_EXTENSION.test(new URL(src).pathname)) continue;
    const duration = Number(message.extensions?.duration);
    return { src, duration: Number.isFinite(duration) && duration > 0 && duration <= 86400 ? duration : 0 };
  }
  return null;
}

export function formatAudioTime(value) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const seconds = Math.floor(value);
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
