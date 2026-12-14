import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { AltAmino } from '../server/upstream.js';

test('login envia segredo ao domínio fixo e não conserva senha na instância', async () => {
  let request;
  const client = new AltAmino({ fetchImpl: async (url, options) => {
    request = { url, options };
    return new Response(JSON.stringify({ 'api:statuscode': 0, sid: 'test-private-sid', userProfile: { uid: 'test-user', nickname: 'Teste' } }));
  } });
  const profile = await client.login('test@example.invalid', 'test-password');
  assert.equal(profile.uid, 'test-user');
  assert.equal(client.headers().AUID, 'test-user');
  assert.equal(request.url, 'https://service.altamino.top/api/v1/g/s/auth/login');
  assert.equal(JSON.parse(request.options.body).secret, '0 test-password');
  assert.ok(request.options.headers['NDC-MSG-SIG']);
  assert.equal(Object.values(client).includes('test-password'), false);
  client.close(); assert.equal(client.sid, null);
});
test('upstream rejeita redirecionamento e mensagem de erro não inclui resposta privada', async () => {
  const client = new AltAmino({ fetchImpl: async (_url, options) => {
    assert.equal(options.redirect, 'error');
    return new Response(JSON.stringify({ 'api:statuscode': 200, 'api:message': 'Credenciais inválidas', sid: 'secret' }), { status: 403 });
  } });
  await assert.rejects(client.login('x@example.invalid', 'wrong'), error => error.status === 401 && error.message === 'Credenciais inválidas' && !error.message.includes('secret'));
  await assert.rejects(client.request('https://evil.example/steal'));
  client.close();
});
test('RPC correlaciona id e tipo e nunca publica token RTC em eventos', async () => {
  class Socket extends EventEmitter {
    readyState = 0;
    constructor(url, options) {
      super(); this.url = url; this.options = options;
      queueMicrotask(() => { this.readyState = 1; this.emit('open'); });
    }
    send(raw, callback) {
      const data = JSON.parse(raw);
      queueMicrotask(() => this.emit('message', Buffer.from(JSON.stringify({ t: 201, o: { id: data.o.id, channelKey: 'private-token' } }))));
      callback?.();
    }
    close() { this.readyState = 3; this.emit('close'); }
    terminate() { this.close(); }
  }
  const client = new AltAmino({ WebSocketImpl: Socket }); client.sid = 'test-session'; client.auid = 'test-user';
  const events = []; client.on('packet', packet => events.push(packet));
  const data = await client.rpc('token', { ndcId: 0, threadId: 'test-thread' });
  assert.equal(data.channelKey, 'private-token'); assert.deepEqual(events, []);
  assert.equal(client.socket.options.headers['X-Kioraa-RTC'], 'livekit/1');
  assert.equal(client.socket.options.headers.AUID, 'test-user');
  assert.match(client.socket.url, /^wss:\/\/ws1\.altamino\.top\//);
  client.close();
});
test('sala inexistente não é iniciada implicitamente nem recebe token', async () => {
  const client = new AltAmino(); const commands = [];
  client.request = async () => ({ thread: { threadId: 't', extensions: { channelType: 0 } } });
  client.rpc = async (action) => { commands.push(action); return { channelType: 0 }; };
  await assert.rejects(client.joinCall({ ndcId: 0, threadId: 't', mode: 'voice', start: false }), error => error.status === 409);
  assert.deepEqual(commands, ['join', 'leave']);
  client.close();
});
test('iniciar sala segue sinalização do APK e preserva papel de ouvinte', async () => {
  const client = new AltAmino(); const commands = [];
  client.request = async () => ({ thread: { threadId: 't', extensions: { channelType: 0 } } });
  client.rpc = async (action, payload) => { commands.push([action, payload]); return action === 'token' ? { channelKey: 'header.payload.signature' } : { channelType: 5 }; };
  const call = await client.joinCall({ ndcId: 1, threadId: 't', mode: 'projection', start: true, audience: false });
  assert.deepEqual(commands.map(c => c[0]), ['join', 'channel', 'role', 'token']);
  assert.equal(commands[1][1].channelType, 5); assert.equal(commands[2][1].joinRole, 1);
  assert.equal(call.url, 'wss://rtc.kioraa.xyz'); assert.equal(call.audience, false);
  client.close();
});

test('entrada em sala existente lê channelType de thread.extensions, não do ack 101', async () => {
  const client = new AltAmino();
  client.request = async () => ({ thread: { threadId: 't', extensions: { channelType: 1 } } });
  client.rpc = async action => action === 'token' ? { channelKey: 'header.payload.signature' } : { id: 'ack' };
  const call = await client.joinCall({ ndcId: 0, threadId: 't', mode: 'voice', start: false, audience: true });
  assert.equal(call.audience, true); client.close();
});

test('erros de sinalização em o.exception rejeitam o comando imediatamente', async () => {
  const client = new AltAmino();
  const error = await new Promise(resolve => {
    client.pending.set('req', { expected: 109, timer: setTimeout(() => {}, 1000), reject: resolve });
    client.onPacket(Buffer.from(JSON.stringify({ t: 113, o: { id: 'req', exception: { code: 107, message: 'No permission' } } })));
  });
  assert.equal(error.code, 107); assert.equal(error.message, 'No permission'); assert.equal(client.pending.size, 0); client.close();
});

test('observar a conversa lê sala e participantes sem entrar na mídia ou iniciar call', async () => {
  const client = new AltAmino(); const commands = [];
  client.connect = async () => { client.socket = {}; };
  client.request = async () => ({ thread: { threadId: 't', extensions: { channelType: 1 } } });
  client.rpc = async action => { commands.push(action); return action === 'users' ? { userList: [{ channelUid: 1, joinRole: 1 }] } : {}; };
  const state = await client.watchThread({ ndcId: 0, threadId: 't' });
  assert.equal(state.channelType, 1); assert.equal(state.participants.length, 1);
  assert.deepEqual(commands, ['join', 'users']);
  assert.equal(client.activeCall, null);
  client.socket = null; client.close();
});
