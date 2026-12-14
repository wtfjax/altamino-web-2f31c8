import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter, once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { createApp } from '../server/app.js';

class MockClient extends EventEmitter {
  profile = { uid: 'test-user', nickname: 'Teste', icon: '', sid: 'never-expose' };
  async login() { return this.profile; }
  async request(path) { this.lastPath = path; return { threadList: [], messageList: [], communityList: [] }; }
  async connect() {}
  async leaveCall() {}
  close() { this.closed = true; }
}

async function fixture(t) {
  const clients = [];
  const app = createApp({ publicOrigin: 'http://test.local', clientFactory: () => { const c = new MockClient(); clients.push(c); return c; } });
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => { app.locals.dispose(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const request = (path, options = {}) => new Promise((resolve, reject) => {
    const request = httpRequest(base + path, { method: options.method || 'GET', headers: { Host: 'test.local', ...options.headers } }, response => {
      const chunks = [];
      response.on('data', chunk => chunks.push(chunk));
      response.on('end', () => resolve(new Response(Buffer.concat(chunks), { status: response.statusCode, headers: response.headers })));
      response.on('error', reject);
    });
    request.on('error', reject);
    if (options.body) request.write(options.body);
    request.end();
  });
  const login = async () => {
    const response = await request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: 'http://test.local' }, body: JSON.stringify({ email: 'test@example.invalid', password: 'test-password' }) });
    assert.equal(response.status, 200);
    const data = await response.json();
    return { data, cookie: response.headers.get('set-cookie').split(';')[0], response };
  };
  return { request, login, clients };
}

test('rotas privadas exigem sessão; serviço não expõe credenciais em status', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/chats')).status, 401);
  assert.equal((await f.request('/api/rtc/playlist')).status, 401);
  const r = await f.request('/api/status');
  assert.equal(r.status, 200); assert.equal(r.headers.get('cache-control'), 'no-store');
  assert.equal(r.headers.get('access-control-allow-origin'), null);
  assert.ok(r.headers.get('content-security-policy').includes("object-src 'none'"));
});
test('bloqueia Host falso, origem externa, formulários e JSON malformado', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/status', { headers: { Host: 'evil.example' } })).status, 403);
  assert.equal((await f.request('/api/auth/login', { method: 'POST', headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' }, body: '{}' })).status, 403);
  assert.equal((await f.request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: 'email=x' })).status, 415);
  const invalid = await f.request('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"password":"never-echo-this"' });
  assert.equal(invalid.status, 400); assert.equal((await invalid.text()).includes('never-echo-this'), false);
});
test('cookie é HttpOnly/SameSite; SID remoto não é retornado; logout exige CSRF e destrói sessão', async t => {
  const f = await fixture(t); const { data, cookie, response } = await f.login();
  assert.match(response.headers.get('set-cookie'), /HttpOnly/);
  assert.match(response.headers.get('set-cookie'), /SameSite=Strict/);
  assert.equal(JSON.stringify(data).includes('never-expose'), false);
  const r = await f.request('/api/session', { headers: { Cookie: cookie } });
  assert.equal(r.status, 200); assert.equal((await r.json()).profile.uid, 'test-user');
  const opts = { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json' }, body: '{}' };
  assert.equal((await f.request('/api/auth/logout', opts)).status, 403);
  assert.equal((await f.request('/api/auth/logout', { ...opts, headers: { ...opts.headers, 'X-CSRF-Token': data.csrf } })).status, 200);
  assert.equal((await f.request('/api/session', { headers: { Cookie: cookie } })).status, 401);
  assert.equal(f.clients[0].closed, true);
});
test('contexto de comunidade é validado e não pode alterar a rota remota', async t => {
  const f = await fixture(t); const { cookie } = await f.login();
  assert.equal((await f.request('/api/chats?ndcId=123', { headers: { Cookie: cookie } })).status, 200);
  assert.equal(f.clients[0].lastPath, '/x123/s/chat/thread?type=joined-me&start=0&size=100');
  assert.equal((await f.request('/api/chats?ndcId=..%2Fg', { headers: { Cookie: cookie } })).status, 400);
});


test('pacotes e coleções de figurinhas exigem sessão e validam o contexto', async t => {
  const f = await fixture(t);
  assert.equal((await f.request('/api/cosmetics/package?url=https://media.altamino.top/a.zip')).status, 401);
  assert.equal((await f.request('/api/stickers')).status, 401);
  const { cookie } = await f.login();
  assert.equal((await f.request('/api/stickers?ndcId=123', { headers: { Cookie: cookie } })).status, 200);
  assert.equal(f.clients[0].lastPath, '/x123/s/sticker-collection?type=my-active-collection&includeStickers=true&start=0&size=100');
  assert.equal((await f.request('/api/stickers?ndcId=..%2Fg', { headers: { Cookie: cookie } })).status, 400);
  assert.equal((await f.request('/api/cosmetics/package?url=https://127.0.0.1/a.zip', { headers: { Cookie: cookie } })).status, 400);
});
test('envia stickerId real ao serviço, sem simular mídia nem alterar direitos da conta', async t => {
  const f = await fixture(t), { data, cookie } = await f.login();
  let sent;
  f.clients[0].request = async (path, options) => { sent = { path, body: options.body }; return { message: { messageId: 'test-sticker' } }; };
  const options = { method: 'POST', headers: { Cookie: cookie, 'Content-Type': 'application/json', 'X-CSRF-Token': data.csrf }, body: JSON.stringify({ ndcId: 123, content: '', stickerId: 'real-sticker-id' }) };
  assert.equal((await f.request('/api/chats/test-thread/messages', options)).status, 200);
  assert.equal(sent.path, '/x123/s/chat/thread/test-thread/message');
  assert.equal(sent.body.stickerId, 'real-sticker-id'); assert.equal(sent.body.type, 3); assert.equal(sent.body.content, null);
  options.body = JSON.stringify({ ndcId: 123, content: '', stickerId: 'https://arbitrary.invalid/not-a-sticker' });
  assert.equal((await f.request('/api/chats/test-thread/messages', options)).status, 400);
});

test('entrar por link exige sessão e CSRF; link externo não dispara requisição remota', async t => {
  const f = await fixture(t);
  const options = { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: 'https://altamino.top/p/UnitTest42' }) };
  assert.equal((await f.request('/api/chats/open-link', options)).status, 401);
  const { cookie, data } = await f.login(); options.headers.Cookie = cookie;
  assert.equal((await f.request('/api/chats/open-link', options)).status, 403);
  options.headers['X-CSRF-Token'] = data.csrf; options.body = JSON.stringify({ url: 'https://evil.invalid/p/UnitTest42' });
  assert.equal((await f.request('/api/chats/open-link', options)).status, 400);
  assert.equal(f.clients[0].lastPath, undefined);
});

test('host de transporte Render não autoriza Origin externo nem relaxa CSRF', async t => {
  const app=createApp({publicOrigin:'https://unit-web.vercel.app',serviceOrigin:'https://unit-api.onrender.com'});
  const server=app.listen(0,'127.0.0.1');await once(server,'listening');
  t.after(()=>{app.locals.dispose();server.closeAllConnections();server.close();});
  const base='http://127.0.0.1:'+server.address().port;
  const request = (path, {method = 'GET', headers = {}, body} = {}) => new Promise((resolve, reject) => {
    const req=httpRequest(base+path,{method,headers},res=>{res.resume();res.on('end',()=>resolve(res.statusCode));});
    req.on('error',reject);if(body)req.write(body);req.end();
  });
  assert.equal(await request('/api/status',{headers:{Host:'unit-api.onrender.com'}}),200);
  assert.equal(await request('/api/status',{headers:{Host:'evil.example'}}),403);
  const status=await request('/api/auth/login',{method:'POST',headers:{Host:'unit-api.onrender.com',Origin:'https://unit-api.onrender.com','Content-Type':'application/json'},body:'{}'});
  assert.equal(status,403);
});
