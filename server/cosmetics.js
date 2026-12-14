import { unzipSync } from 'fflate';
import { ServiceError } from './upstream.js';

const MAX_ZIP = 8 * 1024 * 1024;
const MAX_EXPANDED = 20 * 1024 * 1024;

export function cosmeticUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new ServiceError('Recurso visual inválido.', 400); }
  if (url.protocol !== 'https:' || url.hostname !== 'media.altamino.top' || url.username || url.password ||
      (url.port && url.port !== '443') || !url.pathname.endsWith('.zip') || url.href.length > 1500) {
    throw new ServiceError('Pacote visual fora do serviço autorizado.', 400);
  }
  return url.href;
}

export function decodeCosmetic(bytes) {
  let total = 0, count = 0;
  const files = unzipSync(bytes, { filter: entry => {
    if (++count > 128 || !Number.isSafeInteger(entry.originalSize) || entry.originalSize > MAX_ZIP ||
        (total += entry.originalSize) > MAX_EXPANDED || entry.name.startsWith('/') ||
        entry.name.split(/[\\/]/).includes('..')) throw new ServiceError('Pacote visual excede os limites.', 422);
    return /(?:config\.json|\.(?:png|webp|gif|jpe?g))$/i.test(entry.name);
  } });
  const configKey = Object.keys(files).find(n => /(^|\/)config\.json$/.test(n));
  if (!configKey || files[configKey].length > 128 * 1024) throw new ServiceError('Configuração visual ausente.', 422);
  const config = JSON.parse(new TextDecoder().decode(files[configKey]));
  if (!config || typeof config !== 'object' || Array.isArray(config)) throw new ServiceError('Configuração visual inválida.', 422);
  const assets = Object.create(null);
  for (const [name, data] of Object.entries(files)) {
    if (name === configKey || !data.length) continue;
    const prefix = Buffer.from(data.subarray(0, 16));
    // O APK também identifica pelo cabeçalho: alguns frames .png contêm GIF/WebP animado.
    const mime = prefix.subarray(0, 8).equals(Buffer.from([137,80,78,71,13,10,26,10])) ? 'image/png'
      : /^GIF8[79]a/.test(prefix.toString('ascii')) ? 'image/gif'
      : prefix.toString('ascii', 0, 4) === 'RIFF' && prefix.toString('ascii', 8, 12) === 'WEBP' ? 'image/webp'
      : prefix[0] === 255 && prefix[1] === 216 && prefix[2] === 255 ? 'image/jpeg' : undefined;
    if (!mime) continue; // Não servir SVG/HTML/scripts extraídos de pacotes remotos.
    assets[name] = `data:${mime};base64,${Buffer.from(data).toString('base64')}`;
  }
  return { config, assets };
}

export class CosmeticPackages {
  cache = new Map();
  pending = new Map();
  size = 0;
  async get(value) {
    const url = cosmeticUrl(value);
    const hit = this.cache.get(url);
    if (hit) { this.cache.delete(url); this.cache.set(url, hit); return hit.data; }
    if (this.pending.has(url)) return this.pending.get(url);
    if (this.pending.size >= 3) throw new ServiceError('Aguarde o carregamento dos recursos visuais.', 429);
    const task = this.download(url);
    this.pending.set(url, task);
    try { return await task; }
    catch (error) { if (error instanceof ServiceError) throw error; throw new ServiceError('Não foi possível carregar este pacote visual.', 502); }
    finally { this.pending.delete(url); }
  }
  async download(url) {
    const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok || !response.body) throw new ServiceError('Recurso visual indisponível.', 502);
    const chunks = []; let size = 0;
    if (Number(response.headers.get('content-length')) > MAX_ZIP) { await response.body.cancel(); throw new ServiceError('Pacote visual muito grande.', 413); }
    for await (const chunk of response.body) {
      if ((size += chunk.length) > MAX_ZIP) throw new ServiceError('Pacote visual muito grande.', 413);
      chunks.push(chunk);
    }
    const data = decodeCosmetic(Buffer.concat(chunks));
    const cost = Buffer.byteLength(JSON.stringify(data));
    while (this.size + cost > 32 * 1024 * 1024 && this.cache.size) {
      const key = this.cache.keys().next().value; this.size -= this.cache.get(key).cost; this.cache.delete(key);
    }
    this.cache.set(url, { data, cost }); this.size += cost;
    return data;
  }
  clear() { this.cache.clear(); this.size = 0; }
}
