import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { signMessage, createDeviceId, scope, identifier, normalizePlaylist, validateMediaUrl, rtcCredentials, youtubeVideoId } from '../server/protocol.js';

// Contrato do validador público da API: HMAC-SHA1 sobre bytes HTTP UTF-8.
test('assinatura segue o validador do servidor, inclusive emoji', () => {
  for (const [text, expected] of [
    ['hello', 'GSEnRXqYKdGFioAtCbI1IpeIe4cX'],
    ['{"content":"Olá, mundo!","timestamp":123}', 'GQEclRIq0X9hEIsdSUjS+5mQndWq'],
    ['{"content":"oi 🌿"}', 'GSIT4vANJx0OgFn2d/uBVnhk9RXz'],
  ]) assert.equal(signMessage(text), expected);
});
test('payload acima de 256 KiB continua com HMAC válido para o servidor', () => {
  const bytes = Buffer.alloc(262145, 0xff);
  assert.equal(signMessage(bytes), Buffer.concat([Buffer.from([25]), createHmac('sha1', Buffer.from('dfa5ed192dda6e88a12fe12130dc6206b1251e44','hex')).update(bytes).digest()]).toString('base64'));
});

test('credenciais Agora não são confundidas com tokens LiveKit', () => {
  const appId = '94c566a87b534307830a74602c909166';
  const agora = rtcCredentials({ channelKey: `006${appId}test`, channelUid: 123, channelName: 'thread' });
  assert.equal(agora.provider, 'agora'); assert.equal(agora.appId, appId); assert.equal(agora.channelUid, 123);
  assert.equal(rtcCredentials({ channelKey: 'header.payload.signature' }).provider, 'livekit');
  assert.throws(() => rtcCredentials({ channelKey: 'unsupported' }));
});
test('YouTube usa somente IDs de domínios oficiais', () => {
  assert.equal(youtubeVideoId('https://youtu.be/dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(youtubeVideoId('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.throws(() => youtubeVideoId('https://youtube.com/watch?v=bad'));
});
test('identificador de dispositivo tem formato e entropia próprios, sem coletar dados do PC', () => {
  const id = createDeviceId(Buffer.alloc(20, 7));
  assert.match(id, /^19[0-9A-F]{80}$/);
  assert.equal(id, createDeviceId(Buffer.alloc(20, 7)));
  assert.notEqual(createDeviceId(), createDeviceId());
  assert.throws(() => createDeviceId(Buffer.alloc(1)));
  // Resultado obtido de NativeHelper_c ARM64 para a mesma entropia.
  assert.equal(createDeviceId(Buffer.from(Array.from({ length: 20 }, (_, i) => i))),
    '19000102030405060708090A0B0C0D0E0F101112139EA23B4731B63EAF61D1D7C517F9C306C61D0DE9');
});
test('scope e identificadores rejeitam traversal e injeção de query', () => {
  assert.equal(scope(), '/g/s'); assert.equal(scope('123'), '/x123/s');
  for (const value of ['../x', '-1', 'NaN', '2?x=1']) assert.throws(() => scope(value));
  assert.equal(identifier('thread-1'), 'thread-1');
  for (const value of ['../x', 'a/b', 'x?admin=1', '']) assert.throws(() => identifier(value));
});
test('playlist aceita HTTPS e limita itens e estado', () => {
  assert.throws(() => validateMediaUrl('javascript:alert(1)'));
  assert.throws(() => validateMediaUrl('https://user:password@example.com/a.mp4'));
  assert.throws(() => validateMediaUrl('http://example.com/a.mp4'));
  assert.throws(() => normalizePlaylist({ items: Array(51).fill({ url: 'https://example.com/a.mp4' }) }));
  const playlist = normalizePlaylist({ items: [{ url: 'https://example.com/a.mp4', title: 'Vídeo' }], currentItemIndex: 100, currentItemStatus: 2 });
  assert.equal(playlist.currentItemIndex, 0); assert.equal(playlist.currentItemStatus, 2);
});
