import express from 'express';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { AltAmino, ServiceError } from './upstream.js';
import { scope, identifier, normalizePlaylist, validateMediaUrl, youtubeVideoId } from './protocol.js';
import { AudioMedia, byteRange } from './audio.js';
import { CosmeticPackages } from './cosmetics.js';
import { openChatLink } from './chat-links.js';

const SESSION_AGE = 8 * 60 * 60 * 1000;
const token = () => randomBytes(32).toString('hex');
const safeProfile = p => ({ uid: p.uid, nickname: typeof p.nickname === 'string' ? p.nickname : 'Minha conta', icon: p.icon, content: p.content, avatarFrame: p.avatarFrame, level: p.level, accountMembershipStatus: p.accountMembershipStatus, extensions: { altaminoNameStyle: p.extensions?.altaminoNameStyle, profileBadge: p.extensions?.profileBadge, customTitles: p.extensions?.customTitles } });

export function createApp({ clientFactory = () => new AltAmino({ rtcTransport: process.env.AAW_RTC_TRANSPORT }), publicOrigin, serviceOrigin = process.env.RENDER_EXTERNAL_URL, dev = false } = {}) {
  const app = express();
  const sessions = new Map();
  const audioMedia = new AudioMedia();
  const cosmetics = new CosmeticPackages();
  const origins = new Set([publicOrigin || `http://127.0.0.1:${process.env.PORT || 4317}`]);
  if (!publicOrigin) origins.add(`http://localhost:${process.env.PORT || 4317}`);
  if (dev) { origins.add('http://127.0.0.1:5173'); origins.add('http://localhost:5173'); }
  const hosts = new Set([...origins].map(origin => new URL(origin).host));
  // Render routes the Vercel rewrite using its own Host. It does not become
  // an allowed browser Origin, and cannot relax the CSRF checks below.
  if (serviceOrigin) {
    const service = new URL(serviceOrigin);
    if (service.protocol !== 'https:' || service.username || service.password || service.pathname !== '/') throw new Error('Invalid service origin');
    hosts.add(service.host);
  }
  const secure = process.env.COOKIE_SECURE === 'true' || publicOrigin?.startsWith('https://');
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: { directives: {
      defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'"],
      imgSrc: ["'self'", 'data:', 'https:'], mediaSrc: ["'self'", 'blob:', 'https:'],
      connectSrc: ["'self'", 'https://rtc.kioraa.xyz', 'wss://rtc.kioraa.xyz', 'https://*.agora.io', 'wss://*.agora.io', 'https://*.agoraio.cn', 'wss://*.agoraio.cn', 'https://*.sd-rtn.com', 'wss://*.sd-rtn.com'],
      workerSrc: ["'self'", 'blob:'], objectSrc: ["'none'"], frameSrc: ["'none'"],
      upgradeInsecureRequests: secure ? [] : null,
    } },
    crossOriginEmbedderPolicy: false,
    strictTransportSecurity: secure ? undefined : false,
  }));
  app.use((req, res, next) => {
    const host = req.get('host');
    if (!hosts.has(host)) return res.status(403).json({ error: 'Host não autorizado.' });
    res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), display-capture=()');
    next();
  });
  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
      if (req.get('sec-fetch-site') === 'cross-site' || (req.get('origin') && !origins.has(req.get('origin')))) {
        return res.status(403).json({ error: 'Origem não autorizada.' });
      }
      if (!req.is('application/json')) return res.status(415).json({ error: 'Envie JSON.' });
    }
    next();
  });
  app.use(express.json({ limit: '12mb' }));
  app.use('/api', rateLimit({ windowMs: 60_000, limit: 180, standardHeaders: 'draft-8', legacyHeaders: false,
    message: { error: 'Muitas solicitações. Aguarde um minuto.' } }));

  function destroy(id) {
    const s = sessions.get(id);
    if (!s) return;
    s.client.close();
    audioMedia.clearSession(id);
    for (const response of s.streams) response.end();
    sessions.delete(id);
  }

  function session(req, res, next) {
    const id = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith('aaw_session='))?.slice(12);
    const s = id && sessions.get(id);
    if (!s || Date.now() - s.createdAt > SESSION_AGE) {
      if (id) destroy(id);
      return res.status(401).json({ error: 'Entre na sua conta para continuar.' });
    }
    if (!['GET', 'HEAD'].includes(req.method) && req.get('x-csrf-token') !== s.csrf) {
      return res.status(403).json({ error: 'Recarregue a página e tente novamente.' });
    }
    req.session = s; req.sessionId = id;
    next();
  }

  app.get('/api/status', (_req, res) => res.json({
    name: 'AltAmino Web', version: '0.1.0', experimental: true,
    source: { package: 'com.altamino.amino.master', version: '3.4.33730' },
    service: 'service.altamino.top', rtc: 'rtc.kioraa.xyz',
    compatibility: 'Cliente independente. Interoperabilidade de chamadas e projeção com Android em validação.',
  }));

  app.post('/api/auth/login', rateLimit({ windowMs: 15 * 60_000, limit: 10, skipSuccessfulRequests: true,
    standardHeaders: 'draft-8', legacyHeaders: false, message: { error: 'Aguarde 15 minutos antes de tentar entrar novamente.' } }),
  async (req, res) => {
    const { email, password } = req.body || {};
    if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email) || email.length > 254 ||
        typeof password !== 'string' || !password || password.length > 1024) {
      throw new ServiceError('Informe um e-mail e uma senha válidos.', 400);
    }
    if (sessions.size >= 100) throw new ServiceError('Limite de sessões atingido. Tente mais tarde.', 503);
    const client = clientFactory();
    try {
      const profile = await client.login(email.trim(), password);
      if (typeof req.body.password === 'string') req.body.password = '';
      const old = req.headers.cookie?.split(';').map(p => p.trim()).find(p => p.startsWith('aaw_session='))?.slice(12);
      if (old) destroy(old);
      const id = token(), csrf = token();
      const s = { csrf, client, createdAt: Date.now(), streams: new Set() };
      sessions.set(id, s);
      const emit = (event, data) => {
        const line = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
        for (const response of s.streams) {
          if (response.writableLength > 1024 * 1024) { response.end(); s.streams.delete(response); }
          else response.write(line);
        }
      };
      client.on('packet', packet => emit('packet', packet));
      client.on('status', data => emit('status', data));
      res.cookie('aaw_session', id, { httpOnly: true, secure: Boolean(secure), sameSite: 'strict', path: '/api', maxAge: SESSION_AGE });
      res.json({ profile: safeProfile(profile), csrf });
    } catch (error) { client.close(); throw error; }
    finally { if (req.body) req.body.password = ''; }
  });

  app.get('/api/session', session, (req, res) => res.json({ profile: safeProfile(req.session.client.profile), csrf: req.session.csrf }));
  app.post('/api/auth/logout', session, (req, res) => {
    destroy(req.sessionId);
    res.clearCookie('aaw_session', { path: '/api' });
    res.json({ ok: true });
  });
  app.get('/api/events', session, (req, res) => {
    if (req.session.streams.size >= 5) return res.status(429).end();
    res.set({ 'Content-Type': 'text/event-stream', Connection: 'keep-alive', 'X-Accel-Buffering': 'no' });
    res.flushHeaders();
    res.write(`event: status\ndata: ${JSON.stringify({ connected: req.session.client.socket?.readyState === 1 })}\n\n`);
    req.session.streams.add(res);
    const keep = setInterval(() => res.write(': keepalive\n\n'), 20000);
    req.on('close', () => { clearInterval(keep); req.session.streams.delete(res); });
    req.session.client.connect().catch(error => {
      if (!res.writableEnded) res.write(`event: status\ndata: ${JSON.stringify({ connected: false, error: error.message })}\n\n`);
    });
  });

  const address = req => ({ ndcId: Number(req.query.ndcId || req.body?.ndcId || 0), threadId: identifier(req.params.id || req.body?.threadId) });
  app.get('/api/communities', session, async (req, res) => {
    const result = await req.session.client.request('/g/s/community/joined?v=1&start=0&size=100');
    res.json({ communities: result.communityList || [] });
  });
  app.get('/api/chats', session, async (req, res) => {
    const result = await req.session.client.request(`${scope(req.query.ndcId)}/chat/thread?type=joined-me&start=0&size=100`);
    res.json({ chats: result.threadList || [] });
  });
  app.post('/api/chats/open-link', session, rateLimit({ windowMs: 60_000, limit: 10, standardHeaders: 'draft-8', legacyHeaders: false }), async (req, res) => {
    res.json(await openChatLink(req.session.client, req.body?.url));
  });
  app.get('/api/chats/:id/messages', session, async (req, res) => {
    const { ndcId, threadId } = address(req);
    const cursor = req.query.cursor;
    if (cursor && (typeof cursor !== 'string' || cursor.length > 256 || /[\x00-\x20\x7f]/.test(cursor))) throw new ServiceError('Cursor inválido.', 400);
    const result = await req.session.client.request(`${scope(ndcId)}/chat/thread/${threadId}/message?size=50&v=2${cursor ? `&pageToken=${encodeURIComponent(cursor)}` : ''}`);
    const nextPageToken = result.paging?.nextPageToken || null;
    res.json({ messages: result.messageList || [], hasMore: Boolean(nextPageToken), nextPageToken });
  });
  app.get('/api/cosmetics/package', session, async (req, res) => res.json(await cosmetics.get(req.query.url)));
  app.get('/api/stickers', session, async (req, res) => {
    const type = req.query.type === 'community-shared' ? 'community-shared' : 'my-active-collection';
    const result = await req.session.client.request(`${scope(req.query.ndcId)}/sticker-collection?type=${type}&includeStickers=true&start=0&size=100`);
    res.json({ collections: result.stickerCollectionList || [] });
  });
  app.get('/api/stickers/:id', session, async (req, res) => {
    const result = await req.session.client.request(`${scope(req.query.ndcId)}/sticker-collection/${identifier(req.params.id)}?includeStickers=true`);
    res.json({ collection: result.stickerCollection });
  });
  app.post('/api/chats/:id/presence', session, async (req, res) => res.json(await req.session.client.watchThread(address(req))));
  app.get('/api/chats/:id/messages/:messageId/audio', session, async (req, res) => {
    const { ndcId, threadId } = address(req);
    const bytes = await audioMedia.get(req.session.client, req.sessionId, ndcId, threadId, req.params.messageId);
    const range = byteRange(req.get('range'), bytes.length);
    res.set({ 'Content-Type': 'audio/wav', 'Accept-Ranges': 'bytes', 'Content-Disposition': 'inline; filename="mensagem-de-voz.wav"' });
    if (!range) return res.status(416).set('Content-Range', `bytes */${bytes.length}`).end();
    if (range.partial) res.status(206).set('Content-Range', `bytes ${range.start}-${range.end}/${bytes.length}`);
    res.set('Content-Length', String(range.end - range.start + 1)).end(bytes.subarray(range.start, range.end + 1));
  });
  app.post('/api/chats/:id/messages', session, async (req, res) => {
    const { ndcId, threadId } = address(req);
    const { content, media, replyTo, stickerId } = req.body || {};
    if (typeof content !== 'string' || content.length > 10000 || (!content.trim() && !media && !stickerId)) {
      throw new ServiceError('A mensagem deve ter de 1 a 10.000 caracteres.', 400);
    }
    const body = { content: content.trim() || null, type: 0, clientRefId: Math.floor(Date.now() / 10) % 2147483647 };
    if (stickerId) {
      if (typeof stickerId !== 'string' || !/^(?:e\/[0-9a-fA-F]{2,128}|[a-zA-Z0-9_-]{1,160})$/.test(stickerId) || media) throw new ServiceError('Figurinha inválida.', 400);
      body.stickerId = stickerId; body.type = 3; body.content = null;
    }
    if (replyTo) body.replyMessageId = identifier(replyTo);
    if (media) {
      const url = new URL(media);
      // Uploads de mídia do serviço usam HTTP ou HTTPS; não permitir esquemas ativos.
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new ServiceError('Mídia inválida.', 400);
      body.mediaType = 100; body.mediaValue = url.href;
    }
    const result = await req.session.client.request(`${scope(ndcId)}/chat/thread/${threadId}/message`, { method: 'POST', body });
    res.json({ message: result.message || result });
  });
  app.post('/api/media', session, async (req, res) => {
    const { data, contentType } = req.body || {};
    if (!['image/jpeg', 'image/png', 'image/gif', 'image/webp'].includes(contentType) || typeof data !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(data)) {
      throw new ServiceError('Envie uma imagem JPG, PNG, GIF ou WebP.', 400);
    }
    const bytes = Buffer.from(data, 'base64');
    if (!bytes.length || bytes.length > 8 * 1024 * 1024) throw new ServiceError('A imagem deve ter até 8 MB.', 400);
    const result = await req.session.client.request('/g/s/media/upload', { method: 'POST', raw: bytes, contentType });
    if (!result.mediaValue) throw new ServiceError('O serviço não retornou a URL da imagem.');
    res.json({ url: result.mediaValue });
  });

  app.post('/api/rtc/join', session, async (req, res) => {
    const { ndcId, threadId } = address(req);
    scope(ndcId);
    if (!['voice', 'video', 'projection'].includes(req.body.mode) || typeof req.body.start !== 'boolean') {
      throw new ServiceError('Tipo de chamada inválido.', 400);
    }
    res.json(await req.session.client.joinCall({ ndcId, threadId, mode: req.body.mode, start: req.body.start, audience: Boolean(req.body.audience) }));
  });
  app.post('/api/rtc/leave', session, async (req, res) => {
    await req.session.client.leaveCall(); res.json({ ok: true });
  });
  app.post('/api/rtc/token', session, async (req, res) => res.json(await req.session.client.renewCall()));
  app.post('/api/rtc/presenter', session, async (req, res) => res.json(await req.session.client.requestPresenter(address(req))));
  app.post('/api/rtc/presenter/accept', session, async (req, res) => res.json(await req.session.client.requestPresenter(address(req), true)));
  app.post('/api/rtc/presenter/cancel', session, async (req, res) => { await req.session.client.cancelPresenter(address(req)); res.json({ ok: true }); });
  function activeAddress(req) {
    const call = req.session.client.activeCall;
    if (!call || call.mode !== 'projection') throw new ServiceError('Entre em uma sala de projeção.', 409);
    return { ndcId: call.ndcId, threadId: call.threadId };
  }
  app.get('/api/rtc/playlist', session, async (req, res) => {
    const result = await req.session.client.rpc('playlist', activeAddress(req));
    res.json({ playlist: result.playlist || { items: [], currentItemIndex: 0, currentItemStatus: 1 } });
  });
  app.post('/api/rtc/playlist', session, async (req, res) => {
    const playlist = normalizePlaylist(req.body.playlist);
    await req.session.client.rpc('setPlaylist', { ...activeAddress(req), playlist });
    res.json({ playlist });
  });
  app.post('/api/rtc/media/resolve', session, async (req, res) => {
    const call = activeAddress(req);
    const url = validateMediaUrl(req.body.url);
    const videoId = youtubeVideoId(url);
    if (!videoId) return res.json({ status: 'ready', type: 1, url, playbackUrl: url });
    const result = await req.session.client.request(`${scope(call.ndcId)}/media/youtube/${videoId}?nocache=1`);
    const video = result.youtube;
    if (!video || !['ready', 'pending', 'failed'].includes(video.status)) throw new ServiceError('Resposta inválida do serviço de vídeos.');
    res.json({ status: video.status, type: 2, videoId, url: `https://www.youtube.com/watch?v=${videoId}`,
      ...(video.status === 'ready' ? { playbackUrl: validateMediaUrl(video.url), duration: video.duration || 0 } : {}),
      ...(video.status === 'failed' ? { message: String(video.message || 'Vídeo indisponível.').slice(0, 200) } : {}),
    });
  });

  app.use('/api', (_req, res) => res.status(404).json({ error: 'Rota não encontrada.' }));
  const dist = fileURLToPath(new URL('../dist/', import.meta.url));
  app.use(express.static(dist));
  app.get('/{*path}', (_req, res) => res.sendFile(dist + 'index.html'));
  app.use((error, req, res, _next) => {
    if (error instanceof ServiceError && error.status === 401 && req.sessionId) destroy(req.sessionId);
    const status = error instanceof ServiceError ? error.status : error.type === 'entity.too.large' ? 413 : 400;
    const message = error instanceof ServiceError ? error.message : error.type === 'entity.too.large' ? 'Arquivo muito grande.' : 'Dados inválidos. Confira os campos e tente novamente.';
    res.status(status).json({ error: message.slice(0, 350), ...(error instanceof ServiceError ? { code: error.code } : {}) });
  });
  const timer = setInterval(() => {
    for (const [id, s] of sessions) if (Date.now() - s.createdAt > SESSION_AGE) destroy(id);
  }, 60000);
  timer.unref();
  app.locals.dispose = () => { clearInterval(timer); for (const id of sessions.keys()) destroy(id); audioMedia.clear(); cosmetics.clear(); };
  return app;
}
