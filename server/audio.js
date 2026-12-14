import { spawn } from 'node:child_process';
import ffmpeg from 'ffmpeg-static';
import { ServiceError } from './upstream.js';
import { identifier, scope } from './protocol.js';

const MAX_INPUT = 15 * 1024 * 1024;
const MAX_OUTPUT = 48 * 1024 * 1024;
const CACHE_LIMIT = 64 * 1024 * 1024;
const MEDIA_HOSTS = new Set(['media.altamino.top', 's1.narvii.com', 'static.narvii.com']);

function mp4Boxes(bytes, start, end) {
  const result = [];
  for (let offset = start; offset + 8 <= end;) {
    let length = bytes.readUInt32BE(offset), header = 8;
    if (length === 1) { if (offset + 16 > end) break; length = Number(bytes.readBigUInt64BE(offset + 8)); header = 16; }
    if (length === 0) length = end - offset;
    if (!Number.isSafeInteger(length) || length < header || offset + length > end) throw new ServiceError('Estrutura do arquivo de áudio inválida.', 422);
    result.push({ offset, length, header, type: bytes.toString('ascii', offset + 4, offset + 8) });
    offset += length;
  }
  return result;
}

/** Coloca o índice M4A antes das amostras para permitir decodificação por pipe, sem arquivo no disco. */
export function fastStartMp4(bytes) {
  if (bytes.length < 16 || bytes.toString('ascii', 4, 8) !== 'ftyp') return bytes;
  const boxes = mp4Boxes(bytes, 0, bytes.length);
  const moov = boxes.find(box => box.type === 'moov'), mdat = boxes.find(box => box.type === 'mdat');
  if (!moov || !mdat || moov.offset < mdat.offset) return bytes;
  const index = Buffer.from(bytes.subarray(moov.offset, moov.offset + moov.length));
  const containers = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl']);
  function adjust(start, end) {
    for (const box of mp4Boxes(index, start, end)) {
      const data = box.offset + box.header;
      if (box.type === 'stco' || box.type === 'co64') {
        if (data + 8 > box.offset + box.length) throw new ServiceError('Índice de áudio inválido.', 422);
        const count = index.readUInt32BE(data + 4), stride = box.type === 'co64' ? 8 : 4;
        if (data + 8 + count * stride > box.offset + box.length) throw new ServiceError('Índice de áudio inválido.', 422);
        for (let i = 0; i < count; i++) {
          const at = data + 8 + i * stride;
          const value = stride === 8 ? Number(index.readBigUInt64BE(at)) : index.readUInt32BE(at);
          if (value >= mdat.offset && value < moov.offset) {
            if (stride === 8) index.writeBigUInt64BE(BigInt(value + moov.length), at);
            else index.writeUInt32BE(value + moov.length, at);
          }
        }
      } else if (containers.has(box.type)) adjust(data, box.offset + box.length);
    }
  }
  adjust(0, index.length);
  return Buffer.concat([bytes.subarray(0, mdat.offset), index, bytes.subarray(mdat.offset, moov.offset), bytes.subarray(moov.offset + moov.length)]);
}

export function fixWavLengths(bytes) {
  if (bytes.length < 44 || bytes.toString('ascii', 0, 4) !== 'RIFF' || bytes.toString('ascii', 8, 12) !== 'WAVE') throw new ServiceError('O conversor não produziu um áudio válido.', 422);
  bytes.writeUInt32LE(bytes.length - 8, 4);
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const type = bytes.toString('ascii', offset, offset + 4), length = bytes.readUInt32LE(offset + 4);
    if (type === 'data') { bytes.writeUInt32LE(bytes.length - offset - 8, offset + 4); return bytes; }
    offset += 8 + length + (length % 2);
  }
  throw new ServiceError('O áudio convertido não contém uma faixa reproduzível.', 422);
}

export function byteRange(value, length) {
  if (!value) return { start: 0, end: length - 1, partial: false };
  const match = /^bytes=(\d*)-(\d*)$/.exec(value);
  if (!match || (!match[1] && !match[2])) return null;
  let start = match[1] ? Number(match[1]) : Math.max(0, length - Number(match[2]));
  const end = match[1] && match[2] ? Math.min(length - 1, Number(match[2])) : length - 1;
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= length || end < start) return null;
  return { start, end, partial: true };
}

export function transcodeAudio(bytes, signal) {
  return new Promise((resolve, reject) => {
    if (!ffmpeg) { reject(new ServiceError('Conversor de áudio indisponível neste PC.', 503)); return; }
    const child = spawn(ffmpeg, [
      '-hide_banner', '-loglevel', 'error', '-nostdin', '-max_alloc', '16777216',
      '-protocol_whitelist', 'pipe', '-i', 'pipe:0', '-map', '0:a:0',
      '-vn', '-sn', '-dn', '-map_metadata', '-1', '-ac', '1', '-ar', '24000',
      '-c:a', 'pcm_s16le', '-threads', '1', '-f', 'wav', 'pipe:1',
    ], { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'], signal });
    let size = 0, failed = false;
    const output = [];
    const finishError = () => { if (!failed) { failed = true; reject(new ServiceError('Não foi possível converter este áudio. O arquivo pode estar indisponível ou danificado.', 422)); } };
    child.stdout.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_OUTPUT) { finishError(); child.kill(); return; }
      output.push(chunk);
    });
    child.stderr.on('data', () => {}); // Não registrar tags, nomes nem conteúdo de arquivos privados.
    child.stdin.on('error', () => {});
    child.once('error', finishError);
    child.once('close', code => {
      if (failed) return;
      if (code !== 0) { finishError(); return; }
      try { resolve(fixWavLengths(Buffer.concat(output))); } catch (error) { reject(error); }
    });
    try { child.stdin.end(fastStartMp4(bytes)); }
    catch (error) { failed = true; child.kill(); reject(error); }
  });
}

export class AudioMedia {
  cache = new Map();
  pending = new Map();
  active = 0;
  size = 0;

  clearSession(id) {
    for (const [key, item] of this.cache) if (key.startsWith(`${id}:`)) { this.size -= item.bytes.length; this.cache.delete(key); }
  }
  clear() { this.cache.clear(); this.size = 0; }

  async get(client, sessionId, ndcId, threadId, messageId) {
    const result = await client.request(`${scope(ndcId)}/chat/thread/${identifier(threadId)}/message/${identifier(messageId)}`);
    const message = result.message;
    if (!message || [100, 117, 118, 119].includes(Number(message.type)) || (Number(message.mediaType) !== 110 && Number(message.type) !== 2) || typeof message.mediaValue !== 'string') {
      throw new ServiceError('A mensagem não contém um áudio disponível.', 404);
    }
    let url;
    try { url = new URL(message.mediaValue); } catch { throw new ServiceError('O áudio não tem um endereço válido.', 422); }
    if (url.protocol === 'http:' && MEDIA_HOSTS.has(url.hostname)) url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443') || !MEDIA_HOSTS.has(url.hostname)) {
      throw new ServiceError('Este endereço de áudio não pode ser convertido pelo servidor.', 422);
    }
    const key = `${sessionId}:${ndcId}:${threadId}:${messageId}`;
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) { this.cache.delete(key); this.cache.set(key, cached); return cached.bytes; }
    if (cached) { this.size -= cached.bytes.length; this.cache.delete(key); }
    if (this.pending.has(key)) return this.pending.get(key);
    if (this.active >= 2) throw new ServiceError('Há outro áudio sendo preparado. Tente novamente em instantes.', 429);
    const task = this.prepare(client, key, url.href);
    this.pending.set(key, task);
    try { return await task; } finally { this.pending.delete(key); }
  }

  async prepare(client, key, url) {
    this.active++;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 45000);
    const close = () => controller.abort();
    client.once('closed', close);
    try {
      const response = await fetch(url, { redirect: 'error', signal: controller.signal });
      if (!response.ok || !response.body) throw new ServiceError('O arquivo de áudio não está disponível no serviço.', 502);
      if (Number(response.headers.get('content-length')) > MAX_INPUT) throw new ServiceError('Este áudio é grande demais para a conversão local.', 413);
      const input = []; let size = 0;
      for await (const chunk of response.body) {
        size += chunk.length;
        if (size > MAX_INPUT) { controller.abort(); throw new ServiceError('Este áudio é grande demais para a conversão local.', 413); }
        input.push(Buffer.from(chunk));
      }
      const bytes = await transcodeAudio(Buffer.concat(input), controller.signal);
      if (client.closed) throw new ServiceError('Sessão encerrada.', 401);
      while (this.size + bytes.length > CACHE_LIMIT && this.cache.size) {
        const oldest = this.cache.keys().next().value, item = this.cache.get(oldest);
        this.size -= item.bytes.length; this.cache.delete(oldest);
      }
      this.cache.set(key, { bytes, expires: Date.now() + 5 * 60_000 }); this.size += bytes.length;
      return bytes;
    } catch (error) {
      if (client.closed) throw new ServiceError('Sessão encerrada.', 401);
      if (error instanceof ServiceError) throw error;
      throw new ServiceError('Não foi possível preparar o áudio. Confira a conexão e tente novamente.', 502);
    } finally { clearTimeout(timer); client.off('closed', close); this.active--; }
  }
}
