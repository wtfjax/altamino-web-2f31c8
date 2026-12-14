import { test } from 'node:test';
import assert from 'node:assert/strict';
import { audioMessageMedia, formatAudioTime } from '../src/audio-media.js';

test('voz do Android é reconhecida por mediaType 110, inclusive string em histórico', () => {
  for (const mediaType of [110, '110']) {
    assert.deepEqual(audioMessageMedia({ type: 2, mediaType, mediaValue: 'https://media.altamino.top/voice.aac', extensions: { duration: 12.5 } }),
      { src: 'https://media.altamino.top/voice.aac', duration: 12.5 });
  }
});
test('áudio legado é reconhecido por type, mediaList ou extensão', () => {
  assert.ok(audioMessageMedia({ type: '2', mediaValue: 'https://media.altamino.top/opaque' }));
  assert.ok(audioMessageMedia({ mediaList: [[110, 'https://media.altamino.top/file.m4a']] }));
  assert.ok(audioMessageMedia({ mediaValue: 'https://media.altamino.top/file.ogg?token=example' }));
  assert.equal(audioMessageMedia({ mediaValue: 'https://media.altamino.top/image.gif', type: 0, mediaType: 100 }), null);
  assert.equal(audioMessageMedia({ mediaValue: 'https://media.altamino.top/video.webm', mediaType: 102 }), null);
  assert.equal(audioMessageMedia({ type: 100, mediaType: 110, mediaValue: 'https://media.altamino.top/deleted.m4a' }), null);
});
test('player não aceita esquemas ativos, credenciais em URL nem duração inválida', () => {
  assert.equal(audioMessageMedia({ type: 2, mediaValue: 'javascript:alert(1)' }), null);
  assert.equal(audioMessageMedia({ type: 2, mediaValue: 'https://user:password@example.com/voice.aac' }), null);
  assert.equal(audioMessageMedia({ type: 2, mediaValue: 'https://example.com/voice.aac', extensions: { duration: -1 } }).duration, 0);
  assert.equal(audioMessageMedia({ type: 2, mediaValue: 'http://media.altamino.top/voice.aac' }).src, 'https://media.altamino.top/voice.aac');
});
test('tempo usa minutos e segundos reais, sem mostrar NaN ou Infinity', () => {
  assert.equal(formatAudioTime(0), '0:00'); assert.equal(formatAudioTime(65.9), '1:05');
  assert.equal(formatAudioTime(3601), '60:01'); assert.equal(formatAudioTime(NaN), '0:00');
  assert.equal(formatAudioTime(Infinity), '0:00');
});
