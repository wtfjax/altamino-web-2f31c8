import { createHmac, randomBytes } from 'node:crypto';

// Constantes do protocolo cliente encontradas em libanimate.so do APK fornecido.
// Não são credenciais de usuário. Permanecem no servidor por separação de responsabilidades.
const MESSAGE_KEY = Buffer.from('dfa5ed192dda6e88a12fe12130dc6206b1251e44', 'hex');
const DEVICE_KEY = Buffer.from('e7309ecc0953c6fa60005b2765f99dbbc965c8e9', 'hex');

export function signMessage(body) {
  const bytes = Buffer.from(body);
  // A API valida HMAC sobre os bytes HTTP reais, não a representação JNI do APK.
  const digest = createHmac('sha1', MESSAGE_KEY).update(bytes).digest();
  return Buffer.concat([Buffer.from([25]), digest]).toString('base64');
}

export function createDeviceId(entropy = randomBytes(20)) {
  if (entropy.length !== 20) throw new Error('O identificador exige 20 bytes.');
  const body = Buffer.concat([Buffer.from([25]), entropy]);
  return Buffer.concat([body, createHmac('sha1', DEVICE_KEY).update(body).digest()])
    .toString('hex').toUpperCase();
}

export function scope(ndcId = 0) {
  const id = Number(ndcId);
  if (!Number.isSafeInteger(id) || id < 0) throw new Error('Comunidade inválida.');
  return id === 0 ? '/g/s' : `/x${id}/s`;
}

export function identifier(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) {
    throw new Error('Identificador inválido.');
  }
  return encodeURIComponent(value);
}

export const WS_TYPES = Object.freeze({
  join: [100, 101], leave: [103, 104], channel: [108, 109],
  role: [112, 113], ping: [116, 117], token: [200, 201],
  playlist: [122, 119], setPlaylist: [120, 121],
  users: [105, 102],
  waitJoin: [138, 139], waitCancel: [136, 137],
});

export function presenterPolicy(thread, uid) {
  const joinType = [1, 2, 3].includes(Number(thread.extensions?.vvChatJoinType)) ? Number(thread.extensions.vvChatJoinType) : 1;
  const organizer = thread.uid === uid || thread.author?.uid === uid || thread.extensions?.coHost?.includes(uid) || thread.type === 0;
  return { joinType, organizer: Boolean(organizer), requiresApproval: !organizer && joinType !== 1 };
}

export function validateMediaUrl(value) {
  const url = new URL(value);
  if (url.protocol !== 'https:' || url.username || url.password) {
    throw new Error('Use uma URL HTTPS pública, sem credenciais.');
  }
  return url.href;
}

export function youtubeVideoId(value) {
  const url = new URL(validateMediaUrl(value));
  const host = url.hostname.toLowerCase();
  let id;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com'].includes(host)) {
    id = url.searchParams.get('v') || (/^\/(shorts|embed|live)\//.test(url.pathname) ? url.pathname.split('/')[2] : undefined);
  } else return null;
  if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) throw new Error('Link do YouTube inválido.');
  return id;
}

export function rtcCredentials(data) {
  const token = data?.channelKey;
  if (typeof token !== 'string' || !token) throw new Error('O serviço não enviou credenciais de chamada.');
  if (/^006[0-9a-f]{32}/i.test(token)) {
    const channelUid = Number(data.channelUid);
    if (!Number.isInteger(channelUid) || channelUid < 0 || channelUid > 0xffffffff || typeof data.channelName !== 'string') {
      throw new Error('O serviço enviou um canal Agora inválido.');
    }
    return { provider: 'agora', token, appId: token.slice(3, 35), channelUid, channelName: data.channelName };
  }
  if (/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
    // A validação criptográfica continua no servidor LiveKit; não confiar em claims para autorizar ações.
    return { provider: 'livekit', token, url: 'wss://rtc.kioraa.xyz', channelName: data.channelName };
  }
  throw new Error('O serviço retornou um formato de credencial RTC não reconhecido.');
}

export function normalizePlaylist(input) {
  if (!input || !Array.isArray(input.items) || input.items.length > 50) {
    throw new Error('A playlist deve ter até 50 itens.');
  }
  const items = input.items.map(item => ({
    title: String(item.title || 'Vídeo').slice(0, 200),
    url: validateMediaUrl(item.url),
    type: item.type === 2 ? 2 : 1,
    duration: Math.max(0, Math.min(Number(item.duration) || 0, 86400000)),
  }));
  const currentItemIndex = Math.max(0, Math.min(Number(input.currentItemIndex) || 0, Math.max(0, items.length - 1)));
  if (!Number.isInteger(currentItemIndex)) throw new Error('Índice inválido.');
  return { items, currentItemIndex, currentItemStatus: [1, 2, 3].includes(input.currentItemStatus) ? input.currentItemStatus : 1 };
}
