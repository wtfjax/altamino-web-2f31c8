import { test } from 'node:test';
import assert from 'node:assert/strict';
import { channelTypeFromMessage, describeSystemMessage, roomDescription } from '../src/chat-events.js';

test('eventos de entrada e live viram mensagens de sistema legíveis', () => {
  assert.equal(describeSystemMessage({ type: 101, author: { nickname: 'Pessoa' } }).text, 'Pessoa entrou na conversa');
  assert.equal(describeSystemMessage({ type: 109, author: { nickname: 'Pessoa' } }).text, 'Pessoa iniciou o modo live');
  assert.equal(describeSystemMessage({ type: 2 }), null);
});
test('eventos reais atualizam os quatro tipos de sala e seu encerramento', () => {
  for (const [type, channel] of [[107, 1], [108, 4], [109, 3], [114, 5]]) assert.equal(channelTypeFromMessage({ type }), channel);
  for (const type of [110, 111, 112, 115]) assert.equal(channelTypeFromMessage({ type }), 0);
  assert.equal(channelTypeFromMessage({ type: 0 }), null);
  assert.equal(roomDescription(3).mode, 'voice'); assert.equal(roomDescription(5).mode, 'projection');
  assert.equal(roomDescription(0), null);
});
