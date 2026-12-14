import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeChatLink, openChatLink } from '../server/chat-links.js';
import { ServiceError } from '../server/upstream.js';

const url = 'https://altamino.top/p/UnitTest42';
function fixture(member = false) {
  const calls = [];
  let joined = member;
  return { calls, client: { profile: { uid: 'my-user' }, request: async (path, options) => {
    calls.push({ path, options });
    if (path.includes('link-resolution')) return { linkInfoV2: { extensions: { linkInfo: { objectType: 12, ndcId: 138, objectId: 'the-thread' } } } };
    if (options?.method === 'POST') { joined = true; return { membershipStatus: 1 }; }
    return { thread: { threadId: 'the-thread', membershipStatus: joined ? 1 : 0 } };
  } } };
}
test('aceita somente short links de conteúdo, nunca aprovação ACM ou origem externa', () => {
  assert.equal(normalizeChatLink(url + '/'), url);
  for (const invalid of ['https://altamino.top/p/acm-invented', 'http://altamino.top/p/UnitTest42', 'https://altamino.top.evil.invalid/p/UnitTest42', 'https://user@altamino.top/p/UnitTest42', 'https://altamino.top/p/UnitTest42?next=acm', 'ndc://x138/chat-thread/the-thread']) assert.throws(() => normalizeChatLink(invalid));
});
test('entrada por link usa resolução autenticada e somente o UID da própria conta', async () => {
  const { client, calls } = fixture();
  const result = await openChatLink(client, url);
  assert.equal(result.ndcId, 138); assert.equal(result.joined, true); assert.equal(result.chat.membershipStatus, 1);
  assert.equal(calls[0].path, '/g/s/link-resolution?q=' + encodeURIComponent(url));
  assert.deepEqual(calls[2], { path: '/x138/s/chat/thread/the-thread/member/my-user', options: { method: 'POST', body: {} } });
  assert.equal(calls.length, 4);
});
test('chat já acessível é aberto sem enviar outra entrada nem mensagem', async () => {
  const { client, calls } = fixture(true);
  const result = await openChatLink(client, url);
  assert.equal(result.joined, false); assert.equal(calls.length, 2);
  assert.equal(calls.some(c => c.options?.method === 'POST'), false);
});
test('links para perfis/posts não provocam entrada em chat', async () => {
  const { client, calls } = fixture();
  client.request = async () => ({ linkInfo: { extensions: { linkInfo: { objectType: 0, ndcId: 138, objectId: 'profile' } } } });
  await assert.rejects(openChatLink(client, url), error => error.status === 400);
  assert.equal(calls.length, 0);
});
test('recusa de convite/permissão é propagada, sem mudar configurações ou inventar sucesso', async () => {
  const { client, calls } = fixture(), original = client.request;
  client.request = async (path, options) => {
    if (options?.method === 'POST') throw new ServiceError('Convite necessário.', 403);
    return original(path, options);
  };
  await assert.rejects(openChatLink(client, url), error => error.status === 403);
  assert.equal(calls.length, 2);
});
test('não confirma entrada se a API não devolver membershipStatus=1', async () => {
  const { client } = fixture(), original = client.request;
  client.request = async (path, options) => options?.method === 'POST' ? {} : original(path, options);
  await assert.rejects(openChatLink(client, url), error => error.status === 502);
});