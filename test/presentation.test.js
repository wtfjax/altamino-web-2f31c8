import { test } from 'node:test';
import assert from 'node:assert/strict';
import { zipSync, strToU8 } from 'fflate';
import { cosmeticUrl, decodeCosmetic } from '../server/cosmetics.js';
import { androidColor, bubbleGeometry, chatWallpaper, formatLine, mediaUrl, namePresentation, stickerPresentation } from '../src/presentation.js';

test('wallpaper usa bm real do chat, não o ícone nem uma imagem inventada', () => {
  assert.equal(chatWallpaper({ extensions: { bm: [100, 'https://media.altamino.top/chat.png'] }, icon: 'https://example.org/icon.png' }), 'https://media.altamino.top/chat.png');
  assert.equal(chatWallpaper({ icon: 'https://example.org/icon.png' }), undefined);
  assert.equal(chatWallpaper({ extensions: { bm: [100, 'javascript:alert(1)'] } }), undefined);
});
test('nicks preservam gradiente e formato Unicode sem aceitar CSS arbitrário', () => {
  const style = namePresentation({ nickname: '꧁𝓝𝓲𝓬𝓴꧂', extensions: { altaminoNameStyle: { colors: ['#FF4D6D', '#FFC233'] } } });
  assert.equal(style.backgroundImage, 'linear-gradient(90deg,#FF4D6D,#FFC233)');
  assert.deepEqual(namePresentation({ extensions: { altaminoNameStyle: { colors: ['url(https://evil.invalid)'] } } }), {});
  assert.equal(androidColor(-65536), '#ff0000ff');
  assert.equal(androidColor('#80FF0000'), '#FF000080');
});
test('figurinhas recebidas usam iconV2 e emojis nativos ndcsticker sem virarem links de mídia', () => {
  assert.deepEqual(stickerPresentation({ type: 3, mediaType: 113, extensions: { sticker: { iconV2: 'https://media.altamino.top/sticker.gif', name: 'Animada' } } }), { src: 'https://media.altamino.top/sticker.gif', name: 'Animada' });
  assert.equal(stickerPresentation({ mediaValue: 'ndcsticker://e/f09f9880' }).emoji, '😀');
  assert.equal(stickerPresentation({ type: 100, extensions: { sticker: { icon: 'https://example.org/a.png' } } }), undefined);
  assert.deepEqual(stickerPresentation({ mediaType: 113, mediaValue: 'javascript:alert(1)' }), { unavailable: true });
});
test('formatação Amino B/C/I/U/S é interpretada como estilo e nunca HTML', () => {
  const line = formatLine('[BC][IUS]<img src=x onerror=alert(1)>');
  assert.equal(line.text, '<img src=x onerror=alert(1)>');
  assert.equal(line.style.fontWeight, 700);
  assert.equal(line.style.textAlign, 'center');
  assert.equal(line.style.fontStyle, 'italic');
  assert.equal(line.style.textDecoration, 'underline line-through');
  assert.equal(formatLine('oi [b] pessoa').text, 'oi [b] pessoa');
});
test('URL de pacote só permite HTTPS no host público fixo, sem redirecionar URLs arbitrárias', () => {
  assert.equal(cosmeticUrl('https://media.altamino.top/store/frame.zip'), 'https://media.altamino.top/store/frame.zip');
  for (const url of ['http://media.altamino.top/a.zip','https://127.0.0.1/a.zip','https://media.altamino.top.evil.org/a.zip','https://name@media.altamino.top/a.zip','file:///a.zip','https://media.altamino.top:444/a.zip']) assert.throws(() => cosmeticUrl(url));
  assert.equal(mediaUrl('https://name:pass@example.org/a.png'), undefined);
});
test('pacote nativo decodifica config e imagens, descarta HTML/SVG/scripts', () => {
  const bytes = zipSync({ 'config.json': strToU8(JSON.stringify({ avatarFramePath: 'frame.png' })), 'frame.png': new Uint8Array([137,80,78,71,13,10,26,10]), 'bad.svg': strToU8('<svg/>'), 'bad.js': strToU8('alert(1)') });
  const result = decodeCosmetic(bytes);
  assert.equal(result.config.avatarFramePath, 'frame.png');
  assert.match(result.assets['frame.png'], /^data:image\/png;base64,/);
  assert.deepEqual(Object.keys(result.assets), ['frame.png']);
});
test('animação de moldura com extensão png é identificada pelo cabeçalho GIF, como no APK', () => {
  const result = decodeCosmetic(zipSync({ 'config.json': strToU8('{"avatarFramePath":"frame.png"}'), 'frame.png': strToU8('GIF89a') }));
  assert.match(result.assets['frame.png'], /^data:image\/gif;base64,/);
});
test('limita descompressão e rejeita traversal em pacotes cosméticos', () => {
  assert.throws(() => decodeCosmetic(zipSync({ '../config.json': strToU8('{}') })));
  assert.throws(() => decodeCosmetic(zipSync({ 'config.json': strToU8('{}'), 'large.png': new Uint8Array(9 * 1024 * 1024) })));
});

test('bolha usa nove fatias e escala 320 dpi do APK, espelhando apenas mensagens recebidas', () => {
  const config = { zoomPoint: [64,58], contentInsets: [46,42,25,40], color: '#083355' };
  const own = bubbleGeometry(config, 109, 94, true);
  assert.equal(own.slices, '58 44 35 64 fill'); assert.equal(own.widths, '29px 22px 17.5px 32px');
  assert.equal(own.padding, '23px 21px 12.5px 20px'); assert.equal(own.mirrored, false);
  const incoming = bubbleGeometry(config, 109, 94, false);
  assert.equal(incoming.padding, '23px 20px 12.5px 21px'); assert.equal(incoming.mirrored, true);
  assert.equal(bubbleGeometry({},109,94),undefined);
});

test('102 recursos visuais locais correspondem aos hashes dos arquivos originais do APK', async () => {
  const { readFile } = await import('node:fs/promises');
  const { createHash } = await import('node:crypto');
  const manifest = JSON.parse(await readFile(new URL('../docs/apk-assets.json', import.meta.url), 'utf8'));
  assert.equal(manifest.length, 102);
  for (const item of manifest) {
    const bytes = await readFile(new URL('../public/apk/' + item.file, import.meta.url));
    assert.equal(createHash('sha256').update(bytes).digest('hex'), item.sha256, item.file);
  }
});
