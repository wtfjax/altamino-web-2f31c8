import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AltAmino, ServiceError } from '../server/upstream.js';
import { presenterPolicy } from '../server/protocol.js';

const address = { ndcId: 1, threadId: 'test-thread' };
function fixture(joinType = 1) {
  const client = new AltAmino(), commands = [];
  client.profile = { uid: 'me' };
  client.activeCall = { ...address, mode: 'voice', audience: true, role: 2, presenterRequested: false };
  client.request = async () => ({ thread: { uid: 'organizer', type: 2, extensions: { vvChatJoinType: joinType } } });
  client.rpc = async (action, payload) => { commands.push({ action, payload }); return action === 'token' ? { channelKey: 'header.payload.signature' } : {}; };
  return { client, commands };
}

test('política lê as regras da sala sem alterar suas configurações', () => {
  for (const joinType of [2, 3]) assert.equal(presenterPolicy({ uid: 'owner', type: 2, extensions: { vvChatJoinType: joinType } }, 'other').requiresApproval, true);
  assert.equal(presenterPolicy({ uid: 'owner', extensions: { vvChatJoinType: 2 } }, 'owner').requiresApproval, false);
  assert.equal(presenterPolicy({ type: 2, extensions: { vvChatJoinType: 1 } }, 'other').requiresApproval, false);
});
test('entrada direta promove somente após pedido explícito e renova credencial', async () => {
  const { client, commands } = fixture(1);
  const result = await client.requestPresenter(address);
  assert.equal(result.status, 'presenter'); assert.equal(result.call.audience, false);
  assert.deepEqual(commands.map(c => c.action), ['role', 'token']); assert.equal(commands[0].payload.joinRole, 1);
  client.close();
});
test('sala fechada envia pedido e continua como ouvinte, sem token de publicação', async () => {
  const { client, commands } = fixture(2);
  const result = await client.requestPresenter(address);
  assert.equal(result.status, 'waiting'); assert.equal(client.activeCall.audience, true);
  assert.deepEqual(commands.map(c => c.action), ['waitJoin']); client.close();
});
test('não aceita aprovação inventada pelo navegador', async () => {
  const { client, commands } = fixture(3); client.activeCall.presenterRequested = true;
  await assert.rejects(client.requestPresenter(address, true), error => error.status === 409);
  assert.deepEqual(commands, []); client.close();
});
test('evento 130 autenticado libera pedido pendente sem ativar dispositivo', async () => {
  const { client, commands } = fixture(2); client.activeCall.presenterRequested = true;
  client.onPacket(Buffer.from(JSON.stringify({ t: 130, o: address })));
  const result = await client.requestPresenter(address, true);
  assert.equal(result.status, 'presenter'); assert.equal(client.activeCall.audience, false);
  assert.deepEqual(commands.map(c => c.action), ['role', 'token']); client.close();
});
test('cancelar pedido não promove e não permite aceitar aprovação depois', async () => {
  const { client, commands } = fixture(2); client.activeCall.presenterRequested = true;
  client.onPacket(Buffer.from(JSON.stringify({ t: 130, o: address })));
  await client.cancelPresenter(address);
  await assert.rejects(client.requestPresenter(address, true), error => error.status === 409);
  assert.deepEqual(commands.map(c => c.action), ['waitCancel']); client.close();
});
test('permissão negada pelo serviço nunca é contornada', async () => {
  const { client } = fixture(1);
  client.rpc = async () => { throw new ServiceError('Presenter approval required.', 502, 110); };
  await assert.rejects(client.requestPresenter(address), error => error.code === 110);
  assert.equal(client.activeCall.audience, true); client.close();
});
test('confirmação antiga não promove em outra sala ou comunidade', async () => {
  const { client, commands } = fixture(1);
  await assert.rejects(client.requestPresenter({ ...address, ndcId: 2 }), error => error.status === 409);
  assert.deepEqual(commands, []); client.close();
});
