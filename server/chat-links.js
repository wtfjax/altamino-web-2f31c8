import { ServiceError } from './upstream.js';
import { identifier, scope } from './protocol.js';

export function normalizeChatLink(value) {
  if (typeof value !== 'string' || value.length > 300) throw new ServiceError('Cole um link de chat do AltAmino.', 400);
  let url;
  try { url = new URL(value.trim()); } catch { throw new ServiceError('Link de chat inválido.', 400); }
  // Não aceitar links de login ACM, esquemas ndc:, hosts externos ou paths de API.
  if (url.protocol !== 'https:' || url.hostname !== 'altamino.top' || url.username || url.password ||
      url.port || url.search || url.hash || !/^\/p\/[A-Za-z0-9]{6,32}\/?$/.test(url.pathname)) {
    throw new ServiceError('Use um link no formato https://altamino.top/p/codigo.', 400);
  }
  return `https://altamino.top${url.pathname.replace(/\/$/, '')}`;
}

export async function openChatLink(client, value) {
  const url = normalizeChatLink(value);
  const resolution = await client.request(`/g/s/link-resolution?q=${encodeURIComponent(url)}`);
  const info = (resolution.linkInfoV2 || resolution.linkInfo)?.extensions?.linkInfo;
  if (!info || Number(info.objectType) !== 12) throw new ServiceError('Este link não aponta para um chat disponível.', 400);
  const ndcId = Number(info.ndcId);
  if (!Number.isSafeInteger(ndcId) || ndcId < 0 || typeof info.objectId !== 'string') throw new ServiceError('O serviço retornou um destino inválido.', 502);
  const id = identifier(info.objectId), uid = identifier(client.profile?.uid);
  const path = `${scope(ndcId)}/chat/thread/${id}`;
  let { thread } = await client.request(path);
  if (!thread || thread.threadId !== info.objectId) throw new ServiceError('O chat não está disponível para esta conta.', 404);
  let joined = false;
  if (Number(thread.membershipStatus) !== 1) {
    // A API decide se é aberto, convidado, restrito a fãs ou se a conta foi banida.
    // Nunca alterar tipo/permissões, obter convite artificial ou ignorar uma recusa.
    const result = await client.request(`${path}/member/${uid}`, { method: 'POST', body: {} });
    if (Number(result.membershipStatus) !== 1) throw new ServiceError('O serviço não confirmou sua entrada neste chat.', 502);
    joined = true;
    ({ thread } = await client.request(path));
  }
  if (!thread || thread.threadId !== info.objectId || Number(thread.membershipStatus) !== 1) throw new ServiceError('Não foi possível confirmar o acesso ao chat. Tente novamente.', 502);
  return { chat: thread, ndcId, joined };
}