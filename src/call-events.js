/** Native WS contracts: altamino/websocket helpers/wsobjs.py.
 * Frames omitting ndcId still need an exact thread match. */
export function matchesCallRoom(packet, room) {
  return Boolean(room && packet?.o?.threadId === room.threadId
    && (packet.o.ndcId == null || Number(packet.o.ndcId) === Number(room.ndcId)));
}
export function callTermination(packet, room) {
  // WSObjects.NewLogin is intentionally account-wide and has an empty object.
  if (packet?.t === 118 && packet.o && !packet.o.threadId) return 'A sessão foi substituída por outro login. A conexão de mídia foi encerrada.';
  if (!matchesCallRoom(packet, room)) return null;
  if (packet.t === 111 && packet.o.channelType === 0) return 'A chamada foi encerrada pelo serviço.';
  if (packet.t === 115) return packet.o.reason === 6
    ? 'A chamada terminou porque não há apresentador ativo.'
    : 'O serviço encerrou sua participação nesta sala.';
  if (packet.t === 118) return 'O serviço encerrou sua participação nesta sala.';
  return null;
}
export function updateCallPresence(users, packet) {
  if (packet?.t === 102 && Array.isArray(packet.o?.userList)) return packet.o.userList;
  const user = packet?.o?.user;
  if (![106, 107].includes(packet?.t) || !user) return users;
  const uid = user.userProfile?.uid;
  // ChannelUserLeave carries channelUid=0: UID must take precedence.
  // Missing identifiers must never match every other missing identifier.
  const same = item => uid ? item.userProfile?.uid === uid
    : user.channelUid != null && user.channelUid !== 0 && item.channelUid === user.channelUid;
  if (!uid && (user.channelUid == null || user.channelUid === 0)) return users;
  const remaining = users.filter(item => !same(item));
  return packet.t === 106 && !user.isOffline ? [...remaining, user] : remaining;
}
